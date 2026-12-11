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
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
	"github.com/askable/askable/platform/procinfo"
)

// Server implements a multi-protocol HTTP/HTTPS MITM proxy integrated with Capture and Rewrite engines.
type Server struct {
	mu           sync.RWMutex
	running      bool
	listener     net.Listener
	httpServer   *http.Server
	addr         string
	port         int
	certMgr      *cert.Manager
	procResolver procinfo.Resolver
	captureMgr   *capture.Manager
	rewriteEng   *rules.RewriteEngine
	bypassHosts  map[string]bool
	hostIPs      sync.Map // host -> latest resolved remote ip:port
	secondaryURL *url.URL
	transport    *http.Transport
	intercept    *InterceptionController
	onState      func(running bool, addr string)
	// localAPI handles Askable-compatible app APIs on the proxy port (MCP / CLI).
	// Return true when the request was handled.
	localAPI func(w http.ResponseWriter, r *http.Request) bool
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
		intercept:    NewInterceptionController(),
	}
	s.transport = s.buildTransport(nil)
	return s
}

// Interception returns the proxy's interception controller (Gateway, Mirror, Breakpoint, Throttling).
func (s *Server) Interception() *InterceptionController {
	return s.intercept
}

func (s *Server) buildTransport(proxyURL *url.URL) *http.Transport {
	tr := &http.Transport{
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          256,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
		TLSClientConfig: &tls.Config{
			InsecureSkipVerify: false,
		},
	}
	if proxyURL != nil {
		tr.Proxy = http.ProxyURL(proxyURL)
	} else {
		tr.Proxy = nil
	}
	return tr
}

// SetOnStateChange registers a callback invoked when the proxy starts or stops.
func (s *Server) SetOnStateChange(fn func(running bool, addr string)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onState = fn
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

// SetSecondaryProxy configures an optional upstream HTTP/SOCKS5 proxy URL.
func (s *Server) SetSecondaryProxy(rawURL string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		s.secondaryURL = nil
		s.transport = s.buildTransport(nil)
		return nil
	}
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return err
	}
	s.secondaryURL = parsed
	s.transport = s.buildTransport(parsed)
	return nil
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
	}
	s.listener = ln
	s.httpServer = srv
	s.addr = ln.Addr().String()
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
		s.port = tcpAddr.Port
	}
	s.running = true
	cb := s.onState
	addr := s.addr
	s.mu.Unlock()

	if cb != nil {
		cb(true, addr)
	}

	dl := newDispatchListener(ln, s.handleSOCKS5)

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
	s.running = false
	s.httpServer = nil
	s.listener = nil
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
	if (!r.URL.IsAbs() && r.TLS == nil) || s.isSelfTarget(r.Host) || (r.URL.Host != "" && s.isSelfTarget(r.URL.Host)) {
		s.handleDirectLocalRequest(w, r)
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
		return false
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
	s.mu.RUnlock()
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
	}

	if blocked, ruleName := s.isGatewayBlocked("https://" + targetHost); blocked {
		s.recordGatewayBlock(http.MethodConnect, "https", hostname, port, "/", "https://"+targetHost, "HTTP/1.1", r.RemoteAddr, ruleName)
		http.Error(w, "Blocked by Gateway: "+ruleName, http.StatusForbidden)
		return
	}

	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "hijacking not supported", http.StatusInternalServerError)
		return
	}
	clientConn, _, err := hj.Hijack()
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}

	if _, err := io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		_ = clientConn.Close()
		return
	}

	if s.shouldBypassTLS(hostname) {
		s.tunnelRaw(clientConn, targetHost, r.RemoteAddr)
		return
	}

	s.serveMITMTLS(clientConn, targetHost, hostname, r.RemoteAddr)
}

