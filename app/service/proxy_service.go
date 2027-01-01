package service

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/platform/cert"
	"github.com/askable/askable/platform/sysproxy"
	"github.com/askable/askable/storage"
)

// ProxyStatus summarizes live proxy, system proxy, recording, and rewrite switches.
type ProxyStatus struct {
	Running             bool   `json:"running"`
	Host                string `json:"host"`
	Port                int    `json:"port"`
	ListenAddr          string `json:"listenAddr"`
	OverrideSystemProxy bool   `json:"overrideSystemProxy"`
	Recording           bool   `json:"recording"`
	RewriteEnabled      bool   `json:"rewriteEnabled"`
	CATrusted           bool   `json:"caTrusted"`
	CAPath              string `json:"caPath"`
	CAMessage           string `json:"caMessage"`
}

// CAStatus describes the Root CA certificate state.
type CAStatus struct {
	Trusted bool   `json:"trusted"`
	Path    string `json:"path"`
	Message string `json:"message"`
	PEM     string `json:"pem"`
}

// ProxyService manages proxy lifecycle, system proxy integration, and Root CA trust.
type ProxyService struct {
	mu             sync.Mutex
	proxySrv       *proxy.Server
	entitlement    *entitlement.Manager
	sysProxy       sysproxy.Manager
	certMgr        *cert.Manager
	store          *storage.Store
	bus            *eventbus.Bus
	prefs          *model.AppPrefs
	sysProxyActive bool
	getExtras      func() (recording bool, rewriteEnabled bool)
}

// NewProxyService constructs a ProxyService.
func NewProxyService(
	proxySrv *proxy.Server,
	sysProxy sysproxy.Manager,
	certMgr *cert.Manager,
	store *storage.Store,
	bus *eventbus.Bus,
	prefs *model.AppPrefs,
	getExtras func() (bool, bool),
) *ProxyService {
	return &ProxyService{
		proxySrv:  proxySrv,
		sysProxy:  sysProxy,
		certMgr:   certMgr,
		store:     store,
		bus:       bus,
		prefs:     prefs,
		getExtras: getExtras,
	}
}

// SetEntitlement attaches the entitlement manager for interception quota and feature checks.
func (s *ProxyService) SetEntitlement(mgr *entitlement.Manager) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entitlement = mgr
}

// GetStatus returns the current proxy and CA status.
func (s *ProxyService) GetStatus() ProxyStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buildStatusLocked()
}

func (s *ProxyService) buildStatusLocked() ProxyStatus {
	trusted, msg := false, ""
	caPath := ""
	if s.certMgr != nil {
		trusted, msg = s.certMgr.IsTrusted()
		caPath = s.certMgr.CACertPath()
	}
	rec, rew := true, true
	if s.getExtras != nil {
		rec, rew = s.getExtras()
	}
	displayHost := s.displayHostLocked()
	port := readPrefsSnapshot(s.prefs).ProxyPort
	// Prefer the user-facing host for toast/copy. The raw bind addr is often
	// 127.0.0.1 even when we advertise a LAN IP for phones / adb reverse.
	if s.proxySrv.IsRunning() {
		if _, boundPort, err := net.SplitHostPort(s.proxySrv.Addr()); err == nil {
			if p, convErr := strconv.Atoi(boundPort); convErr == nil && p > 0 {
				port = p
			}
		}
	}
	listenAddr := fmt.Sprintf("%s:%d", displayHost, port)
	return ProxyStatus{
		Running:             s.proxySrv.IsRunning(),
		Host:                displayHost,
		Port:                port,
		ListenAddr:          listenAddr,
		OverrideSystemProxy: s.sysProxyActive,
		Recording:           rec,
		RewriteEnabled:      rew,
		CATrusted:           trusted,
		CAPath:              caPath,
		CAMessage:           msg,
	}
}

func (s *ProxyService) bindHostLocked() string {
	if readPrefsSnapshot(s.prefs).LocalhostOnly {
		return "127.0.0.1"
	}
	// Bind all IPv4 interfaces so both local system proxy (127.0.0.1)
	// and external phones / VPN clients on any LAN IP can reach the proxy.
	// startListen falls back to 127.0.0.1 if 0.0.0.0 hits EADDRINUSE.
	return "0.0.0.0"
}

