package service

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
)

const (
	deviceDiscoveryPort = 19000
	deviceAnnounceEvery = 2 * time.Second
	devicePeerTTL       = 8 * time.Second
	deviceSessionTTL    = 20 * time.Second
	deviceTokenHeader   = "X-Askable-Device-Token"
)

// DevicePeer is another Askable instance seen on the LAN or connected for collaboration.
type DevicePeer struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	IP        string `json:"ip"`
	Port      int    `json:"port"`
	Collab    bool   `json:"collab"`
	Connected bool   `json:"connected"`
}

type deviceAnnouncement struct {
	V     int    `json:"v"`
	App   string `json:"app"`
	ID    string `json:"id"`
	Name  string `json:"name"`
	Port  int    `json:"port"`
	Collab bool  `json:"collab"`
}

type deviceSession struct {
	peer     DevicePeer
	token    string
	lastSeen time.Time
	outbound bool
}

// DeviceService discovers Askable peers on the LAN and accepts token-protected collaboration.
type DeviceService struct {
	mu       sync.Mutex
	store    *storage.Store
	bus      *eventbus.Bus
	prefs    *model.AppPrefs
	proxySrv *proxy.Server
	proxy    *ProxyService

	peers    map[string]DevicePeer
	peerSeen map[string]time.Time
	sessions map[string]*deviceSession

	udp       *net.UDPConn
	stopCh    chan struct{}
	running   bool
	client    *http.Client
}

// NewDeviceService constructs a DeviceService.
func NewDeviceService(store *storage.Store, bus *eventbus.Bus, prefs *model.AppPrefs, proxySrv *proxy.Server, proxySvc *ProxyService) *DeviceService {
	return &DeviceService{
		store:    store,
		bus:      bus,
		prefs:    prefs,
		proxySrv: proxySrv,
		proxy:    proxySvc,
		peers:    map[string]DevicePeer{},
		peerSeen: map[string]time.Time{},
		sessions: map[string]*deviceSession{},
		client:   &http.Client{Timeout: 4 * time.Second},
	}
}

// Start begins discovery maintenance. Safe to call once.
func (s *DeviceService) Start() {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return
	}
	s.running = true
	s.stopCh = make(chan struct{})
	stopCh := s.stopCh
	s.mu.Unlock()
	s.ensureDeviceID()
	if s.proxySrv != nil {
		s.proxySrv.SetDirectHandler(s.HandleDirect)
	}
	go s.loop(stopCh)
	s.ApplyPrefs()
}

// Stop ends discovery and collaboration loops.
func (s *DeviceService) Stop() {
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		return
	}
	s.running = false
	close(s.stopCh)
	if s.udp != nil {
		_ = s.udp.Close()
		s.udp = nil
	}
	s.mu.Unlock()
}

// ApplyPrefs starts or stops LAN discovery from the current preferences.
func (s *DeviceService) ApplyPrefs() {
	s.mu.Lock()
	want := s.discoveryAllowedLocked()
	have := s.udp != nil
	s.mu.Unlock()
	if want && !have {
		s.openDiscovery()
	}
	if !want && have {
		s.closeDiscovery()
	}
}

// ListDevices returns connected collaboration sessions and recently discovered peers.
func (s *DeviceService) ListDevices() []DevicePeer {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.expireLocked(time.Now())
	out := make([]DevicePeer, 0, len(s.sessions)+len(s.peers))
	seen := map[string]bool{}
	for _, sess := range s.sessions {
		peer := sess.peer
		peer.Connected = true
		out = append(out, peer)
		seen[peer.ID] = true
	}
	for id, peer := range s.peers {
		if seen[id] {
			continue
		}
		peer.Connected = false
		out = append(out, peer)
	}
	return out
}

