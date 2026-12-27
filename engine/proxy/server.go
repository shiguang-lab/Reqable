package proxy

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
	"github.com/askable/askable/platform/procinfo"
	utls "github.com/refraction-networking/utls"
)

// Server implements a multi-protocol HTTP/HTTPS MITM proxy integrated with Capture and Rewrite engines.
type Server struct {
	mu             sync.RWMutex
	running        bool
	listener       net.Listener
	extraListeners []net.Listener
	httpServer     *http.Server
	addr           string
	port           int
	certMgr        *cert.Manager
	procResolver   procinfo.Resolver
	captureMgr     *capture.Manager
	rewriteEng     *rules.RewriteEngine
	bypassHosts    map[string]bool
	hostIPsMu      sync.RWMutex
	hostIPs        map[string]string // host -> latest resolved remote ip:port (bounded)
	secondaryURL   *url.URL
	secondaryRules []compiledSecondaryRule
	transport      *http.Transport
	roundTripper   *browserRoundTripper
	intercept      *InterceptionController
	nextConnID     atomic.Int64
	onState        func(running bool, addr string)
	onScriptLogs   func(logs []model.ScriptLogEntry)
	// localAPI handles Askable-compatible app APIs on the proxy port (MCP / CLI).
	// Return true when the request was handled.
	localAPI func(w http.ResponseWriter, r *http.Request) bool
	// directHandler serves extra direct routes on the proxy port, such as device setup.
	directHandler func(w http.ResponseWriter, r *http.Request) bool
	reverseMu        sync.Mutex
	reverseListeners map[string]*reverseRuntime
}

// Config configures the MITM proxy Server dependencies.
type Config struct {
	CertManager   *cert.Manager
	ProcResolver  procinfo.Resolver
	CaptureMgr    *capture.Manager
	RewriteEngine *rules.RewriteEngine
}

// NewServer constructs a proxy Server ready to start on a configured address.
func NewServer(cfg Config) *Server {
	s := &Server{
		certMgr:      cfg.CertManager,
		procResolver: cfg.ProcResolver,
		captureMgr:   cfg.CaptureMgr,
		rewriteEng:   cfg.RewriteEngine,
		bypassHosts:  make(map[string]bool),
		hostIPs:      make(map[string]string),
		intercept:    NewInterceptionController(),
	}
	s.roundTripper = newBrowserRoundTripper(func(host string) (*url.URL, *tls.Config) {
		s.mu.RLock()
		defer s.mu.RUnlock()
		var tlsCfg *tls.Config
		if s.transport != nil {
			tlsCfg = s.transport.TLSClientConfig
		}
		return s.pickSecondaryLocked(host), tlsCfg
	})
	s.transport = s.buildTransport()
	return s
}

// Interception returns the proxy's interception controller (Gateway, Mirror, Breakpoint, Throttling).
func (s *Server) Interception() *InterceptionController {
	return s.intercept
}

// CertManager returns the proxy's Root CA manager.
func (s *Server) CertManager() *cert.Manager {
	return s.certMgr
}

func (s *Server) buildTransport() *http.Transport {
	return &http.Transport{
		ForceAttemptHTTP2:     true,
		DisableCompression:    true,
		MaxIdleConns:          256,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
		TLSClientConfig: &tls.Config{
			InsecureSkipVerify: false,
		},
		Proxy: func(req *http.Request) (*url.URL, error) {
			host := ""
			if req != nil && req.URL != nil {
				host = req.URL.Hostname()
			}
			s.mu.RLock()
			defer s.mu.RUnlock()
			return cloneProxyURL(s.pickSecondaryLocked(host)), nil
		},
	}
}

// SetOnStateChange registers a callback invoked when the proxy starts or stops.
func (s *Server) SetOnStateChange(fn func(running bool, addr string)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onState = fn
}

// SetOnScriptLogs registers a callback invoked when script rules emit console logs or errors.
func (s *Server) SetOnScriptLogs(fn func(logs []model.ScriptLogEntry)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onScriptLogs = fn
}

func (s *Server) emitScriptLogs(logs []model.ScriptLogEntry) {
	if len(logs) == 0 {
		return
	}
	s.mu.RLock()
	fn := s.onScriptLogs
	s.mu.RUnlock()
	if fn != nil {
		fn(logs)
	}
}

// SetLocalAPIHandler registers the handler for direct local API routes
// (for example /capture/rewrite/* used by the official MCP server).
func (s *Server) SetLocalAPIHandler(fn func(w http.ResponseWriter, r *http.Request) bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.localAPI = fn
}

// SetBypassHosts sets hostnames that should be tunneled without TLS MITM interception.
func (s *Server) SetBypassHosts(hosts []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.bypassHosts = make(map[string]bool, len(hosts))
	for _, h := range hosts {
		h = strings.ToLower(strings.TrimSpace(h))
		if h != "" {
			s.bypassHosts[h] = true
		}
	}
}

// SetDirectHandler registers extra routes served when a client talks to the proxy port directly.
func (s *Server) SetDirectHandler(fn func(w http.ResponseWriter, r *http.Request) bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.directHandler = fn
}

// SetSecondaryProxy configures an optional catch-all upstream HTTP/SOCKS5 proxy URL.
func (s *Server) SetSecondaryProxy(rawURL string) error {
	s.mu.Lock()
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		s.secondaryURL = nil
		rt := s.roundTripper
		tr := s.transport
		s.mu.Unlock()
		closeSecondaryIdle(rt, tr)
		return nil
	}
	parsed, err := parseSecondaryURL(rawURL)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	s.secondaryURL = parsed
	rt := s.roundTripper
	tr := s.transport
	s.mu.Unlock()
	closeSecondaryIdle(rt, tr)
	return nil
}

func closeSecondaryIdle(rt *browserRoundTripper, tr *http.Transport) {
	if rt != nil {
		rt.CloseIdleConnections()
	}
	if tr != nil {
		tr.CloseIdleConnections()
	}
}

func (s *Server) upstreamProxyHost() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.secondaryURL == nil {
		return ""
	}
	return s.secondaryURL.Host
}

func connIDFromAddr(addr string) string {
	_, port, err := net.SplitHostPort(strings.TrimSpace(addr))
	if err == nil && port != "" {
		return port
	}
	return ""
}

func listenNetwork(listenAddr string) string {
	host, _, err := net.SplitHostPort(listenAddr)
	if err != nil {
		return "tcp"
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.To4() != nil {
			return "tcp4"
		}
		return "tcp6"
	}
	return "tcp"
}

// Start binds host:port and starts serving HTTP and HTTPS MITM proxy traffic.
func (s *Server) Start(listenAddr string) error {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return nil
	}
	ln, err := net.Listen(listenNetwork(listenAddr), listenAddr)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	srv := &http.Server{
		Handler:           http.HandlerFunc(s.handleProxyHTTP),
		ReadHeaderTimeout: 30 * time.Second,
		ConnContext:       s.connContext,
	}
	s.listener = ln
	s.extraListeners = nil
	s.httpServer = srv
	s.addr = ln.Addr().String()
	boundPort := 0
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
		s.port = tcpAddr.Port
		boundPort = tcpAddr.Port
	}
	var ln6 net.Listener
	if boundPort > 0 {
		if host, _, splitErr := net.SplitHostPort(listenAddr); splitErr == nil {
			switch host {
			case "0.0.0.0":
				if l6, e6 := net.Listen("tcp6", net.JoinHostPort("::", strconv.Itoa(boundPort))); e6 == nil {
					ln6 = l6
					s.extraListeners = append(s.extraListeners, l6)
				}
			case "127.0.0.1":
				if l6, e6 := net.Listen("tcp6", net.JoinHostPort("::1", strconv.Itoa(boundPort))); e6 == nil {
					ln6 = l6
					s.extraListeners = append(s.extraListeners, l6)
				}
			}
		}
	}
	s.running = true
	cb := s.onState
	addr := s.addr
	s.mu.Unlock()

	if cb != nil {
		cb(true, addr)
	}

	dl := newDispatchListener(ln, s.handleSOCKS)
	if ln6 != nil {
		dl.addListener(ln6)
	}

	go func() {
		err := srv.Serve(dl)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.Stop()
		}
	}()
	return nil
}