var benchmarkFakeIPNet = func() *net.IPNet {
	_, n, _ := net.ParseCIDR("198.18.0.0/15")
	return n
}()

// isBenchmarkFakeIP reports whether ip falls in RFC 2544 (198.18.0.0/15),
// commonly assigned by Clash/Mihomo TUN FakeIP virtual adapters and unusable by external devices.
func isBenchmarkFakeIP(ip net.IP) bool {
	return ip != nil && benchmarkFakeIPNet.Contains(ip)
}

func isUnusableDisplayHost(host string) bool {
	if host == "" || host == "127.0.0.1" || host == "0.0.0.0" {
		return true
	}
	return isBenchmarkFakeIP(net.ParseIP(host))
}

func (s *ProxyService) displayHostLocked() string {
	p := readPrefsSnapshot(s.prefs)
	if p.LocalhostOnly {
		return "127.0.0.1"
	}
	h := strings.TrimSpace(p.ProxyHost)
	// Never surface loopback or TUN FakeIP in the status capsule when a LAN IP exists.
	if isUnusableDisplayHost(h) {
		if ip := detectLANIPv4(); ip != "" {
			return ip
		}
		return "127.0.0.1"
	}
	return h
}

func isAddrInUse(err error) bool {
	return err != nil && (errors.Is(err, syscall.EADDRINUSE) || strings.Contains(strings.ToLower(err.Error()), "address already in use"))
}

// startListen binds the preferred host, falling back to 127.0.0.1 when a
// wildcard bind fails with EADDRINUSE (macOS allows a more-specific listener).
func (s *ProxyService) startListen(port int) error {
	s.mu.Lock()
	host := s.bindHostLocked()
	s.mu.Unlock()
	addr := fmt.Sprintf("%s:%d", host, port)
	err := s.proxySrv.Start(addr)
	if err == nil || host == "127.0.0.1" || !isAddrInUse(err) {
		return err
	}
	return s.proxySrv.Start(fmt.Sprintf("127.0.0.1:%d", port))
}

// ListLocalIPs returns non-loopback, non-FakeIP IPv4 addresses for the capsule IP switcher,
// ordered with physical/non-point-to-point LAN interfaces first and VPN tunnels (e.g. Tailscale) after.
func (s *ProxyService) ListLocalIPs() []string {
	var primary, vpn []string
	seen := map[string]struct{}{}
	if ifaces, err := net.Interfaces(); err == nil {
		for _, iface := range ifaces {
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
				continue
			}
			addrs, err := iface.Addrs()
			if err != nil {
				continue
			}
			isPtP := iface.Flags&net.FlagPointToPoint != 0
			for _, addr := range addrs {
				ipNet, ok := addr.(*net.IPNet)
				if !ok {
					continue
				}
				ip4 := ipNet.IP.To4()
				if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() || isBenchmarkFakeIP(ip4) {
					continue
				}
				str := ip4.String()
				if _, exists := seen[str]; exists {
					continue
				}
				seen[str] = struct{}{}
				if isPtP {
					vpn = append(vpn, str)
				} else {
					primary = append(primary, str)
				}
			}
		}
	}
	return append(primary, vpn...)
}

// ApplyBindPrefs rebinds the running proxy listener if LocalhostOnly changed
// and always broadcasts updated proxy status so the capsule reflects the active host.
func (s *ProxyService) ApplyBindPrefs() {
	s.mu.Lock()
	running := s.proxySrv.IsRunning()
	desiredHost := s.bindHostLocked()
	currentAddr := s.proxySrv.Addr()
	port := readPrefsSnapshot(s.prefs).ProxyPort
	if running {
		if _, boundPort, err := net.SplitHostPort(currentAddr); err == nil {
			if p, convErr := strconv.Atoi(boundPort); convErr == nil && p > 0 {
				port = p
			}
		}
	}
	currentHost := ""
	if running {
		if h, _, err := net.SplitHostPort(currentAddr); err == nil {
			currentHost = h
		}
	}
	needsRebind := running && currentHost != "" && currentHost != desiredHost
	s.mu.Unlock()

	if needsRebind {
		_ = s.proxySrv.Stop()
		if err := s.startListen(port); err != nil {
			// Restore previous listener so proxy is not left dead on bind failure.
			_ = s.proxySrv.Start(fmt.Sprintf("%s:%d", currentHost, port))
		}
		s.mu.Lock()
		if s.sysProxyActive && s.sysProxy != nil {
			_ = s.sysProxy.Enable(s.sysProxyHostLocked(), port)
		}
		s.mu.Unlock()
	}

	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
}