func (s *Server) tunnelRaw(clientConn net.Conn, targetHost, clientAddr string) {
	defer clientConn.Close()
	id, seq := s.captureMgr.NextID()
	appInfo := s.resolveProc(clientAddr)
	displayHost := strings.TrimSuffix(targetHost, ":443")
	now := time.Now()
	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		Method:        http.MethodConnect,
		Scheme:        "https",
		Host:          displayHost,
		Port:          "443",
		Path:          "/",
		URL:           "https://" + displayHost,
		Protocol:      "TCP",
		ClientAddr:    clientAddr,
		ConnectionID:  connIDFromAddr(clientAddr),
		State:         model.StateConnecting,
		MediaCategory: model.MediaUnknown,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	applyAppInfo(rec, appInfo)
	s.captureMgr.Upsert(rec)

	upstream, err := net.DialTimeout("tcp", targetHost, 10*time.Second)
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		return
	}
	defer upstream.Close()
	rec.RemoteAddr = upstream.RemoteAddr().String()
	rec.StatusCode = 200
	rec.State = model.StateCompleted
	rec.Timing.TotalMs = float64(time.Since(now).Microseconds()) / 1000.0
	rec.UpdatedAt = time.Now()
	s.captureMgr.Upsert(rec)

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = io.Copy(upstream, clientConn)
		if tc, ok := upstream.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(clientConn, upstream)
		if tc, ok := clientConn.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()
	wg.Wait()
}

