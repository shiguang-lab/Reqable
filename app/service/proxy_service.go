package service

import (
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"syscall"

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
	listenAddr := fmt.Sprintf("%s:%d", displayHost, s.prefs.ProxyPort)
	if s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
		listenAddr = s.proxySrv.Addr()
	}
	return ProxyStatus{
		Running:             s.proxySrv.IsRunning(),
		Host:                displayHost,
		Port:                s.prefs.ProxyPort,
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
	h := s.prefs.ProxyHost
	if h == "" || h == "127.0.0.1" {
		return "0.0.0.0"
	}
	return h
}

func (s *ProxyService) displayHostLocked() string {
	h := s.prefs.ProxyHost
	if h != "" && h != "127.0.0.1" && h != "0.0.0.0" {
		return h
	}
	if ip := detectLANIPv4(); ip != "" {
		return ip
	}
	return "127.0.0.1"
}

// ListLocalIPs returns active IPv4 interface addresses for the capsule IP switcher popup.
func (s *ProxyService) ListLocalIPs() []string {
	var ips []string
	seen := make(map[string]struct{})
	if ifaces, err := net.Interfaces(); err == nil {
		for _, iface := range ifaces {
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
				continue
			}
			addrs, err := iface.Addrs()
			if err != nil {
				continue
			}
			for _, addr := range addrs {
				ipNet, ok := addr.(*net.IPNet)
				if !ok {
					continue
				}
				ip4 := ipNet.IP.To4()
				if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() {
					continue
				}
				str := ip4.String()
				if _, exists := seen[str]; !exists {
					seen[str] = struct{}{}
					ips = append(ips, str)
				}
			}
		}
	}
	if len(ips) == 0 {
		ips = append(ips, "127.0.0.1")
	}
	return ips
}

// SetDisplayHost selects which local interface IP to display in the status capsule.
func (s *ProxyService) SetDisplayHost(host string) ProxyStatus {
	s.mu.Lock()
	s.prefs.ProxyHost = strings.TrimSpace(host)
	_ = s.store.SavePrefs(*s.prefs)
	st := s.buildStatusLocked()
	s.mu.Unlock()
	s.bus.Emit("proxy:state", st)
	return st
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
			if ip == nil || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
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
	s.mu.Lock()
	port := s.prefs.ProxyPort
	addr := fmt.Sprintf("%s:%d", s.bindHostLocked(), port)
	s.mu.Unlock()

	if err := s.proxySrv.Start(addr); err != nil {
		return s.GetStatus(), formatListenError(port, err)
	}

	s.mu.Lock()
	if (s.prefs.AutoSystemProxy || s.prefs.OverrideSystemProxy) && s.sysProxy != nil {
		if err := s.sysProxy.Enable(s.sysProxyHostLocked(), s.prefs.ProxyPort); err == nil {
			s.sysProxyActive = true
		}
	}
	st := s.buildStatusLocked()
	s.mu.Unlock()
	s.bus.Emit("proxy:state", st)
	return st, nil
}

// Stop stops the MITM proxy listener and restores system proxy if active.
func (s *ProxyService) Stop() (ProxyStatus, error) {
	s.mu.Lock()
	if s.sysProxyActive && s.sysProxy != nil {
		_ = s.sysProxy.Disable()
		s.sysProxyActive = false
	}
	s.mu.Unlock()

	err := s.proxySrv.Stop()

	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
	return st, err
}

// SetPort updates the proxy port (restarting if already running).
func (s *ProxyService) SetPort(port int) (ProxyStatus, error) {
	if port < 1 || port > 65535 {
		return s.GetStatus(), fmt.Errorf("invalid port: %d", port)
	}
	s.mu.Lock()
	wasRunning := s.proxySrv.IsRunning()
	s.prefs.ProxyPort = port
	_ = s.store.SavePrefs(*s.prefs)
	addr := fmt.Sprintf("%s:%d", s.bindHostLocked(), s.prefs.ProxyPort)
	s.mu.Unlock()

	if wasRunning {
		_ = s.proxySrv.Stop()
		if err := s.proxySrv.Start(addr); err != nil {
			return s.GetStatus(), formatListenError(port, err)
		}
		s.mu.Lock()
		if s.sysProxyActive && s.sysProxy != nil {
			_ = s.sysProxy.Enable(s.sysProxyHostLocked(), s.prefs.ProxyPort)
		}
		s.mu.Unlock()
	}

	st := s.GetStatus()
	s.bus.Emit("proxy:state", st)
	return st, nil
}

func formatListenError(port int, err error) error {
	if errors.Is(err, syscall.EADDRINUSE) || strings.Contains(strings.ToLower(err.Error()), "address already in use") {
		return fmt.Errorf("端口 %d 已被占用（若原版 Askable 正在运行，即使暂停调试也会监听该端口），请退出原版 Askable 或点击顶部编辑按钮更换端口", port)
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
			err = s.sysProxy.Enable(s.sysProxyHostLocked(), s.prefs.ProxyPort)
		} else {
			err = s.sysProxy.Disable()
		}
	}
	if err == nil {
		s.sysProxyActive = enabled
		if s.proxySrv.IsRunning() {
			s.prefs.AutoSystemProxy = enabled
		}
		s.prefs.OverrideSystemProxy = enabled
		_ = s.store.SavePrefs(*s.prefs)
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
	s.prefs.SSLBypassHosts = hosts
	if s.store != nil {
		if err := s.store.SavePrefs(*s.prefs); err != nil {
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
}

// GetInterceptionConfig returns the active interception, throttling, gateway, mirror, and breakpoint rules.
func (s *ProxyService) GetInterceptionConfig() model.InterceptionConfig {
	return s.proxySrv.Interception().GetConfig()
}

// SetInterceptionConfig updates and persists proxy interception settings.
func (s *ProxyService) SetInterceptionConfig(cfg model.InterceptionConfig) (model.InterceptionConfig, error) {
	if cfg.GatewayRules == nil {
		cfg.GatewayRules = []model.GatewayRule{}
	}
	if cfg.MirrorRules == nil {
		cfg.MirrorRules = []model.MirrorRule{}
	}
	if cfg.BreakpointRules == nil {
		cfg.BreakpointRules = []model.BreakpointRule{}
	}
	s.proxySrv.Interception().SetConfig(cfg)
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
	if err := s.proxySrv.SetSecondaryProxy(rawURL); err != nil {
		return s.GetStatus(), err
	}
	s.mu.Lock()
	s.prefs.SecondaryProxyURL = strings.TrimSpace(rawURL)
	if s.store != nil {
		_ = s.store.SavePrefs(*s.prefs)
	}
	st := s.buildStatusLocked()
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("proxy:state", st)
	}
	return st, nil
}