// SetDisplayHost selects which local interface IP to display in the status capsule.
// The proxy continues listening on 0.0.0.0 so both 127.0.0.1 and LAN IPs stay reachable.
func (s *ProxyService) SetDisplayHost(host string) (ProxyStatus, error) {
	host = strings.TrimSpace(host)
	if host == "" {
		host = "127.0.0.1"
	}

	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ProxyHost = host })
	_ = s.store.SavePrefs(snap)
	st := s.buildStatusLocked()
	s.mu.Unlock()

	s.bus.Emit("proxy:state", st)
	return st, nil
}

// detectLANIPv4 selects the primary local LAN IPv4 address (skipping loopback, link-local, and point-to-point TUNs).
func detectLANIPv4() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return ""
	}
	var fallback string
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 || iface.Flags&net.FlagPointToPoint != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip := ipNet.IP.To4()
			if ip == nil || ip.IsLoopback() || ip.IsLinkLocalUnicast() || isBenchmarkFakeIP(ip) {
				continue
			}
			if ip.IsPrivate() {
				return ip.String()
			}
			if fallback == "" {
				fallback = ip.String()
			}
		}
	}
	return fallback
}

// Start starts the MITM proxy listener and auto-enables system proxy when configured.
func (s *ProxyService) Start() (ProxyStatus, error) {
	port := readPrefsSnapshot(s.prefs).ProxyPort

	if err := s.startListen(port); err != nil {
		return s.GetStatus(), formatListenError(port, err)
	}

	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ProxyEnabled = true })
	_ = s.store.SavePrefs(snap)
	if (snap.AutoSystemProxy || snap.OverrideSystemProxy) && s.sysProxy != nil {
		if err := s.sysProxy.Enable(s.sysProxyHostLocked(), snap.ProxyPort); err == nil {
			s.sysProxyActive = true
		}
	}
	st := s.buildStatusLocked()
	s.mu.Unlock()
	s.bus.Emit("proxy:state", st)
	s.applyReverseProxies()
	return st, nil
}

// Stop stops the MITM proxy listener and restores system proxy if active.
func (s *ProxyService) Stop() (ProxyStatus, error) {
	s.mu.Lock()
	if s.sysProxyActive && s.sysProxy != nil {
		_ = s.sysProxy.Disable()
		s.sysProxyActive = false
	}
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ProxyEnabled = false })
	_ = s.store.SavePrefs(snap)
	s.mu.Unlock()

	err := s.proxySrv.Stop()

	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
	return st, err
}

// applyReverseProxies starts enabled reverse-proxy listeners.
func (s *ProxyService) applyReverseProxies() []proxy.ReverseProxyStatus {
	p := readPrefsSnapshot(s.prefs)
	enabled := p.ReverseProxyEnabled
	rules := append([]model.ReverseProxyRule(nil), p.ReverseProxies...)
	bindHost := s.bindHostLocked()
	proxyPort := p.ProxyPort
	filtered := make([]model.ReverseProxyRule, 0, len(rules))
	for _, rule := range rules {
		if rule.ListenPort == proxyPort {
			rule.Enabled = false
		}
		filtered = append(filtered, rule)
	}
	if s.proxySrv == nil {
		return nil
	}
	return s.proxySrv.ApplyReverseProxies(enabled, bindHost, filtered)
}

// GetReverseProxies returns saved reverse-proxy rules.
func (s *ProxyService) GetReverseProxies() []model.ReverseProxyRule {
	p := readPrefsSnapshot(s.prefs)
	if p.ReverseProxies == nil {
		return []model.ReverseProxyRule{}
	}
	return append([]model.ReverseProxyRule{}, p.ReverseProxies...)
}