// SetDiscovery enables or disables LAN discovery.
func (s *DeviceService) SetDiscovery(enabled bool) (model.AppPrefs, error) {
	if enabled && readPrefsSnapshot(s.prefs).LocalhostOnly {
		return s.snapshotPrefs(), fmt.Errorf("仅本机访问时不能开启设备发现")
	}
	s.mu.Lock()
	prefs := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.DeviceDiscovery = enabled })
	if s.store != nil {
		_ = s.store.SavePrefs(prefs)
	}
	s.mu.Unlock()
	s.emitPrefs(prefs)
	s.ApplyPrefs()
	return prefs, nil
}

// SetCollab enables or disables collaboration. Enabling creates a device token when none is set.
func (s *DeviceService) SetCollab(enabled bool) (model.AppPrefs, error) {
	cur := readPrefsSnapshot(s.prefs)
	if enabled && cur.LocalhostOnly {
		return cur, fmt.Errorf("仅本机访问时不能开启协同控制")
	}
	var newToken string
	if enabled && strings.TrimSpace(cur.DeviceToken) == "" {
		token, err := randomDeviceToken()
		if err != nil {
			return cur, err
		}
		newToken = token
	}
	s.mu.Lock()
	prefs := mutatePrefs(s.prefs, func(p *model.AppPrefs) {
		if newToken != "" && strings.TrimSpace(p.DeviceToken) == "" {
			p.DeviceToken = newToken
		}
		p.DeviceCollab = enabled
	})
	if !enabled {
		s.sessions = map[string]*deviceSession{}
	}
	if s.store != nil {
		_ = s.store.SavePrefs(prefs)
	}
	s.mu.Unlock()
	s.emitPrefs(prefs)
	if s.bus != nil {
		s.bus.Emit("devices:updated", s.ListDevices())
	}
	return prefs, nil
}