// Stop shuts down the proxy listener gracefully.
func (s *Server) Stop() error {
	if s.intercept != nil {
		s.intercept.AbortAll()
	}
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		return nil
	}
	srv := s.httpServer
	ln := s.listener
	extras := s.extraListeners
	rt := s.roundTripper
	s.running = false
	s.httpServer = nil
	s.listener = nil
	s.extraListeners = nil
	s.port = 0
	cb := s.onState
	s.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var err error
	if srv != nil {
		err = srv.Shutdown(ctx)
	}
	if ln != nil {
		_ = ln.Close()
	}
	for _, ex := range extras {
		_ = ex.Close()
	}
	if rt != nil {
		rt.CloseIdleConnections()
	}
	if cb != nil {
		cb(false, "")
	}
	return err
}

// IsRunning reports whether the proxy is listening.
func (s *Server) IsRunning() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.running
}

// Addr returns the current bound listen address (or empty if stopped).
func (s *Server) Addr() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.addr
}

func (s *Server) handleProxyHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		if s.isSelfTarget(r.Host) {
			http.Error(w, "Self-loop CONNECT rejected", http.StatusBadRequest)
			return
		}
		s.handleConnect(w, r)
		return
	}
	// Only handle direct local routes when targeting this proxy listener itself or missing a remote Host.
	// Origin-form requests with a remote Host (e.g. from transparent VPN/TUN proxies) are forwarded normally.
	if s.isSelfTarget(r.Host) || (r.URL.Host != "" && s.isSelfTarget(r.URL.Host)) || (!r.URL.IsAbs() && r.TLS == nil && strings.TrimSpace(r.Host) == "") {
		s.handleDirectLocalRequest(w, r)
		return
	}
	if shouldSilentBypassProcess(s.resolveProcWithHeaders(r.RemoteAddr, r.Header)) {
		s.forwardWithoutCapture(w, r, "http")
		return
	}
	s.handleRequest(w, r, "http")
}

func (s *Server) isSelfTarget(hostport string) bool {
	if hostport == "" {
		return false
	}
	s.mu.RLock()
	proxyPort := s.port
	s.mu.RUnlock()
	if proxyPort <= 0 {
		return false
	}
	host, portStr, err := net.SplitHostPort(hostport)
	if err != nil {
		if proxyPort != 80 {
			return false
		}
		host = strings.TrimSuffix(strings.TrimPrefix(hostport, "["), "]")
		portStr = "80"
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port != proxyPort {
		return false
	}
	if host == "" || strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsUnspecified() {
		return true
	}
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return false
	}
	for _, a := range addrs {
		if ipNet, ok := a.(*net.IPNet); ok && ipNet.IP.Equal(ip) {
			return true
		}
	}
	return false
}

func (s *Server) handleDirectLocalRequest(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if (p == "/ca.crt" || p == "/ssl") && s.certMgr != nil {
		pem := s.certMgr.CACertPEM()
		w.Header().Set("Content-Type", "application/x-x509-ca-cert")
		w.Header().Set("Content-Disposition", `attachment; filename="askable-ca.crt"`)
		w.Header().Set("Content-Length", strconv.Itoa(len(pem)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(pem)
		return
	}
	s.mu.RLock()
	localAPI := s.localAPI
	directHandler := s.directHandler
	s.mu.RUnlock()
	if directHandler != nil && directHandler(w, r) {
		return
	}
	if localAPI != nil && localAPI(w, r) {
		return
	}
	if p == "/mcp/command" || strings.HasPrefix(p, "/mcp/") {
		http.Error(w, "Askable MCP control bridge is not served on Askable", http.StatusNotFound)
		return
	}
	http.Error(w, "Direct connection to Askable proxy port", http.StatusBadRequest)
}

func (s *Server) handleConnect(w http.ResponseWriter, r *http.Request) {
	targetHost := r.Host
	hostname := targetHost
	port := "443"
	if h, p, splitErr := net.SplitHostPort(targetHost); splitErr == nil {
		hostname = h
		port = p
	} else if hostname != "" {
		targetHost = net.JoinHostPort(hostname, port)
	}

	if shouldSilentBypassProcess(s.resolveProcWithHeaders(r.RemoteAddr, r.Header)) {
		s.tunnelPlainSilent(w, r, targetHost)
		return
	}

	gwScheme := "https"
	if port == "80" {
		gwScheme = "http"
	}
	gwTarget := gwScheme + "://" + targetHost
	switch decision, ruleName := s.evaluateGateway(gwTarget); decision {
	case "block":
		s.recordGatewayBlock(http.MethodConnect, gwScheme, hostname, port, "/", gwTarget, "HTTP/1.1", r.RemoteAddr, ruleName)
		http.Error(w, "Blocked by Gateway: "+ruleName, http.StatusForbidden)
		return
	case "suspend":
		s.suspendGateway(w, r, http.MethodConnect, gwScheme, hostname, port, "/", gwTarget, ruleName)
		return
	case "bypass":
		s.tunnelPlain(w, r, targetHost)
		return
	}

	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "hijacking not supported", http.StatusInternalServerError)
		return
	}
	clientConn, brw, err := hj.Hijack()
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}

	if _, err := io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		_ = clientConn.Close()
		return
	}

	// Preserve any bytes already buffered by net/http's bufio.Reader (e.g. pipelined payload)
	// and inspect the inner stream so plain HTTP over CONNECT (e.g. port 80) is not forced into TLS.
	var pc *peekConn
	if brw != nil && brw.Reader != nil {
		pc = &peekConn{Conn: clientConn, r: brw.Reader}
	} else {
		pc = newPeekConn(clientConn)
	}

	meta := connMetaFromContext(r.Context())
	s.routeTunnelStream(pc, targetHost, hostname, r.RemoteAddr, meta)
}

// tunnelPlain handles CONNECT by establishing a raw TCP tunnel without MITM (gateway 绕行).
func (s *Server) tunnelPlain(w http.ResponseWriter, r *http.Request, targetHost string) {
	s.tunnelPlainWithHide(w, r, targetHost, false)
}

// tunnelPlainSilent establishes a raw TCP tunnel without MITM or capture recording.
func (s *Server) tunnelPlainSilent(w http.ResponseWriter, r *http.Request, targetHost string) {
	s.tunnelPlainWithHide(w, r, targetHost, true)
}

func (s *Server) tunnelPlainWithHide(w http.ResponseWriter, r *http.Request, targetHost string, forceHide bool) {
	meta := connMetaFromContext(r.Context())
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "hijacking not supported", http.StatusInternalServerError)
		return
	}
	clientConn, brw, err := hj.Hijack()
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
	if _, err := io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		_ = clientConn.Close()
		return
	}
	var pc *peekConn
	if brw != nil && brw.Reader != nil {
		pc = &peekConn{Conn: clientConn, r: brw.Reader}
	} else {
		pc = newPeekConn(clientConn)
	}
	s.tunnelRawWithHide(pc, targetHost, r.RemoteAddr, meta, forceHide)
}