// SetReverseProxyEnabled turns reverse-proxy listeners on or off.
func (s *ProxyService) SetReverseProxyEnabled(enabled bool) ([]proxy.ReverseProxyStatus, error) {
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ReverseProxyEnabled = enabled })
	s.mu.Lock()
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("prefs:updated", snap)
	}
	return s.applyReverseProxies(), nil
}

// SaveReverseProxy creates or updates one reverse-proxy rule and applies listeners.
func (s *ProxyService) SaveReverseProxy(rule model.ReverseProxyRule) ([]model.ReverseProxyRule, error) {
	rule.Name = strings.TrimSpace(rule.Name)
	rule.TargetURL = strings.TrimSpace(rule.TargetURL)
	if rule.ListenPort < 1 || rule.ListenPort > 65535 {
		return s.GetReverseProxies(), fmt.Errorf("反向代理端口无效")
	}
	parsed, err := url.Parse(rule.TargetURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return s.GetReverseProxies(), fmt.Errorf("反向代理目标必须是 http 或 https 地址")
	}
	if rule.Name == "" {
		rule.Name = parsed.Host
	}
	if strings.TrimSpace(rule.ID) == "" {
		rule.ID = fmt.Sprintf("rp-%d", timeNowMilli())
	}
	s.mu.Lock()
	var conflictMsg string
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) {
		if p.ProxyPort == rule.ListenPort {
			conflictMsg = "反向代理端口不能与抓包代理端口相同"
			return
		}
		replaced := false
		for i := range p.ReverseProxies {
			if p.ReverseProxies[i].ID == rule.ID {
				p.ReverseProxies[i] = rule
				replaced = true
				break
			}
			if p.ReverseProxies[i].ListenPort == rule.ListenPort {
				conflictMsg = fmt.Sprintf("端口 %d 已被其他反向代理使用", rule.ListenPort)
				return
			}
		}
		if !replaced {
			p.ReverseProxies = append(p.ReverseProxies, rule)
		}
	})
	if conflictMsg != "" {
		s.mu.Unlock()
		return s.GetReverseProxies(), fmt.Errorf("%s", conflictMsg)
	}
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
	out := append([]model.ReverseProxyRule{}, snap.ReverseProxies...)
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("prefs:updated", snap)
	}
	s.applyReverseProxies()
	return out, nil
}

// DeleteReverseProxy removes one reverse-proxy rule.
func (s *ProxyService) DeleteReverseProxy(id string) []model.ReverseProxyRule {
	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) {
		kept := make([]model.ReverseProxyRule, 0, len(p.ReverseProxies))
		for _, rule := range p.ReverseProxies {
			if rule.ID != id {
				kept = append(kept, rule)
			}
		}
		p.ReverseProxies = kept
	})
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
	out := append([]model.ReverseProxyRule{}, snap.ReverseProxies...)
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("prefs:updated", snap)
	}
	s.applyReverseProxies()
	return out
}

// ListReverseProxyStatus returns live reverse-proxy listener state.
func (s *ProxyService) ListReverseProxyStatus() []proxy.ReverseProxyStatus {
	return s.applyReverseProxies()
}

func (s *ProxyService) prefsSnapshot() model.AppPrefs {
	return readPrefsSnapshot(s.prefs)
}

func timeNowMilli() int64 {
	return time.Now().UnixMilli()
}

// SetPort updates the proxy port (restarting if already running).
func (s *ProxyService) SetPort(port int) (ProxyStatus, error) {
	if port < 1 || port > 65535 {
		return s.GetStatus(), fmt.Errorf("invalid port: %d", port)
	}
	oldPort := readPrefsSnapshot(s.prefs).ProxyPort
	s.mu.Lock()
	wasRunning := s.proxySrv.IsRunning()
	s.mu.Unlock()

	if wasRunning && port != oldPort {
		_ = s.proxySrv.Stop()
		if err := s.startListen(port); err != nil {
			// Restore previous listener so proxy is not left dead on bind failure.
			_ = s.startListen(oldPort)
			return s.GetStatus(), formatListenError(port, err)
		}
		s.mu.Lock()
		snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ProxyPort = port })
		_ = s.store.SavePrefs(snap)
		if s.sysProxyActive && s.sysProxy != nil {
			_ = s.sysProxy.Enable(s.sysProxyHostLocked(), port)
		}
		s.mu.Unlock()
	} else {
		s.mu.Lock()
		snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.ProxyPort = port })
		_ = s.store.SavePrefs(snap)
		s.mu.Unlock()
	}

	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
	return st, nil
}