// Connect asks a discovered peer to accept this device, using that peer's device token.
func (s *DeviceService) Connect(id, token string) ([]DevicePeer, error) {
	id = strings.TrimSpace(id)
	token = strings.TrimSpace(token)
	if id == "" || token == "" {
		return s.ListDevices(), fmt.Errorf("连接设备需要设备令牌")
	}
	cur := readPrefsSnapshot(s.prefs)
	if !cur.DeviceCollab || strings.TrimSpace(cur.DeviceToken) == "" {
		return s.ListDevices(), fmt.Errorf("请先开启协同控制并设置设备令牌")
	}
	s.mu.Lock()
	peer, ok := s.peers[id]
	localName := s.localNameLocked()
	localID := cur.DeviceID
	localPort := s.localPortLocked()
	s.mu.Unlock()
	if !ok {
		return s.ListDevices(), fmt.Errorf("未发现该设备")
	}
	if !peer.Collab {
		return s.ListDevices(), fmt.Errorf("对方未开启协同控制")
	}
	body, _ := json.Marshal(map[string]any{"id": localID, "name": localName, "port": localPort})
	req, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://%s/askable/collab/connect", net.JoinHostPort(peer.IP, fmt.Sprintf("%d", peer.Port))), strings.NewReader(string(body)))
	if err != nil {
		return s.ListDevices(), err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(deviceTokenHeader, token)
	resp, err := s.client.Do(req)
	if err != nil {
		return s.ListDevices(), err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return s.ListDevices(), fmt.Errorf("协同连接失败: %s", strings.TrimSpace(string(msg)))
	}
	s.mu.Lock()
	s.sessions[id] = &deviceSession{peer: peer, token: token, lastSeen: time.Now(), outbound: true}
	s.mu.Unlock()
	devices := s.ListDevices()
	if s.bus != nil {
		s.bus.Emit("devices:updated", devices)
	}
	return devices, nil
}

// Disconnect drops a collaboration session.
func (s *DeviceService) Disconnect(id string) []DevicePeer {
	s.mu.Lock()
	sess := s.sessions[id]
	delete(s.sessions, id)
	s.mu.Unlock()
	if sess != nil && sess.outbound {
		req, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://%s/askable/collab/disconnect", net.JoinHostPort(sess.peer.IP, fmt.Sprintf("%d", sess.peer.Port))), strings.NewReader("{}"))
		if err == nil {
			req.Header.Set(deviceTokenHeader, sess.token)
			if resp, doErr := s.client.Do(req); doErr == nil {
				_ = resp.Body.Close()
			}
		}
	}
	devices := s.ListDevices()
	if s.bus != nil {
		s.bus.Emit("devices:updated", devices)
	}
	return devices
}

// HandleDirect serves device setup and collaboration routes on the proxy port.
func (s *DeviceService) HandleDirect(w http.ResponseWriter, r *http.Request) bool {
	if r == nil || r.URL == nil {
		return false
	}
	path := r.URL.Path
	switch {
	case path == "/askable/setup" && r.Method == http.MethodGet:
		s.serveSetup(w, r)
		return true
	case path == "/askable/collab/connect" && r.Method == http.MethodPost:
		s.serveCollabConnect(w, r)
		return true
	case path == "/askable/collab/ping" && r.Method == http.MethodPost:
		s.serveCollabPing(w, r)
		return true
	case path == "/askable/collab/disconnect" && r.Method == http.MethodPost:
		s.serveCollabDisconnect(w, r)
		return true
	case path == "/askable/collab/info" && r.Method == http.MethodGet:
		s.serveCollabInfo(w, r)
		return true
	default:
		return false
	}
}

func (s *DeviceService) serveSetup(w http.ResponseWriter, r *http.Request) {
	host := r.Host
	if host == "" {
		host = "127.0.0.1"
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = fmt.Fprintf(w, `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Askable 设备配置</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;margin:32px;line-height:1.5;color:#1b1b1c}
a{color:#9a6b12}
code{background:#f4f1ea;padding:2px 6px;border-radius:4px}
</style></head><body>
<h1>Askable 设备配置</h1>
<p>把这台设备的 HTTP 代理设置为 <code>%s</code>，端口与当前地址相同。</p>
<p>要解密 HTTPS，请先安装并信任 Askable CA 证书：</p>
<p><a href="/ca.crt">下载 askable-ca.crt</a></p>
<p>此页面只用于代理和证书配置，不会展示抓包内容。</p>
</body></html>`, htmlEscape(host))
	if s.bus != nil {
		s.bus.Emit("device:setup-opened", map[string]any{"remote": r.RemoteAddr})
	}
}

func (s *DeviceService) serveCollabConnect(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeCollab(w, r) {
		return
	}
	var in struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		Port int    `json:"port"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&in)
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if host == "" {
		host = r.RemoteAddr
	}
	id := strings.TrimSpace(in.ID)
	if id == "" {
		id = host
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = host
	}
	s.mu.Lock()
	s.sessions[id] = &deviceSession{
		peer:     DevicePeer{ID: id, Name: name, IP: host, Port: in.Port, Collab: true, Connected: true},
		lastSeen: time.Now(),
	}
	localName := s.localNameLocked()
	s.mu.Unlock()
	writeDeviceJSON(w, http.StatusOK, map[string]any{"ok": true, "name": localName})
	if s.bus != nil {
		s.bus.Emit("devices:updated", s.ListDevices())
	}
}

func (s *DeviceService) serveCollabPing(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeCollab(w, r) {
		return
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	s.mu.Lock()
	for _, sess := range s.sessions {
		if sess.peer.IP == host {
			sess.lastSeen = time.Now()
		}
	}
	s.mu.Unlock()
	writeDeviceJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *DeviceService) serveCollabDisconnect(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeCollab(w, r) {
		return
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	s.mu.Lock()
	for id, sess := range s.sessions {
		if sess.peer.IP == host {
			delete(s.sessions, id)
		}
	}
	s.mu.Unlock()
	writeDeviceJSON(w, http.StatusOK, map[string]any{"ok": true})
	if s.bus != nil {
		s.bus.Emit("devices:updated", s.ListDevices())
	}
}

func (s *DeviceService) serveCollabInfo(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeCollab(w, r) {
		return
	}
	s.mu.Lock()
	name := s.localNameLocked()
	port := s.localPortLocked()
	s.mu.Unlock()
	writeDeviceJSON(w, http.StatusOK, map[string]any{
		"name":    name,
		"port":    port,
		"running": s.proxySrv != nil && s.proxySrv.IsRunning(),
	})
}

func (s *DeviceService) authorizeCollab(w http.ResponseWriter, r *http.Request) bool {
	p := readPrefsSnapshot(s.prefs)
	collab := p.DeviceCollab
	token := strings.TrimSpace(p.DeviceToken)
	localhostOnly := p.LocalhostOnly
	if localhostOnly && !requestIsLoopback(r) {
		http.Error(w, "仅本机访问", http.StatusForbidden)
		return false
	}
	if !collab || token == "" {
		http.Error(w, "协同控制未开启", http.StatusForbidden)
		return false
	}
	got := strings.TrimSpace(r.Header.Get(deviceTokenHeader))
	if subtle.ConstantTimeCompare([]byte(got), []byte(token)) != 1 {
		http.Error(w, "设备令牌无效", http.StatusUnauthorized)
		return false
	}
	return true
}

func (s *DeviceService) loop(stopCh <-chan struct{}) {
	announce := time.NewTicker(deviceAnnounceEvery)
	defer announce.Stop()
	for {
		select {
		case <-stopCh:
			return
		case <-announce.C:
			s.announce()
			s.pingSessions()
			s.mu.Lock()
			s.expireLocked(time.Now())
			s.mu.Unlock()
		}
	}
}

func (s *DeviceService) announce() {
	s.mu.Lock()
	if !s.discoveryAllowedLocked() || s.udp == nil || s.proxySrv == nil || !s.proxySrv.IsRunning() {
		s.mu.Unlock()
		return
	}
	p := readPrefsSnapshot(s.prefs)
	msg := deviceAnnouncement{
		V:      1,
		App:    "askable",
		ID:     p.DeviceID,
		Name:   s.localNameLocked(),
		Port:   s.localPortLocked(),
		Collab: p.DeviceCollab && strings.TrimSpace(p.DeviceToken) != "",
	}
	conn := s.udp
	s.mu.Unlock()
	payload, err := json.Marshal(msg)
	if err != nil || conn == nil {
		return
	}
	_, _ = conn.WriteToUDP(payload, &net.UDPAddr{IP: net.IPv4bcast, Port: deviceDiscoveryPort})
}

func (s *DeviceService) pingSessions() {
	s.mu.Lock()
	type pingTarget struct {
		id, ip, token string
		port          int
	}
	var targets []pingTarget
	for id, sess := range s.sessions {
		if sess.outbound {
			targets = append(targets, pingTarget{id: id, ip: sess.peer.IP, port: sess.peer.Port, token: sess.token})
		}
	}
	s.mu.Unlock()
	for _, target := range targets {
		req, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://%s/askable/collab/ping", net.JoinHostPort(target.ip, fmt.Sprintf("%d", target.port))), strings.NewReader("{}"))
		if err != nil {
			continue
		}
		req.Header.Set(deviceTokenHeader, target.token)
		resp, err := s.client.Do(req)
		if err != nil {
			s.mu.Lock()
			delete(s.sessions, target.id)
			s.mu.Unlock()
			continue
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			s.mu.Lock()
			delete(s.sessions, target.id)
			s.mu.Unlock()
			continue
		}
		s.mu.Lock()
		if sess := s.sessions[target.id]; sess != nil {
			sess.lastSeen = time.Now()
		}
		s.mu.Unlock()
	}
}

func (s *DeviceService) openDiscovery() {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: deviceDiscoveryPort})
	if err != nil {
		conn, err = net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
		if err != nil {
			return
		}
	}
	s.mu.Lock()
	if s.udp != nil {
		s.mu.Unlock()
		_ = conn.Close()
		return
	}
	s.udp = conn
	s.mu.Unlock()
	go s.readDiscovery(conn)
}

func (s *DeviceService) closeDiscovery() {
	s.mu.Lock()
	conn := s.udp
	s.udp = nil
	s.peers = map[string]DevicePeer{}
	s.peerSeen = map[string]time.Time{}
	s.mu.Unlock()
	if conn != nil {
		_ = conn.Close()
	}
}

func (s *DeviceService) readDiscovery(conn *net.UDPConn) {
	buf := make([]byte, 2048)
	for {
		n, addr, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		if addr == nil || n <= 0 {
			continue
		}
		var msg deviceAnnouncement
		if json.Unmarshal(buf[:n], &msg) != nil || msg.App != "askable" || msg.ID == "" || msg.Port <= 0 {
			continue
		}
		s.mu.Lock()
		if msg.ID == readPrefsSnapshot(s.prefs).DeviceID {
			s.mu.Unlock()
			continue
		}
		name := strings.TrimSpace(msg.Name)
		if name == "" {
			name = addr.IP.String()
		}
		if _, exists := s.peers[msg.ID]; !exists && len(s.peers) >= 128 {
			cutoff := time.Now().Add(-devicePeerTTL)
			for id := range s.peers {
				if seen, ok := s.peerSeen[id]; !ok || seen.Before(cutoff) {
					delete(s.peers, id)
					delete(s.peerSeen, id)
				}
			}
			if len(s.peers) >= 128 {
				s.mu.Unlock()
				continue
			}
		}
		s.peers[msg.ID] = DevicePeer{
			ID:     msg.ID,
			Name:   name,
			IP:     addr.IP.String(),
			Port:   msg.Port,
			Collab: msg.Collab,
		}
		s.peerSeen[msg.ID] = time.Now()
		s.mu.Unlock()
	}
}

func (s *DeviceService) discoveryAllowedLocked() bool {
	p := readPrefsSnapshot(s.prefs)
	return p.DeviceDiscovery && !p.LocalhostOnly
}

func (s *DeviceService) expireLocked(now time.Time) {
	for id, seen := range s.peerSeen {
		if now.Sub(seen) > devicePeerTTL {
			delete(s.peerSeen, id)
			delete(s.peers, id)
		}
	}
	for id, sess := range s.sessions {
		if now.Sub(sess.lastSeen) > deviceSessionTTL {
			delete(s.sessions, id)
		}
	}
}

func (s *DeviceService) ensureDeviceID() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(readPrefsSnapshot(s.prefs).DeviceID) != "" {
		return
	}
	var id string
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		id = fmt.Sprintf("dev-%d", time.Now().UnixNano())
	} else {
		id = hex.EncodeToString(b[:])
	}
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.DeviceID = id })
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
}

func (s *DeviceService) localNameLocked() string {
	if name := strings.TrimSpace(readPrefsSnapshot(s.prefs).DeviceName); name != "" {
		return name
	}
	return "Askable"
}

func (s *DeviceService) localPortLocked() int {
	if s.proxy != nil {
		if port := s.proxy.GetStatus().Port; port > 0 {
			return port
		}
	}
	if p := readPrefsSnapshot(s.prefs); p.ProxyPort > 0 {
		return p.ProxyPort
	}
	return 9000
}

func (s *DeviceService) persistLocked() {
	if s.store != nil && s.prefs != nil {
		_ = s.store.SavePrefs(readPrefsSnapshot(s.prefs))
	}
}

func (s *DeviceService) snapshotPrefs() model.AppPrefs {
	return readPrefsSnapshot(s.prefs)
}

func (s *DeviceService) emitPrefs(prefs model.AppPrefs) {
	if s.bus != nil {
		s.bus.Emit("prefs:updated", prefs)
	}
}

func randomDeviceToken() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func requestIsLoopback(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func writeDeviceJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func htmlEscape(s string) string {
	replacer := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	return replacer.Replace(s)
}