// suspendGateway parks the client connection until it disconnects (gateway 挂起).
func (s *Server) suspendGateway(w http.ResponseWriter, r *http.Request, method, scheme, host, port, path, rawURL, ruleName string) {
	if ruleName == "" {
		ruleName = "Gateway Suspend"
	}
	id, seq, gen := s.captureMgr.NextIDWithGen()
	appInfo := s.resolveProcWithHeaders(r.RemoteAddr, r.Header)
	now := time.Now()
	cMeta := connMetaFromContext(r.Context())
	connID := seq
	connAtUs := now.UnixMicro()
	if cMeta != nil {
		if cMeta.id > 0 {
			connID = cMeta.id
		}
		if cMeta.connectedAtUs > 0 {
			connAtUs = cMeta.connectedAtUs
		}
	}
	rec := &model.TrafficRecord{
		ID:           id,
		Sequence:     seq,
		ClearGen:     gen,
		Method:       method,
		Scheme:       scheme,
		Host:         host,
		Port:         port,
		Path:         path,
		URL:          rawURL,
		Protocol:     r.Proto,
		State:        model.StateConnecting,
		ErrorMessage: "Suspended by Gateway rule: " + ruleName,
		ClientAddr:   r.RemoteAddr,
		ConnectionID: connIDFromAddr(r.RemoteAddr),
		Connection: &model.ConnectionInfo{
			ID:                 connID,
			ConnectedAtUs:      connAtUs,
			FrontendClientAddr: r.RemoteAddr,
			FrontendServerAddr: frontendServerAddrFromReq(r, cMeta),
		},
		Timing: model.TimingInfo{
			StartMs:    now.UnixMilli(),
			ReqStartUs: now.UnixMicro(),
		},
		MatchedRules: []model.MatchedRuleRef{
			{RuleName: ruleName, Stage: "request", Summary: "Gateway Suspended"},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	applyAppInfo(rec, appInfo)
	s.captureMgr.Upsert(rec)
	s.suspendGatewayConn(w, r, rec)
}

func (s *Server) suspendGatewayConn(w http.ResponseWriter, r *http.Request, rec *model.TrafficRecord) {
	hj, ok := w.(http.Hijacker)
	if !ok {
		<-r.Context().Done()
		rec.State = model.StateFailed
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		return
	}
	conn, _, err := hj.Hijack()
	if err != nil {
		<-r.Context().Done()
		rec.State = model.StateFailed
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		return
	}
	defer conn.Close()
	buf := make([]byte, 1)
	_, _ = conn.Read(buf)
	rec.State = model.StateFailed
	rec.UpdatedAt = time.Now()
	s.captureMgr.Upsert(rec)
}

// forwardWithoutCapture proxies an HTTP request without recording traffic (gateway 绕行).
func (s *Server) forwardWithoutCapture(w http.ResponseWriter, r *http.Request, defaultScheme string) {
	outReq := r.Clone(r.Context())
	if outReq.URL.Scheme == "" {
		outReq.URL.Scheme = defaultScheme
	}
	if outReq.URL.Host == "" {
		outReq.URL.Host = r.Host
	}
	outReq.RequestURI = ""
	s.mu.RLock()
	tr := s.transport
	s.mu.RUnlock()
	if tr == nil {
		tr = http.DefaultTransport.(*http.Transport)
	}
	resp, err := tr.RoundTrip(outReq)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	for k, vv := range resp.Header {
		for _, v := range vv {
			w.Header().Add(k, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func (s *Server) tunnelRaw(clientConn net.Conn, targetHost, clientAddr string, meta *connMeta) {
	s.tunnelRawWithHide(clientConn, targetHost, clientAddr, meta, false)
}

// tunnelRawSilent forwards a tunnel connection without MITM decryption or capture recording.
func (s *Server) tunnelRawSilent(clientConn net.Conn, targetHost, clientAddr string, meta *connMeta) {
	s.tunnelRawWithHide(clientConn, targetHost, clientAddr, meta, true)
}

func (s *Server) tunnelRawWithHide(clientConn net.Conn, targetHost, clientAddr string, meta *connMeta, forceHide bool) {
	defer clientConn.Close()
	if meta == nil {
		meta = s.newConnMeta(clientConn)
	}
	hideBypass := forceHide
	if !hideBypass && s.intercept != nil {
		hideBypass = model.ActiveSSLProxyProfile(s.intercept.GetEffectiveConfig()).HideBypassTraffic
	}
	var rec *model.TrafficRecord
	if !hideBypass {
		id, seq, gen := s.captureMgr.NextIDWithGen()
		appInfo := s.resolveProc(clientAddr)
		host, port := splitHostPortDefault(targetHost, "https")
		scheme := "https"
		if port == "80" {
			scheme = "http"
		}
		displayHost := host
		if port != "" && port != "443" && port != "80" {
			displayHost = net.JoinHostPort(host, port)
		}
		now := time.Now()
		rec = &model.TrafficRecord{
			ID:            id,
			Sequence:      seq,
			ClearGen:      gen,
			Method:        http.MethodConnect,
			Scheme:        scheme,
			Host:          host,
			Port:          port,
			Path:          "/",
			URL:           scheme + "://" + displayHost,
			Protocol:      "TCP",
			ClientAddr:    clientAddr,
			ConnectionID:  connIDFromAddr(clientAddr),
			State:         model.StateConnecting,
			MediaCategory: model.MediaUnknown,
			Connection: &model.ConnectionInfo{
				ID:                 meta.id,
				ConnectedAtUs:      meta.connectedAtUs,
				FrontendClientAddr: clientAddr,
				FrontendServerAddr: meta.localAddr,
			},
			Timing: model.TimingInfo{
				StartMs:    now.UnixMilli(),
				ReqStartUs: now.UnixMicro(),
			},
			CreatedAt: now,
			UpdatedAt: now,
		}
		applyAppInfo(rec, appInfo)
		s.captureMgr.Upsert(rec)
	}

	upstream, err := dialWithDNSCache(context.Background(), &net.Dialer{Timeout: 10 * time.Second}, targetHost)
	if err != nil {
		if rec != nil {
			rec.State = model.StateFailed
			rec.ErrorMessage = err.Error()
			rec.UpdatedAt = time.Now()
			s.captureMgr.Upsert(rec)
		}
		return
	}
	defer upstream.Close()
	if rec != nil {
		rec.RemoteAddr = upstream.RemoteAddr().String()
		if upstream.LocalAddr() != nil {
			rec.Connection.BackendClientAddr = upstream.LocalAddr().String()
		}
		rec.Connection.BackendServerAddr = rec.RemoteAddr
		rec.StatusCode = 200
		rec.State = model.StateCompleted
		rec.Timing.TotalMs = float64(time.Since(rec.CreatedAt).Microseconds()) / 1000.0
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
	}

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = io.Copy(upstream, clientConn)
		if cw, ok := upstream.(interface{ CloseWrite() error }); ok {
			_ = cw.CloseWrite()
		}
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(clientConn, upstream)
		if cw, ok := clientConn.(interface{ CloseWrite() error }); ok {
			_ = cw.CloseWrite()
		}
	}()
	wg.Wait()
}

type clientHelloMetaCtxKey struct{}

type clientHelloMeta struct {
	alpn         []string
	cipherSuites []string
}

func (s *Server) serveMITMTLS(clientConn net.Conn, targetHost, hostname, clientAddr string, meta *connMeta) {
	if meta == nil {
		meta = s.newConnMeta(clientConn)
	}
	var hijacked atomic.Bool
	defer func() {
		// If the connection was hijacked (e.g. wss:// WebSocket), handleWebSocket owns closing it.
		if !hijacked.Load() {
			_ = clientConn.Close()
		}
	}()

	var sniMu sync.Mutex
	effectiveHost := hostname
	var clientALPN []string
	var clientCiphers []string
	tlsCfg := &tls.Config{
		// Prefer HTTP/2 when supported by the client, falling back to HTTP/1.1.
		NextProtos: []string{"h2", "http/1.1"},
		GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
			name := hostname
			if hello != nil {
				sniMu.Lock()
				if hello.ServerName != "" {
					name = hello.ServerName
					effectiveHost = name
				}
				if len(hello.SupportedProtos) > 0 {
					clientALPN = append([]string(nil), hello.SupportedProtos...)
				}
				if len(hello.CipherSuites) > 0 {
					clientCiphers = cipherSuiteNames(hello.CipherSuites)
				}
				sniMu.Unlock()
			}
			certHost := name
			if rule := s.findMirrorRuleForHost(hostname); rule != nil {
				mirrorHost := mirrorHostOnly(rule.Target)
				switch model.NormalizeMirrorRewriteMode(rule.CertCN) {
				case model.MirrorRewriteConnect:
					certHost = hostname
				case model.MirrorRewriteMirror:
					if mirrorHost != "" {
						certHost = mirrorHost
					}
				default:
					// preserve: keep client SNI / hello name
				}
			}
			return s.certMgr.GetCertificateForHost(certHost)
		},
	}

	tlsConn := tls.Server(clientConn, tlsCfg)
	hsCtx, hsCancel := context.WithTimeout(context.Background(), 15*time.Second)
	err := tlsConn.HandshakeContext(hsCtx)
	hsCancel()
	sniMu.Lock()
	failHost := effectiveHost
	capturedALPN := append([]string(nil), clientALPN...)
	capturedCiphers := append([]string(nil), clientCiphers...)
	sniMu.Unlock()
	if err != nil {
		// Previously this path returned without capturing anything, so phone
		// native apps that reject the user CA looked like "no traffic".
		s.recordTLSHandshakeFailure(targetHost, failHost, clientAddr, err, meta, capturedALPN, capturedCiphers)
		_ = tlsConn.Close()
		return
	}

	done := make(chan struct{})
	var closeOnce sync.Once
	markDone := func() {
		closeOnce.Do(func() { close(done) })
	}

	ln := &singleConnListener{
		conn: tlsConn,
		addr: tlsConn.LocalAddr(),
		done: done,
	}

	helloMeta := &clientHelloMeta{
		alpn:         capturedALPN,
		cipherSuites: capturedCiphers,
	}
	mitmSrv := &http.Server{
		ReadHeaderTimeout: 30 * time.Second,
		BaseContext: func(_ net.Listener) context.Context {
			ctx := withConnMeta(context.Background(), meta)
			return context.WithValue(ctx, clientHelloMetaCtxKey{}, helloMeta)
		},
		ConnState: func(_ net.Conn, state http.ConnState) {
			if state == http.StateHijacked {
				hijacked.Store(true)
				markDone()
			} else if state == http.StateClosed {
				markDone()
			}
		},
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host == "" {
				r.Host = targetHost
			}
			if r.URL.Host == "" {
				r.URL.Host = r.Host
			}
			if r.URL.Scheme == "" {
				r.URL.Scheme = "https"
			}
			// Preserve original client remote address for procinfo attribution
			if clientAddr != "" {
				r.RemoteAddr = clientAddr
			}
			s.handleRequest(w, r, "https")
		}),
	}
	_ = mitmSrv.Serve(ln)
	markDone()
}

const maxProxyBodyBytes = 64 << 20

// readBoundedBody reads up to maxBytes from r, returning an error if exceeded.
func readBoundedBody(r io.Reader, maxBytes int64) ([]byte, error) {
	if r == nil {
		return nil, nil
	}
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("body exceeds %d bytes limit", maxBytes)
	}
	return data, nil
}

func (s *Server) handleRequest(w http.ResponseWriter, r *http.Request, defaultScheme string) {
	reqURL := cloneURL(r.URL)
	if reqURL.Scheme == "" {
		reqURL.Scheme = defaultScheme
	}
	if reqURL.Host == "" {
		reqURL.Host = r.Host
	}
	host, port := splitHostPortDefault(reqURL.Host, reqURL.Scheme)

	switch decision, ruleName := s.evaluateGateway(reqURL.String()); decision {
	case "block":
		s.recordGatewayBlock(r.Method, reqURL.Scheme, host, port, nonEmptyPath(reqURL.Path), reqURL.String(), r.Proto, r.RemoteAddr, ruleName, r.Header)
		http.Error(w, "Blocked by Gateway: "+ruleName, http.StatusForbidden)
		return
	case "suspend":
		s.suspendGateway(w, r, r.Method, reqURL.Scheme, host, port, nonEmptyPath(reqURL.Path), reqURL.String(), ruleName)
		return
	case "bypass":
		s.forwardWithoutCapture(w, r, defaultScheme)
		return
	}

	if isWebSocketUpgrade(r) {
		s.handleWebSocket(w, r, defaultScheme)
		return
	}

	startTime := time.Now()
	id, seq, gen := s.captureMgr.NextIDWithGen()
	appInfo := s.resolveProcWithHeaders(r.RemoteAddr, r.Header)

	var reqBodyBytes []byte
	if r.Body != nil {
		var rErr error
		reqBodyBytes, rErr = readBoundedBody(r.Body, maxProxyBodyBytes)
		_ = r.Body.Close()
		if rErr != nil {
			http.Error(w, "Request Entity Too Large", http.StatusRequestEntityTooLarge)
			return
		}
	}

	icCfg := model.DefaultInterceptionConfig()
	if s.intercept != nil {
		icCfg = s.intercept.GetEffectiveConfig()
	}

	reqCT := r.Header.Get("Content-Type")
	reqCE := r.Header.Get("Content-Encoding")
	reqText, reqHex, reqBin := decodeBodyWithTurbo(reqBodyBytes, reqCE, reqCT, icCfg.TurboMode)

	rawProto := r.Proto
	if r.TLS != nil && r.TLS.NegotiatedProtocol != "" {
		rawProto = r.TLS.NegotiatedProtocol
	}
	protoStr := normalizeProtocol(rawProto, "")
	cMeta := connMetaFromContext(r.Context())
	connID := seq
	connAtUs := startTime.UnixMicro()
	if cMeta != nil {
		if cMeta.id > 0 {
			connID = cMeta.id
		}
		if cMeta.connectedAtUs > 0 {
			connAtUs = cMeta.connectedAtUs
		}
	}
	frontendSrvAddr := frontendServerAddrFromReq(r, cMeta)

	rec := &model.TrafficRecord{
		ID:             id,
		Sequence:       seq,
		ClearGen:       gen,
		Method:         r.Method,
		Scheme:         reqURL.Scheme,
		Host:           host,
		Port:           port,
		Path:           nonEmptyPath(reqURL.Path),
		RawQuery:       reqURL.RawQuery,
		URL:            reqURL.String(),
		Protocol:       protoStr,
		ClientAddr:     r.RemoteAddr,
		ConnectionID:   connIDFromAddr(r.RemoteAddr),
		Proxy:          s.upstreamProxyHost(),
		State:          model.StateSending,
		ContentType:    reqCT,
		ReqContentType: reqCT,
		MediaCategory:  model.ClassifyMediaCategory(reqCT, protoStr, reqURL.Path),
		ReqHeaders:     headersToEntries(r.Header),
		ReqBody:        BoundedReqBody(reqBodyBytes),
		ReqBodyText:    reqText,
		ReqBodyHex:     reqHex,
		ReqBodySize:    int64(len(reqBodyBytes)),
		ReqIsBinary:    reqBin,
		KeepAlive:      !r.Close,
		Connection: &model.ConnectionInfo{
			ID:                 connID,
			ConnectedAtUs:      connAtUs,
			FrontendClientAddr: r.RemoteAddr,
			FrontendServerAddr: frontendSrvAddr,
		},
		Timing: model.TimingInfo{
			StartMs:    startTime.UnixMilli(),
			ReqStartUs: startTime.UnixMicro(),
		},
		CreatedAt: startTime,
		UpdatedAt: startTime,
	}
	applyAppInfo(rec, appInfo)
	if r.TLS != nil {
		var clientALPN, clientCiphers []string
		if ch, ok := r.Context().Value(clientHelloMetaCtxKey{}).(*clientHelloMeta); ok && ch != nil {
			clientALPN = append([]string(nil), ch.alpn...)
			clientCiphers = append([]string(nil), ch.cipherSuites...)
		}
		rec.TLS = &model.TLSInfo{
			Version:            tlsVersionName(r.TLS.Version),
			CipherSuite:        formatCipherSuiteName(r.TLS.CipherSuite),
			ALPN:               r.TLS.NegotiatedProtocol,
			ClientALPN:         clientALPN,
			ClientCipherSuites: clientCiphers,
			ServerName:         r.TLS.ServerName,
			Intercepted:        true,
		}
	}
	s.captureMgr.Upsert(rec)

	// Build outgoing upstream request
	var outBody io.ReadCloser
	if len(reqBodyBytes) > 0 {
		outBody = io.NopCloser(bytes.NewReader(reqBodyBytes))
	} else if r.Method != http.MethodGet && r.Method != http.MethodHead {
		outBody = http.NoBody
	}
	outReq := &http.Request{
		Method:        r.Method,
		URL:           reqURL,
		Host:          reqURL.Host,
		Header:        r.Header.Clone(),
		Body:          outBody,
		ContentLength: int64(len(reqBodyBytes)),
	}
	if len(reqBodyBytes) > 0 {
		bodyCopy := reqBodyBytes
		outReq.GetBody = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(bodyCopy)), nil
		}
	}
	stripHopByHopHeaders(outReq.Header)
	// Body is already buffered before upstream RoundTrip; let Transport derive Content-Length cleanly.
	outReq.Header.Del("Expect")
	outReq.Header.Del("Content-Length")

	// Apply Mirror rules before Rewrite rules
	if nextReq, mirrorName, mirrored := s.applyMirrorRule(outReq); mirrored {
		outReq = nextReq
		rec.MatchedRules = append(rec.MatchedRules, model.MatchedRuleRef{
			RuleName: mirrorName,
			Stage:    "request",
			Summary:  "Mirror -> " + outReq.URL.Host,
		})
	}

	// Apply Rewrite rules (Pre-request & optional ReplaceResponse short-circuit)
	var mockResp *http.Response
	if s.rewriteEng != nil {
		rewrittenReq, rewrittenBody, mr, reqMatches, err := s.rewriteEng.ApplyRequest(outReq, reqBodyBytes)
		if err == nil {
			outReq = rewrittenReq
			reqBodyBytes = rewrittenBody
			mockResp = mr
			if len(reqMatches) > 0 {
				rec.MatchedRules = append(rec.MatchedRules, reqMatches...)
				rec.Method = outReq.Method
				rec.URL = outReq.URL.String()
				rec.Host, rec.Port = splitHostPortDefault(outReq.URL.Host, outReq.URL.Scheme)
				rec.Path = nonEmptyPath(outReq.URL.Path)
				rec.RawQuery = outReq.URL.RawQuery
				rec.ReqHeaders = headersToEntries(outReq.Header)
				rt, rh, rb := decodeBodyWithTurbo(reqBodyBytes, outReq.Header.Get("Content-Encoding"), outReq.Header.Get("Content-Type"), icCfg.TurboMode)
				rec.ReqBody = BoundedReqBody(reqBodyBytes)
				rec.ReqBodyText = rt
				rec.ReqBodyHex = rh
				rec.ReqBodySize = int64(len(reqBodyBytes))
				rec.ReqIsBinary = rb
			}
		}
	}

	// Request-stage Breakpoint pause
	if mockResp == nil && s.intercept != nil {
		if bpRule, matched := s.intercept.matchBreakpoint("request", outReq.Method, outReq.URL.String()); matched {
			origReqBodyStr := string(reqBodyBytes)
			rec.State = model.StatePaused
			s.captureMgr.Upsert(rec)
			res, _ := s.intercept.waitForBreakpoint(model.BreakpointHit{
				RecordID: rec.ID,
				RuleName: bpRule.Name,
				Stage:    "request",
				Method:   outReq.Method,
				URL:      outReq.URL.String(),
				Headers:  headersToEntries(outReq.Header),
				Body:     origReqBodyStr,
			}, 5*time.Minute)
			if res.Action == "abort" {
				rec.State = model.StateAborted
				rec.ErrorMessage = "Aborted by breakpoint"
				rec.Timing.TotalMs = msSince(startTime)
				rec.UpdatedAt = time.Now()
				s.captureMgr.Upsert(rec)
				http.Error(w, "Aborted by Breakpoint", http.StatusBadGateway)
				return
			}
			if res.Method != "" {
				outReq.Method = strings.ToUpper(strings.TrimSpace(res.Method))
			}
			if res.URL != "" {
				if parsed, pErr := url.Parse(res.URL); pErr == nil {
					outReq.URL = parsed
					outReq.Host = parsed.Host
				}
			}
			if res.Headers != nil {
				nh := make(http.Header)
				for _, h := range res.Headers {
					if !h.Disabled && strings.TrimSpace(h.Key) != "" {
						nh.Add(h.Key, h.Value)
					}
				}
				stripHopByHopHeaders(nh)
				nh.Del("Expect")
				nh.Del("Content-Length")
				outReq.Header = nh
			}
			if res.Action != "timeout" && res.Body != origReqBodyStr {
				reqBodyBytes = []byte(res.Body)
				bodyCopy := append([]byte(nil), reqBodyBytes...)
				outReq.Body = io.NopCloser(bytes.NewReader(bodyCopy))
				outReq.GetBody = func() (io.ReadCloser, error) {
					return io.NopCloser(bytes.NewReader(bodyCopy)), nil
				}
				outReq.ContentLength = int64(len(bodyCopy))
			}
			rec.State = model.StateSending
			rec.Method = outReq.Method
			rec.URL = outReq.URL.String()
			rec.ReqHeaders = headersToEntries(outReq.Header)
			rec.ReqBody = BoundedReqBody(reqBodyBytes)
			rec.ReqBodyText = string(reqBodyBytes)
			if len(rec.ReqBodyText) > maxInspectTextBytes {
				rec.ReqBodyText = rec.ReqBodyText[:maxInspectTextBytes]
			}
			rec.ReqBodySize = int64(len(reqBodyBytes))
			s.captureMgr.Upsert(rec)
		}
	}

	scriptRes := s.applyRequestScriptsDetailed(outReq, reqBodyBytes)
	if len(scriptRes.Logs) > 0 {
		rec.ScriptLogs = append(rec.ScriptLogs, scriptRes.Logs...)
		s.emitScriptLogs(scriptRes.Logs)
	}
	if scriptRes.Decoded != nil {
		rec.ReqDecoded = scriptRes.Decoded
	}
	if len(scriptRes.MatchedRules) > 0 {
		rec.MatchedRules = append(rec.MatchedRules, scriptRes.MatchedRules...)
	}
	if scriptRes.ShortCircuit != nil && mockResp == nil {
		sc := scriptRes.ShortCircuit
		hdr := http.Header{}
		if sc.Headers != nil {
			hdr = sc.Headers.Clone()
		}
		mockResp = &http.Response{
			StatusCode:    sc.StatusCode,
			Status:        fmt.Sprintf("%d %s", sc.StatusCode, http.StatusText(sc.StatusCode)),
			Proto:         "HTTP/1.1",
			ProtoMajor:    1,
			ProtoMinor:    1,
			Header:        hdr,
			Body:          io.NopCloser(bytes.NewReader(sc.Body)),
			ContentLength: int64(len(sc.Body)),
			Request:       outReq,
		}
	} else if scriptRes.WireModified {
		reqBodyBytes = scriptRes.Body
		rec.Method = outReq.Method
		rec.URL = outReq.URL.String()
		rec.Host, rec.Port = splitHostPortDefault(outReq.URL.Host, outReq.URL.Scheme)
		rec.Path = nonEmptyPath(outReq.URL.Path)
		rec.RawQuery = outReq.URL.RawQuery
		rec.ReqHeaders = headersToEntries(outReq.Header)
		rec.ReqContentType = outReq.Header.Get("Content-Type")
		rt, rh, rb := decodeBodyWithTurbo(reqBodyBytes, outReq.Header.Get("Content-Encoding"), rec.ReqContentType, icCfg.TurboMode)
		rec.ReqBody = BoundedReqBody(reqBodyBytes)
		rec.ReqBodyText = rt
		rec.ReqBodyHex = rh
		rec.ReqBodySize = int64(len(reqBodyBytes))
		rec.ReqIsBinary = rb
		if !icCfg.TurboMode || len(reqBodyBytes) <= 16*1024 {
			rec.ReqRaw = buildRawReq(outReq.Method, outReq.URL, protoStr, outReq.Header, rt, rb, int64(len(reqBodyBytes)))
		}
	}
	if len(scriptRes.MatchedRules) > 0 || scriptRes.Decoded != nil || len(scriptRes.Logs) > 0 || scriptRes.WireModified {
		s.captureMgr.Upsert(rec)
	}

	s.applyLatencyIfThrottled()
	if icCfg.Throttling.Enabled && icCfg.Throttling.UploadKBps > 0 && outReq.Body != nil {
		outReq.Body = s.throttledBodyReader(outReq.Body, icCfg.Throttling.UploadKBps)
	}

	// Timing trace hooks
	var traceMu sync.Mutex
	var dnsStart, connStart, tlsStart, gotConnTime, wroteReq, firstByte time.Time
	var remoteIP string
	upTrace := &upstreamCaptureTrace{}
	trace := &httptrace.ClientTrace{
		DNSStart: func(_ httptrace.DNSStartInfo) {
			traceMu.Lock()
			dnsStart = time.Now()
			traceMu.Unlock()
		},
		DNSDone: func(_ httptrace.DNSDoneInfo) {
			traceMu.Lock()
			if !dnsStart.IsZero() {
				rec.Timing.DNSMs = msSince(dnsStart)
			}
			traceMu.Unlock()
		},
		ConnectStart: func(_, _ string) {
			traceMu.Lock()
			connStart = time.Now()
			traceMu.Unlock()
		},
		ConnectDone: func(_, addr string, err error) {
			traceMu.Lock()
			if err == nil {
				remoteIP = addr
			}
			if !connStart.IsZero() {
				rec.Timing.ConnectMs = msSince(connStart)
			}
			traceMu.Unlock()
		},
		GotConn: func(info httptrace.GotConnInfo) {
			traceMu.Lock()
			gotConnTime = time.Now()
			rec.Timing.ReqStartUs = gotConnTime.UnixMicro()
			if info.Conn != nil {
				var laddr, raddr string
				if info.Conn.LocalAddr() != nil {
					laddr = info.Conn.LocalAddr().String()
				}
				if info.Conn.RemoteAddr() != nil {
					raddr = info.Conn.RemoteAddr().String()
					if remoteIP == "" {
						remoteIP = raddr
					}
				}
				upTrace.setAddrs(laddr, raddr)
				switch c := info.Conn.(type) {
				case *utls.UConn:
					st := c.ConnectionState()
					upTrace.setTLSState(st.Version, st.CipherSuite, st.NegotiatedProtocol, st.ServerName, st.PeerCertificates)
				case *tls.Conn:
					st := c.ConnectionState()
					upTrace.setTLSState(st.Version, st.CipherSuite, st.NegotiatedProtocol, st.ServerName, st.PeerCertificates)
				}
			}
			traceMu.Unlock()
		},
		TLSHandshakeStart: func() {
			traceMu.Lock()
			tlsStart = time.Now()
			traceMu.Unlock()
		},
		TLSHandshakeDone: func(cs tls.ConnectionState, _ error) {
			traceMu.Lock()
			if !tlsStart.IsZero() {
				rec.Timing.TLSMs = msSince(tlsStart)
			}
			upTrace.setTLSState(cs.Version, cs.CipherSuite, cs.NegotiatedProtocol, cs.ServerName, cs.PeerCertificates)
			traceMu.Unlock()
		},
		WroteRequest: func(_ httptrace.WroteRequestInfo) {
			traceMu.Lock()
			wroteReq = time.Now()
			rec.Timing.ReqEndUs = wroteReq.UnixMicro()
			sendBase := gotConnTime
			if sendBase.IsZero() {
				sendBase = startTime
			}
			rec.Timing.SendMs = float64(wroteReq.Sub(sendBase).Microseconds()) / 1000.0
			traceMu.Unlock()
		},
		GotFirstResponseByte: func() {
			traceMu.Lock()
			firstByte = time.Now()
			rec.Timing.RespStartUs = firstByte.UnixMicro()
			if !wroteReq.IsZero() {
				rec.Timing.WaitMs = float64(firstByte.Sub(wroteReq).Microseconds()) / 1000.0
			}
			traceMu.Unlock()
		},
	}

	var resp *http.Response
	var err error
	if mockResp != nil {
		resp = mockResp
		rec.Timing.ReqEndUs = time.Now().UnixMicro()
	} else {
		reqCtx := withUpstreamTrace(httptrace.WithClientTrace(r.Context(), trace), upTrace)
		outReq = outReq.WithContext(reqCtx)
		s.mu.RLock()
		rt := s.roundTripper
		tr := s.transport
		s.mu.RUnlock()
		if rt != nil {
			resp, err = rt.RoundTrip(outReq)
		} else {
			resp, err = tr.RoundTrip(outReq)
		}
		traceMu.Lock()
		curRemoteIP := remoteIP
		traceMu.Unlock()
		if curRemoteIP != "" && outReq.URL != nil && outReq.URL.Host != "" {
			hostKey := strings.ToLower(outReq.URL.Host)
			s.hostIPsMu.Lock()
			if len(s.hostIPs) >= 4096 {
				clear(s.hostIPs)
			}
			s.hostIPs[hostKey] = curRemoteIP
			s.hostIPsMu.Unlock()
		} else if curRemoteIP == "" && outReq.URL != nil && outReq.URL.Host != "" {
			hostKey := strings.ToLower(outReq.URL.Host)
			s.hostIPsMu.RLock()
			v, ok := s.hostIPs[hostKey]
			s.hostIPsMu.RUnlock()
			if ok {
				traceMu.Lock()
				remoteIP = v
				traceMu.Unlock()
			}
		}
	}

	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		rec.Timing.TotalMs = msSince(startTime)
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		http.Error(w, "Askable Proxy Error: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	traceMu.Lock()
	recvStart := firstByte
	resolvedRemoteIP := remoteIP
	traceMu.Unlock()
	if recvStart.IsZero() {
		recvStart = time.Now()
	}
	if rec.Timing.RespStartUs == 0 {
		rec.Timing.RespStartUs = recvStart.UnixMicro()
	}
	if rec.Timing.ReqEndUs == 0 {
		rec.Timing.ReqEndUs = rec.Timing.RespStartUs
	}
	if mockResp == nil {
		backendLocal, backendRemote, peerCert := upTrace.snapshot()
		if backendRemote == "" {
			backendRemote = resolvedRemoteIP
		}
		if resolvedRemoteIP == "" && backendRemote != "" {
			resolvedRemoteIP = backendRemote
		}
		if rec.Connection != nil {
			rec.Connection.BackendClientAddr = backendLocal
			rec.Connection.BackendServerAddr = backendRemote
		}
		if peerCert == nil && resp.TLS != nil && len(resp.TLS.PeerCertificates) > 0 {
			peerCert = resp.TLS.PeerCertificates[0]
		}
		if peerCert != nil && rec.TLS != nil {
			rec.TLS.Certificate = buildServerCertInfo(peerCert)
		}
	}
	respBodyReader := resp.Body
	if icCfg.Throttling.Enabled && icCfg.Throttling.DownloadKBps > 0 {
		respBodyReader = s.throttledBodyReader(resp.Body, icCfg.Throttling.DownloadKBps)
	}

	respCT := resp.Header.Get("Content-Type")
	respProto := normalizeProtocol(resp.Proto, protoStr)

	// Streaming path for SSE, gRPC, or large/binary downloads without response interception
	if s.shouldStreamResponse(outReq, resp, respCT, icCfg) {
		s.handleStreamingResponse(w, resp, respBodyReader, rec, resolvedRemoteIP, respProto, respCT, startTime, recvStart)
		return
	}

	respBodyBytes, err := readBoundedBody(respBodyReader, maxProxyBodyBytes)
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		rec.Timing.TotalMs = msSince(startTime)
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		http.Error(w, "Askable Read Error: "+err.Error(), http.StatusBadGateway)
		return
	}
	respEnd := time.Now()
	rec.Timing.RespEndUs = respEnd.UnixMicro()
	rec.Timing.ReceiveMs = float64(respEnd.Sub(recvStart).Microseconds()) / 1000.0

	// Apply Response Rewrite rules (ModifyResponse)
	if s.rewriteEng != nil {
		if ce := resp.Header.Get("Content-Encoding"); ce != "" && hasModifyBodyRule(s.rewriteEng, outReq) {
			// Decompress with full cap before text body rewrite; only strip Content-Encoding if decompression succeeded.
			if decompressed, ok := decompressBodyFull(respBodyBytes, ce); ok {
				respBodyBytes = decompressed
				resp.Header.Del("Content-Encoding")
			}
		}
		rewrittenResp, rewrittenRespBody, respMatches, rErr := s.rewriteEng.ApplyResponse(outReq, resp, respBodyBytes)
		if rErr == nil {
			resp = rewrittenResp
			respBodyBytes = rewrittenRespBody
			if len(respMatches) > 0 {
				rec.MatchedRules = append(rec.MatchedRules, respMatches...)
			}
		}
	}

	respScriptInput := respBodyBytes
	if ce := resp.Header.Get("Content-Encoding"); ce != "" {
		if decompressed, ok := decompressBodyFull(respBodyBytes, ce); ok {
			respScriptInput = decompressed
		}
	}
	respScriptRes := s.applyResponseScriptsDetailed(outReq, resp, respScriptInput)
	if len(respScriptRes.Logs) > 0 {
		rec.ScriptLogs = append(rec.ScriptLogs, respScriptRes.Logs...)
		s.emitScriptLogs(respScriptRes.Logs)
	}
	if respScriptRes.Decoded != nil {
		rec.RespDecoded = respScriptRes.Decoded
	}
	if len(respScriptRes.MatchedRules) > 0 {
		rec.MatchedRules = append(rec.MatchedRules, respScriptRes.MatchedRules...)
	}
	if respScriptRes.WireModified {
		respBodyBytes = respScriptRes.Body
		resp.Header.Del("Content-Encoding")
	}

	// Response-stage Breakpoint pause
	if mockResp == nil && s.intercept != nil {
		if bpRule, matched := s.intercept.matchBreakpoint("response", outReq.Method, outReq.URL.String()); matched {
			rec.State = model.StatePaused
			rec.StatusCode = resp.StatusCode
			rec.RespHeaders = headersToEntries(resp.Header)
			rec.RespBodyText = string(respBodyBytes)
			if len(rec.RespBodyText) > maxInspectTextBytes {
				rec.RespBodyText = rec.RespBodyText[:maxInspectTextBytes]
			}
			s.captureMgr.Upsert(rec)
			origBodyStr := string(respBodyBytes)
			res, _ := s.intercept.waitForBreakpoint(model.BreakpointHit{
				RecordID:   rec.ID,
				RuleName:   bpRule.Name,
				Stage:      "response",
				Method:     outReq.Method,
				URL:        outReq.URL.String(),
				StatusCode: resp.StatusCode,
				Headers:    headersToEntries(resp.Header),
				Body:       origBodyStr,
			}, 5*time.Minute)
			if res.Action == "abort" {
				rec.State = model.StateAborted
				rec.ErrorMessage = "Response aborted by breakpoint"
				rec.Timing.TotalMs = msSince(startTime)
				rec.UpdatedAt = time.Now()
				s.captureMgr.Upsert(rec)
				http.Error(w, "Aborted by Breakpoint", http.StatusBadGateway)
				return
			}
			if res.StatusCode > 0 {
				resp.StatusCode = res.StatusCode
				resp.Status = fmt.Sprintf("%d %s", res.StatusCode, http.StatusText(res.StatusCode))
			}
			if res.Headers != nil {
				nh := make(http.Header)
				for _, h := range res.Headers {
					if !h.Disabled && strings.TrimSpace(h.Key) != "" {
						nh.Add(h.Key, h.Value)
					}
				}
				resp.Header = nh
			}
			if res.Body != origBodyStr {
				respBodyBytes = []byte(res.Body)
				resp.Header.Del("Content-Encoding")
			}
		}
	}

	respCT = resp.Header.Get("Content-Type")
	respCE := resp.Header.Get("Content-Encoding")
	respText, respHex, respBin := decodeBodyWithTurbo(respBodyBytes, respCE, respCT, icCfg.TurboMode)

	rec.RemoteAddr = resolvedRemoteIP
	rec.Protocol = respProto
	rec.StatusCode = resp.StatusCode
	rec.StatusText = resp.Status
	rec.State = model.StateCompleted
	if respCT != "" {
		rec.ContentType = respCT
	}
	rec.MediaCategory = model.ClassifyRecordMediaCategory(respCT, rec.Protocol, rec.Path, respText, respBin)
	rec.RespHeaders = headersToEntries(resp.Header)
	rec.RespBody = nil
	rec.RespBodyText = respText
	rec.RespBodyHex = respHex
	rec.RespBodySize = int64(len(respBodyBytes))
	rec.RespIsBinary = respBin
	rec.Timing.TotalMs = msSince(startTime)
	rec.UpdatedAt = time.Now()
	s.captureMgr.Upsert(rec)

	// Inbound gateway (L7 屏蔽入 / 挂起入) after upstream response is ready.
	if outReq.URL != nil {
		switch decision, ruleName := s.evaluateGatewayAt(outReq.URL.String(), "in"); decision {
		case "block":
			rec.State = model.StateFailed
			rec.StatusCode = http.StatusForbidden
			rec.StatusText = "403 Blocked by Gateway"
			rec.ErrorMessage = "Blocked by Gateway rule: " + ruleName
			rec.MatchedRules = append(rec.MatchedRules, model.MatchedRuleRef{
				RuleName: ruleName,
				Stage:    "response",
				Summary:  "Gateway Blocked (in)",
			})
			rec.UpdatedAt = time.Now()
			s.captureMgr.Upsert(rec)
			http.Error(w, "Blocked by Gateway: "+ruleName, http.StatusForbidden)
			return
		case "suspend":
			rec.State = model.StateConnecting
			rec.ErrorMessage = "Suspended by Gateway rule: " + ruleName
			rec.MatchedRules = append(rec.MatchedRules, model.MatchedRuleRef{
				RuleName: ruleName,
				Stage:    "response",
				Summary:  "Gateway Suspended (in)",
			})
			rec.UpdatedAt = time.Now()
			s.captureMgr.Upsert(rec)
			s.suspendGatewayConn(w, r, rec)
			return
		}
	}

	// Forward response headers & body to client
	stripHopByHopHeaders(resp.Header)
	for k, vals := range resp.Header {
		for _, v := range vals {
			w.Header().Add(k, v)
		}
	}
	bodylessResp := r.Method == http.MethodHead ||
		resp.StatusCode == http.StatusNoContent ||
		resp.StatusCode == http.StatusNotModified ||
		(resp.StatusCode >= 100 && resp.StatusCode < 200)
	if !bodylessResp {
		w.Header().Set("Content-Length", fmt.Sprintf("%d", len(respBodyBytes)))
	}
	w.WriteHeader(resp.StatusCode)
	if !bodylessResp && len(respBodyBytes) > 0 {
		_, _ = w.Write(respBodyBytes)
	}
}