func formatListenError(port int, err error) error {
	if isAddrInUse(err) {
		return fmt.Errorf("端口 %d 已被占用（Askable 或其他代理工具在运行或暂停调试时也会占用该端口），请退出占用进程或点击顶部编辑按钮更换端口", port)
	}
	return err
}

func (s *ProxyService) sysProxyHostLocked() string {
	return "127.0.0.1"
}

// SetOverrideSystemProxy enables or disables OS system proxy forwarding.
func (s *ProxyService) SetOverrideSystemProxy(enabled bool) (ProxyStatus, error) {
	s.mu.Lock()
	var err error
	if s.sysProxy != nil {
		if enabled {
			err = s.sysProxy.Enable(s.sysProxyHostLocked(), readPrefsSnapshot(s.prefs).ProxyPort)
		} else {
			err = s.sysProxy.Disable()
		}
	}
	if err == nil {
		s.sysProxyActive = enabled
		running := s.proxySrv.IsRunning()
		snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) {
			if running {
				p.AutoSystemProxy = enabled
			}
			p.OverrideSystemProxy = enabled
		})
		_ = s.store.SavePrefs(snap)
	}
	st := s.buildStatusLocked()
	s.mu.Unlock()
	s.bus.Emit("proxy:state", st)
	return st, err
}

// SetSSLBypassHosts updates hosts that skip HTTPS MITM interception.
func (s *ProxyService) SetSSLBypassHosts(hosts []string) (ProxyStatus, error) {
	if hosts == nil {
		hosts = []string{}
	}
	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.SSLBypassHosts = hosts })
	if s.store != nil {
		if err := s.store.SavePrefs(snap); err != nil {
			s.mu.Unlock()
			return s.GetStatus(), err
		}
	}
	s.mu.Unlock()
	s.proxySrv.SetBypassHosts(hosts)
	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
	return st, nil
}

// GetCAInfo returns Root CA trust status and PEM content.
func (s *ProxyService) GetCAInfo() CAStatus {
	if s.certMgr == nil {
		return CAStatus{Message: "CA manager unavailable"}
	}
	trusted, msg := s.certMgr.IsTrusted()
	return CAStatus{
		Trusted: trusted,
		Path:    s.certMgr.CACertPath(),
		Message: msg,
		PEM:     string(s.certMgr.CACertPEM()),
	}
}

// InstallCA installs the Root CA into the OS trust store.
func (s *ProxyService) InstallCA() (CAStatus, error) {
	if s.certMgr == nil {
		return CAStatus{}, fmt.Errorf("CA manager unavailable")
	}
	err := s.certMgr.InstallToSystem()
	info := s.GetCAInfo()
	s.bus.Emit("proxy:state", s.GetStatus())
	return info, err
}

// Shutdown ensures system proxy is restored when the desktop app exits.
func (s *ProxyService) Shutdown() {
	s.mu.Lock()
	if s.sysProxyActive && s.sysProxy != nil {
		_ = s.sysProxy.Disable()
		s.sysProxyActive = false
	}
	s.mu.Unlock()
	_ = s.proxySrv.Stop()
	s.proxySrv.StopReverseProxies()
}

// GetInterceptionConfig returns the active interception, throttling, gateway, mirror, and breakpoint rules.
func (s *ProxyService) GetInterceptionConfig() model.InterceptionConfig {
	return s.proxySrv.Interception().GetConfig()
}