func (s *Server) serveMITMTLS(clientConn net.Conn, targetHost, hostname, clientAddr string) {
	tlsCfg := &tls.Config{
		NextProtos: []string{"h2", "http/1.1"},
		GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
			name := hostname
			if hello != nil && hello.ServerName != "" {
				name = hello.ServerName
			}
			return s.certMgr.GetCertificateForHost(name)
		},
	}

	tlsConn := tls.Server(clientConn, tlsCfg)
	if err := tlsConn.Handshake(); err != nil {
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

	mitmSrv := &http.Server{
		ReadHeaderTimeout: 30 * time.Second,
		ConnState: func(_ net.Conn, state http.ConnState) {
			if state == http.StateClosed || state == http.StateHijacked {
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

func (s *Server) handleRequest(w http.ResponseWriter, r *http.Request, defaultScheme string) {
	reqURL := cloneURL(r.URL)
	if reqURL.Scheme == "" {
		reqURL.Scheme = defaultScheme
	}
	if reqURL.Host == "" {
		reqURL.Host = r.Host
	}
	host, port := splitHostPortDefault(reqURL.Host, reqURL.Scheme)

	if blocked, ruleName := s.isGatewayBlocked(reqURL.String()); blocked {
		s.recordGatewayBlock(r.Method, reqURL.Scheme, host, port, nonEmptyPath(reqURL.Path), reqURL.String(), r.Proto, r.RemoteAddr, ruleName)
		http.Error(w, "Blocked by Gateway: "+ruleName, http.StatusForbidden)
		return
	}

	if isWebSocketUpgrade(r) {
		s.handleWebSocket(w, r, defaultScheme)
		return
	}

	startTime := time.Now()
	id, seq := s.captureMgr.NextID()
	appInfo := s.resolveProc(r.RemoteAddr)

	var reqBodyBytes []byte
	if r.Body != nil {
		reqBodyBytes, _ = io.ReadAll(r.Body)
		_ = r.Body.Close()
	}

	icCfg := model.DefaultInterceptionConfig()
	if s.intercept != nil {
		icCfg = s.intercept.GetConfig()
	}

	reqCT := r.Header.Get("Content-Type")
	reqCE := r.Header.Get("Content-Encoding")
	reqText, reqHex, reqBin := decodeBodyWithTurbo(reqBodyBytes, reqCE, reqCT, icCfg.TurboMode)

	rawProto := r.Proto
	if r.TLS != nil && r.TLS.NegotiatedProtocol != "" {
		rawProto = r.TLS.NegotiatedProtocol
	}
	protoStr := normalizeProtocol(rawProto, "")

	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		Method:        r.Method,
		Scheme:        reqURL.Scheme,
		Host:          host,
		Port:          port,
		Path:          nonEmptyPath(reqURL.Path),
		RawQuery:      reqURL.RawQuery,
		URL:           reqURL.String(),
		Protocol:      protoStr,
		ClientAddr:    r.RemoteAddr,
		ConnectionID:  connIDFromAddr(r.RemoteAddr),
		Proxy:         s.upstreamProxyHost(),
		State:         model.StateSending,
		ContentType:   reqCT,
		MediaCategory: model.ClassifyMediaCategory(reqCT, protoStr, reqURL.Path),
		ReqHeaders:    headersToEntries(r.Header),
		ReqBody:       reqBodyBytes,
		ReqBodyText:   reqText,
		ReqBodyHex:    reqHex,
		ReqBodySize:   int64(len(reqBodyBytes)),
		ReqIsBinary:   reqBin,
		KeepAlive:     !r.Close,
		Timing: model.TimingInfo{
			StartMs: startTime.UnixMilli(),
		},
		CreatedAt: startTime,
		UpdatedAt: startTime,
	}
	applyAppInfo(rec, appInfo)
	if r.TLS != nil {
		rec.TLS = &model.TLSInfo{
			Version:     tlsVersionName(r.TLS.Version),
			CipherSuite: tls.CipherSuiteName(r.TLS.CipherSuite),
			ALPN:        r.TLS.NegotiatedProtocol,
			ServerName:  r.TLS.ServerName,
			Intercepted: true,
		}
	}
	if !icCfg.TurboMode || len(reqBodyBytes) <= 16*1024 {
		rec.ReqRaw = buildRawReq(r.Method, reqURL, protoStr, r.Header, reqText, reqBin, int64(len(reqBodyBytes)))
	}
	s.captureMgr.Upsert(rec)

	// Build outgoing upstream request
	outReq := &http.Request{
		Method:        r.Method,
		URL:           reqURL,
		Host:          reqURL.Host,
		Header:        r.Header.Clone(),
		Body:          io.NopCloser(bytes.NewReader(reqBodyBytes)),
		ContentLength: int64(len(reqBodyBytes)),
	}
	stripHopByHopHeaders(outReq.Header)

	// Apply Mirror rules before Rewrite rules
	if mirrorName, mirrored := s.applyMirrorRule(outReq); mirrored {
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
				rec.ReqBody = reqBodyBytes
				rec.ReqBodyText = rt
				rec.ReqBodyHex = rh
				rec.ReqBodySize = int64(len(reqBodyBytes))
				rec.ReqIsBinary = rb
				rec.ReqRaw = buildRawReq(outReq.Method, outReq.URL, protoStr, outReq.Header, rt, rb, int64(len(reqBodyBytes)))
			}
		}
	}

	// Request-stage Breakpoint pause
	if mockResp == nil && s.intercept != nil {
		if bpRule, matched := s.intercept.matchBreakpoint("request", outReq.Method, outReq.URL.String()); matched {
			rec.State = model.StatePaused
			s.captureMgr.Upsert(rec)
			res, _ := s.intercept.waitForBreakpoint(model.BreakpointHit{
				RecordID: rec.ID,
				RuleName: bpRule.Name,
				Stage:    "request",
				Method:   outReq.Method,
				URL:      outReq.URL.String(),
				Headers:  headersToEntries(outReq.Header),
				Body:     string(reqBodyBytes),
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
				outReq.Header = nh
			}
			if res.Body != "" || len(reqBodyBytes) > 0 {
				reqBodyBytes = []byte(res.Body)
				outReq.Body = io.NopCloser(bytes.NewReader(reqBodyBytes))
				outReq.ContentLength = int64(len(reqBodyBytes))
			}
			rec.State = model.StateSending
			rec.Method = outReq.Method
			rec.URL = outReq.URL.String()
			rec.ReqHeaders = headersToEntries(outReq.Header)
			rec.ReqBody = reqBodyBytes
			rec.ReqBodyText = string(reqBodyBytes)
			rec.ReqBodySize = int64(len(reqBodyBytes))
			s.captureMgr.Upsert(rec)
		}
	}

	if scriptBody, scriptNames := s.applyRequestScripts(outReq, reqBodyBytes); len(scriptNames) > 0 {
		reqBodyBytes = scriptBody
		for _, name := range scriptNames {
			rec.MatchedRules = append(rec.MatchedRules, model.MatchedRuleRef{
				RuleName: name,
				Stage:    "request",
				Summary:  "Script",
			})
		}
		rec.Method = outReq.Method
		rec.URL = outReq.URL.String()
		rec.ReqHeaders = headersToEntries(outReq.Header)
		rec.ReqBody = reqBodyBytes
		rec.ReqBodyText = string(reqBodyBytes)
		rec.ReqBodySize = int64(len(reqBodyBytes))
		s.captureMgr.Upsert(rec)
	}

	s.applyLatencyIfThrottled()
	if icCfg.Throttling.Enabled && icCfg.Throttling.UploadKBps > 0 && outReq.Body != nil {
		outReq.Body = s.throttledBodyReader(outReq.Body, icCfg.Throttling.UploadKBps)
	}

	// Timing trace hooks
	var dnsStart, connStart, tlsStart, wroteReq, firstByte time.Time
	var remoteIP string
	trace := &httptrace.ClientTrace{
		DNSStart: func(_ httptrace.DNSStartInfo) { dnsStart = time.Now() },
		DNSDone: func(_ httptrace.DNSDoneInfo) {
			if !dnsStart.IsZero() {
				rec.Timing.DNSMs = msSince(dnsStart)
			}
		},
		ConnectStart: func(_, _ string) { connStart = time.Now() },
		ConnectDone: func(_, addr string, err error) {
			if err == nil {
				remoteIP = addr
			}
			if !connStart.IsZero() {
				rec.Timing.ConnectMs = msSince(connStart)
			}
		},
		GotConn: func(info httptrace.GotConnInfo) {
			if remoteIP == "" && info.Conn != nil && info.Conn.RemoteAddr() != nil {
				remoteIP = info.Conn.RemoteAddr().String()
			}
		},
		TLSHandshakeStart: func() { tlsStart = time.Now() },
		TLSHandshakeDone: func(_ tls.ConnectionState, _ error) {
			if !tlsStart.IsZero() {
				rec.Timing.TLSMs = msSince(tlsStart)
			}
		},
		WroteRequest: func(_ httptrace.WroteRequestInfo) {
			wroteReq = time.Now()
			rec.Timing.SendMs = msSince(startTime)
		},
		GotFirstResponseByte: func() {
			firstByte = time.Now()
			if !wroteReq.IsZero() {
				rec.Timing.WaitMs = msSince(wroteReq)
			}
		},
	}

	var resp *http.Response
	var err error
	if mockResp != nil {
		resp = mockResp
	} else {
		outReq = outReq.WithContext(httptrace.WithClientTrace(r.Context(), trace))
		s.mu.RLock()
		tr := s.transport
		s.mu.RUnlock()
		resp, err = tr.RoundTrip(outReq)
		if remoteIP != "" && outReq.URL != nil && outReq.URL.Host != "" {
			s.hostIPs.Store(strings.ToLower(outReq.URL.Host), remoteIP)
		} else if remoteIP == "" && outReq.URL != nil && outReq.URL.Host != "" {
			if cached, ok := s.hostIPs.Load(strings.ToLower(outReq.URL.Host)); ok {
				if v, ok := cached.(string); ok {
					remoteIP = v
				}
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

	recvStart := firstByte
	if recvStart.IsZero() {
		recvStart = time.Now()
	}
	respBodyReader := resp.Body
	if icCfg.Throttling.Enabled && icCfg.Throttling.DownloadKBps > 0 {
		respBodyReader = s.throttledBodyReader(resp.Body, icCfg.Throttling.DownloadKBps)
	}

	respCT := resp.Header.Get("Content-Type")
	respProto := normalizeProtocol(resp.Proto, protoStr)

	// Streaming path for SSE (text/event-stream) or chunked gRPC streams
	if isStreamingContentType(respCT) {
		s.handleStreamingResponse(w, resp, respBodyReader, rec, remoteIP, respProto, respCT, startTime, recvStart)
		return
	}

	respBodyBytes, err := io.ReadAll(respBodyReader)
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		rec.Timing.TotalMs = msSince(startTime)
		rec.UpdatedAt = time.Now()
		s.captureMgr.Upsert(rec)
		http.Error(w, "Askable Read Error: "+err.Error(), http.StatusBadGateway)
		return
	}
	rec.Timing.ReceiveMs = msSince(recvStart)

	// Apply Response Rewrite rules (ModifyResponse)
	if s.rewriteEng != nil {
		if resp.Header.Get("Content-Encoding") != "" && hasModifyBodyRule(s.rewriteEng, outReq) {
			// Decompress before text body rewrite and remove stale encoding header
			respBodyBytes = decompressBody(respBodyBytes, resp.Header.Get("Content-Encoding"))
			resp.Header.Del("Content-Encoding")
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

	if scriptBody, scriptNames := s.applyResponseScripts(outReq, resp, respBodyBytes); len(scriptNames) > 0 {
		respBodyBytes = scriptBody
		for _, name := range scriptNames {
			rec.MatchedRules = append(rec.MatchedRules, model.MatchedRuleRef{
				RuleName: name,
				Stage:    "response",
				Summary:  "Script",
			})
		}
	}

	// Response-stage Breakpoint pause
	if mockResp == nil && s.intercept != nil {
		if bpRule, matched := s.intercept.matchBreakpoint("response", outReq.Method, outReq.URL.String()); matched {
			rec.State = model.StatePaused
			rec.StatusCode = resp.StatusCode
			rec.RespHeaders = headersToEntries(resp.Header)
			rec.RespBody = respBodyBytes
			rec.RespBodyText = string(respBodyBytes)
			s.captureMgr.Upsert(rec)
			res, _ := s.intercept.waitForBreakpoint(model.BreakpointHit{
				RecordID:   rec.ID,
				RuleName:   bpRule.Name,
				Stage:      "response",
				Method:     outReq.Method,
				URL:        outReq.URL.String(),
				StatusCode: resp.StatusCode,
				Headers:    headersToEntries(resp.Header),
				Body:       string(respBodyBytes),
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
			respBodyBytes = []byte(res.Body)
			resp.Header.Del("Content-Encoding")
		}
	}

	respCT = resp.Header.Get("Content-Type")
	respCE := resp.Header.Get("Content-Encoding")
	respText, respHex, respBin := decodeBodyWithTurbo(respBodyBytes, respCE, respCT, icCfg.TurboMode)

	rec.RemoteAddr = remoteIP
	rec.Protocol = respProto
	if respProto != protoStr && (!icCfg.TurboMode || len(reqBodyBytes) <= 16*1024) {
		rec.ReqRaw = buildRawReq(outReq.Method, outReq.URL, respProto, outReq.Header, rec.ReqBodyText, rec.ReqIsBinary, rec.ReqBodySize)
	}
	rec.StatusCode = resp.StatusCode
	rec.StatusText = resp.Status
	rec.State = model.StateCompleted
	if respCT != "" {
		rec.ContentType = respCT
	}
	rec.MediaCategory = model.ClassifyRecordMediaCategory(respCT, rec.Protocol, rec.Path, respText, respBin)
	rec.RespHeaders = headersToEntries(resp.Header)
	rec.RespBody = respBodyBytes
	rec.RespBodyText = respText
	rec.RespBodyHex = respHex
	rec.RespBodySize = int64(len(respBodyBytes))
	rec.RespIsBinary = respBin
	if !icCfg.TurboMode || len(respBodyBytes) <= 16*1024 {
		rec.RespRaw = buildRawResp(respProto, resp.StatusCode, resp.Status, resp.Header, respText, respBin, int64(len(respBodyBytes)))
	}
	rec.Timing.TotalMs = msSince(startTime)
	rec.UpdatedAt = time.Now()
	s.captureMgr.Upsert(rec)

	// Forward response headers & body to client
	stripHopByHopHeaders(resp.Header)
	for k, vals := range resp.Header {
		for _, v := range vals {
			w.Header().Add(k, v)
		}
	}
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(respBodyBytes)))
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(respBodyBytes)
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
	if strings.EqualFold(scheme, "https") {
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