func hasModifyBodyRule(eng *rules.RewriteEngine, req *http.Request) bool {
	cfg := eng.GetConfig()
	if !cfg.GlobalEnabled || req == nil || req.URL == nil {
		return false
	}
	u := req.URL.String()
	for _, r := range cfg.Rules {
		if !r.IsEnabled || r.Action.Type != model.RewriteModifyResponse {
			continue
		}
		if r.Method != "" && !strings.EqualFold(r.Method, req.Method) {
			continue
		}
		if !rules.MatchURL(r.URL, u, r.Wildcard) {
			continue
		}
		for _, m := range r.Action.Modifies {
			if m.IsEnabled && m.Type == model.ModifyBody {
				return true
			}
		}
	}
	return false
}

func applyAppInfo(rec *model.TrafficRecord, info procinfo.Info) {
	if rec == nil {
		return
	}
	rec.AppName = info.AppName
	rec.AppID = info.AppID
	rec.AppPath = info.AppPath
	rec.AppIcon = info.AppIcon
	rec.PID = info.PID
}

func (s *Server) resolveProc(remoteAddr string) procinfo.Info {
	if s.procResolver == nil {
		return procinfo.Info{AppName: "Local Process", AppID: "local"}
	}
	return s.procResolver.Resolve(remoteAddr)
}