// SetInterceptionConfig updates and persists proxy interception settings.
func (s *ProxyService) SetInterceptionConfig(cfg model.InterceptionConfig) (model.InterceptionConfig, error) {
	s.mu.Lock()
	ent := s.entitlement
	s.mu.Unlock()
	if ent != nil {
		if cfg.TurboMode {
			if err := ent.RequireFeature(entitlement.FeatureTurboMode); err != nil {
				return s.proxySrv.Interception().GetConfig(), err
			}
		}
		if err := ent.CheckQuota(entitlement.QuotaGatewayActiveRules, countEnabledGateway(cfg.GatewayRules)); err != nil {
			return s.proxySrv.Interception().GetConfig(), err
		}
		if err := ent.CheckQuota(entitlement.QuotaMirrorActiveRules, countEnabledMirror(cfg.MirrorRules)); err != nil {
			return s.proxySrv.Interception().GetConfig(), err
		}
		if err := ent.CheckQuota(entitlement.QuotaBreakpointActiveRules, countEnabledBreakpoint(cfg.BreakpointRules)); err != nil {
			return s.proxySrv.Interception().GetConfig(), err
		}
		customSSL := 0
		for _, p := range cfg.SSLProxyProfiles {
			if !p.Locked && p.ID != "ssl_bypass_apple" {
				customSSL++
			}
		}
		if err := ent.CheckQuota(entitlement.QuotaSSLCustomProfiles, customSSL); err != nil {
			return s.proxySrv.Interception().GetConfig(), err
		}
		if cfg.Throttling.Enabled && !entitlement.IsBuiltinThrottling(cfg.Throttling) {
			if err := ent.RequireFeature(entitlement.FeatureThrottlingCustom); err != nil {
				return s.proxySrv.Interception().GetConfig(), err
			}
		}
	}
	if cfg.GatewayRules == nil {
		cfg.GatewayRules = []model.GatewayRule{}
	}
	if cfg.MirrorRules == nil {
		cfg.MirrorRules = []model.MirrorRule{}
	}
	if cfg.BreakpointRules == nil {
		cfg.BreakpointRules = []model.BreakpointRule{}
	}
	if cfg.ScriptRules == nil {
		cfg.ScriptRules = s.proxySrv.Interception().GetConfig().ScriptRules
		if cfg.ScriptRules == nil {
			cfg.ScriptRules = []model.ScriptRule{}
		}
	}
	model.EnsureSSLProxyProfiles(&cfg)
	s.proxySrv.Interception().SetConfig(cfg)
	proxy.SetDNSCacheEnabled(!cfg.DNSCacheDisabled)
	var err error
	if !cfg.IncognitoMode && s.store != nil {
		err = s.store.SaveInterceptionConfig(cfg)
	}
	if s.bus != nil {
		s.bus.Emit("interception:updated", cfg)
	}
	return cfg, err
}

// ListPendingBreakpoints returns requests/responses currently paused at breakpoints.
func (s *ProxyService) ListPendingBreakpoints() []model.BreakpointHit {
	return s.proxySrv.Interception().ListPending()
}

// ResolveBreakpoint resumes or aborts a paused breakpoint hit.
func (s *ProxyService) ResolveBreakpoint(res model.BreakpointResolution) bool {
	return s.proxySrv.Interception().Resolve(res)
}

// SetSecondaryProxy configures and persists an upstream HTTP/SOCKS5 secondary proxy URL.
func (s *ProxyService) SetSecondaryProxy(rawURL string) (ProxyStatus, error) {
	if err := s.checkSecondaryProxy(rawURL); err != nil {
		return s.GetStatus(), err
	}
	enabled := 0
	if strings.TrimSpace(rawURL) != "" {
		enabled++
	}
	for _, rule := range s.GetSecondaryProxyRules() {
		if rule.Enabled {
			enabled++
		}
	}
	s.mu.Lock()
	ent := s.entitlement
	s.mu.Unlock()
	if ent != nil {
		if err := ent.CheckQuota(entitlement.QuotaSecondaryProxies, enabled); err != nil {
			return s.GetStatus(), err
		}
	}
	if err := s.proxySrv.SetSecondaryProxy(rawURL); err != nil {
		return s.GetStatus(), err
	}
	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.SecondaryProxyURL = strings.TrimSpace(rawURL) })
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
	st := s.buildStatusLocked()
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("proxy:state", st)
		s.bus.Emit("prefs:updated", snap)
	}
	return st, nil
}