func (s *Server) recordTLSHandshakeFailure(targetHost, hostname, clientAddr string, handshakeErr error, meta *connMeta, clientALPN, clientCiphers []string) {
	if s.captureMgr == nil || handshakeErr == nil {
		return
	}
	displayHost := hostname
	if displayHost == "" {
		displayHost = strings.TrimSuffix(targetHost, ":443")
	}
	port := "443"
	if _, p, err := net.SplitHostPort(targetHost); err == nil && p != "" {
		port = p
	}
	now := time.Now()
	id, seq, gen := s.captureMgr.NextIDWithGen()
	connID := seq
	connAtUs := now.UnixMicro()
	frontendSrv := ""
	if meta != nil {
		if meta.id > 0 {
			connID = meta.id
		}
		if meta.connectedAtUs > 0 {
			connAtUs = meta.connectedAtUs
		}
		frontendSrv = meta.localAddr
	}
	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		ClearGen:      gen,
		Method:        http.MethodConnect,
		Scheme:        "https",
		Host:          displayHost,
		Port:          port,
		Path:          "/",
		URL:           "https://" + displayHost,
		Protocol:      "TLS",
		ClientAddr:    clientAddr,
		ConnectionID:  connIDFromAddr(clientAddr),
		State:         model.StateFailed,
		ErrorMessage:  "TLS handshake failed: " + handshakeErr.Error(),
		MediaCategory: model.MediaUnknown,
		Connection: &model.ConnectionInfo{
			ID:                 connID,
			ConnectedAtUs:      connAtUs,
			FrontendClientAddr: clientAddr,
			FrontendServerAddr: frontendSrv,
		},
		TLS: &model.TLSInfo{
			ClientALPN:         clientALPN,
			ClientCipherSuites: clientCiphers,
			ServerName:         displayHost,
			Intercepted:        true,
		},
		Timing: model.TimingInfo{
			StartMs:    now.UnixMilli(),
			ReqStartUs: now.UnixMicro(),
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	applyAppInfo(rec, s.resolveProc(clientAddr))
	s.captureMgr.Upsert(rec)
}

func cloneURL(u *url.URL) *url.URL {
	if u == nil {
		return &url.URL{}
	}
	cp := *u
	return &cp
}

func splitHostPortDefault(hostport, scheme string) (string, string) {
	if h, p, err := net.SplitHostPort(hostport); err == nil {
		return h, p
	}
	if strings.EqualFold(scheme, "https") || strings.EqualFold(scheme, "wss") {
		return hostport, "443"
	}
	return hostport, "80"
}

func nonEmptyPath(p string) string {
	if p == "" {
		return "/"
	}
	return p
}

func normalizeProtocol(respProto, reqProto string) string {
	if p := model.NormalizeProtocol(respProto); p != "" {
		return p
	}
	if p := model.NormalizeProtocol(reqProto); p != "" {
		return p
	}
	return "HTTP/1.1"
}

func headersToEntries(h http.Header) []model.HeaderEntry {
	entries := make([]model.HeaderEntry, 0, len(h))
	for k, vals := range h {
		for _, v := range vals {
			entries = append(entries, model.HeaderEntry{Key: k, Value: v})
		}
	}
	return entries
}

func buildRawReq(method string, u *url.URL, proto string, h http.Header, bodyText string, isBin bool, size int64) string {
	path := u.RequestURI()
	if path == "" {
		path = "/"
	}
	if proto == "" {
		proto = "HTTP/1.1"
	}
	pairs := make([][2]string, 0, len(h)+1)
	if h.Get("Host") == "" && u.Host != "" {
		pairs = append(pairs, [2]string{"Host", u.Host})
	}
	for k, vals := range h {
		for _, v := range vals {
			pairs = append(pairs, [2]string{k, v})
		}
	}
	return FormatRawHTTP(fmt.Sprintf("%s %s %s", method, path, proto), pairs, bodyText, isBin, size)
}

func buildRawResp(proto string, code int, status string, h http.Header, bodyText string, isBin bool, size int64) string {
	if status == "" {
		status = fmt.Sprintf("%d %s", code, http.StatusText(code))
	} else if !strings.HasPrefix(status, fmt.Sprintf("%d", code)) {
		status = fmt.Sprintf("%d %s", code, status)
	}
	pairs := make([][2]string, 0, len(h))
	for k, vals := range h {
		for _, v := range vals {
			pairs = append(pairs, [2]string{k, v})
		}
	}
	return FormatRawHTTP(fmt.Sprintf("%s %s", proto, status), pairs, bodyText, isBin, size)
}

func stripHopByHopHeaders(h http.Header) {
	for _, connVal := range h.Values("Connection") {
		for _, field := range strings.Split(connVal, ",") {
			if name := strings.TrimSpace(field); name != "" {
				h.Del(name)
			}
		}
	}
	for _, k := range []string{
		"Proxy-Connection", "Proxy-Authenticate", "Proxy-Authorization",
		"Connection", "Keep-Alive", "TE", "Trailers", "Transfer-Encoding", "Upgrade",
	} {
		h.Del(k)
	}
}

func tlsVersionName(v uint16) string {
	switch v {
	case tls.VersionTLS13:
		return "TLS 1.3"
	case tls.VersionTLS12:
		return "TLS 1.2"
	case tls.VersionTLS11:
		return "TLS 1.1"
	case tls.VersionTLS10:
		return "TLS 1.0"
	default:
		return "TLS"
	}
}

func msSince(t time.Time) float64 {
	if t.IsZero() {
		return 0
	}
	return float64(time.Since(t).Microseconds()) / 1000.0
}

type singleConnListener struct {
	once sync.Once
	conn net.Conn
	addr net.Addr
	done <-chan struct{}
}

func (l *singleConnListener) Accept() (net.Conn, error) {
	var c net.Conn
	l.once.Do(func() {
		c = l.conn
	})
	if c != nil {
		return c, nil
	}
	<-l.done
	return nil, net.ErrClosed
}

func (l *singleConnListener) Close() error {
	return nil
}

func (l *singleConnListener) Addr() net.Addr {
	return l.addr
}