// GetSecondaryProxyRules returns saved host-specific secondary proxy rules.
func (s *ProxyService) GetSecondaryProxyRules() []model.SecondaryProxyRule {
	p := readPrefsSnapshot(s.prefs)
	if p.SecondaryProxyRules == nil {
		return []model.SecondaryProxyRule{}
	}
	return append([]model.SecondaryProxyRule{}, p.SecondaryProxyRules...)
}

// SetSecondaryProxyRules validates, persists, and applies host-specific upstream proxies.
func (s *ProxyService) SetSecondaryProxyRules(rules []model.SecondaryProxyRule) ([]model.SecondaryProxyRule, error) {
	normalized := make([]model.SecondaryProxyRule, 0, len(rules))
	enabled := 0
	for _, rule := range rules {
		rule.Name = strings.TrimSpace(rule.Name)
		rule.Pattern = strings.TrimSpace(rule.Pattern)
		rule.URL = strings.TrimSpace(rule.URL)
		if rule.URL == "" {
			continue
		}
		if err := s.checkSecondaryProxy(rule.URL); err != nil {
			return s.GetSecondaryProxyRules(), err
		}
		if rule.ID == "" {
			rule.ID = fmt.Sprintf("sp-%d-%d", timeNowMilli(), len(normalized))
		}
		if rule.Name == "" {
			rule.Name = rule.Pattern
			if rule.Name == "" {
				rule.Name = "默认"
			}
		}
		if rule.Enabled {
			enabled++
		}
		normalized = append(normalized, rule)
	}
	if strings.TrimSpace(s.prefsSnapshot().SecondaryProxyURL) != "" {
		enabled++
	}
	s.mu.Lock()
	ent := s.entitlement
	s.mu.Unlock()
	if ent != nil {
		if err := ent.CheckQuota(entitlement.QuotaSecondaryProxies, enabled); err != nil {
			return s.GetSecondaryProxyRules(), err
		}
	}
	if err := s.proxySrv.SetSecondaryProxyRules(normalized); err != nil {
		return s.GetSecondaryProxyRules(), err
	}
	s.mu.Lock()
	snap := mutatePrefs(s.prefs, func(p *model.AppPrefs) { p.SecondaryProxyRules = normalized })
	if s.store != nil {
		_ = s.store.SavePrefs(snap)
	}
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("prefs:updated", snap)
	}
	return normalized, nil
}

func (s *ProxyService) checkSecondaryProxy(rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil
	}
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return err
	}
	scheme := strings.ToLower(parsed.Scheme)
	s.mu.Lock()
	ent := s.entitlement
	s.mu.Unlock()
	if ent == nil {
		return nil
	}
	switch scheme {
	case "http", "https":
		return nil
	case "socks5", "socks5h", "socks":
		return ent.RequireFeature(entitlement.FeatureSecondaryProxyMulti)
	default:
		return fmt.Errorf("unsupported secondary proxy scheme: %s", scheme)
	}
}

// ReapplySecondaryProxy applies the saved upstream proxy only when the current plan allows it.
func (s *ProxyService) ReapplySecondaryProxy() {
	p := readPrefsSnapshot(s.prefs)
	raw := p.SecondaryProxyURL
	rules := append([]model.SecondaryProxyRule(nil), p.SecondaryProxyRules...)
	s.mu.Lock()
	ent := s.entitlement
	s.mu.Unlock()
	if err := s.checkSecondaryProxy(raw); err != nil {
		raw = ""
	}
	allowed := make([]model.SecondaryProxyRule, 0, len(rules))
	enabled := 0
	if strings.TrimSpace(raw) != "" {
		enabled++
	}
	limit := -1
	if ent != nil {
		limit = ent.QuotaLimit(entitlement.QuotaSecondaryProxies)
	}
	for _, rule := range rules {
		if err := s.checkSecondaryProxy(rule.URL); err != nil {
			rule.Enabled = false
		}
		if rule.Enabled {
			if limit >= 0 && enabled >= limit {
				rule.Enabled = false
			} else {
				enabled++
			}
		}
		allowed = append(allowed, rule)
	}
	_ = s.proxySrv.SetSecondaryProxy(raw)
	_ = s.proxySrv.SetSecondaryProxyRules(allowed)
}
