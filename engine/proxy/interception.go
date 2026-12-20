package proxy

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
)

// InterceptionController holds live interception rules, throttling settings, and pending breakpoints.
type InterceptionController struct {
	mu          sync.RWMutex
	cfg         model.InterceptionConfig
	rawCfg      model.InterceptionConfig
	clampFn     func(model.InterceptionConfig) model.InterceptionConfig
	pending     map[string]*pendingBreakpoint
	maxPending  int
	seq         atomic.Int64
	onPause     func(model.BreakpointHit)
	onResumeHit func(hitID string)
}

type pendingBreakpoint struct {
	hit  model.BreakpointHit
	resp chan model.BreakpointResolution
}

// NewInterceptionController constructs an InterceptionController with default settings.
func NewInterceptionController() *InterceptionController {
	def := model.DefaultInterceptionConfig()
	return &InterceptionController{
		cfg:        def,
		rawCfg:     def,
		maxPending: -1,
		pending:    make(map[string]*pendingBreakpoint),
	}
}

// SetCallbacks sets UI notification hooks for breakpoint pause and resolution events.
func (ic *InterceptionController) SetCallbacks(onPause func(model.BreakpointHit), onResume func(string)) {
	ic.mu.Lock()
	defer ic.mu.Unlock()
	ic.onPause = onPause
	ic.onResumeHit = onResume
}

// GetConfig returns a snapshot of the stored interception configuration.
func (ic *InterceptionController) GetConfig() model.InterceptionConfig {
	ic.mu.RLock()
	defer ic.mu.RUnlock()
	cfg := ic.rawCfg
	model.EnsureSSLProxyProfiles(&cfg)
	return cfg
}

// GetEffectiveConfig returns the entitlement-clamped configuration used at runtime.
func (ic *InterceptionController) GetEffectiveConfig() model.InterceptionConfig {
	ic.mu.RLock()
	defer ic.mu.RUnlock()
	cfg := ic.cfg
	model.EnsureSSLProxyProfiles(&cfg)
	return cfg
}

// SetMaxPending caps concurrently paused breakpoints (-1 = unlimited).
func (ic *InterceptionController) SetMaxPending(limit int) {
	ic.mu.Lock()
	ic.maxPending = limit
	ic.mu.Unlock()
}

// SetConfig atomically updates interception configuration and applies active entitlement clamping.
func (ic *InterceptionController) SetConfig(cfg model.InterceptionConfig) {
	model.EnsureSSLProxyProfiles(&cfg)
	ic.mu.Lock()
	ic.rawCfg = cfg
	if ic.clampFn != nil {
		ic.cfg = ic.clampFn(cfg)
	} else {
		ic.cfg = cfg
	}
	ic.mu.Unlock()
}

// SetClampFunc registers a runtime entitlement clamp function and immediately reapplies it.
func (ic *InterceptionController) SetClampFunc(fn func(model.InterceptionConfig) model.InterceptionConfig) {
	ic.mu.Lock()
	ic.clampFn = fn
	if ic.clampFn != nil {
		ic.cfg = ic.clampFn(ic.rawCfg)
	} else {
		ic.cfg = ic.rawCfg
	}
	ic.mu.Unlock()
}

// ReapplyClamp re-evaluates the registered clamp function against the stored configuration.
func (ic *InterceptionController) ReapplyClamp() {
	ic.mu.Lock()
	if ic.clampFn != nil {
		ic.cfg = ic.clampFn(ic.rawCfg)
	}
	ic.mu.Unlock()
}

// ListPending returns all currently paused breakpoints.
func (ic *InterceptionController) ListPending() []model.BreakpointHit {
	ic.mu.RLock()
	defer ic.mu.RUnlock()
	out := make([]model.BreakpointHit, 0, len(ic.pending))
	for _, p := range ic.pending {
		out = append(out, p.hit)
	}
	return out
}

// Resolve submits the user's decision ("continue" or "abort") for a paused breakpoint.
func (ic *InterceptionController) Resolve(res model.BreakpointResolution) bool {
	ic.mu.Lock()
	p, ok := ic.pending[res.HitID]
	if ok {
		delete(ic.pending, res.HitID)
	}
	onResume := ic.onResumeHit
	ic.mu.Unlock()
	if !ok {
		return false
	}
	select {
	case p.resp <- res:
	default:
	}
	if onResume != nil {
		onResume(res.HitID)
	}
	return true
}

// AbortAll rejects all pending breakpoints (e.g., when proxy stops).
func (ic *InterceptionController) AbortAll() {
	ic.mu.Lock()
	items := make([]*pendingBreakpoint, 0, len(ic.pending))
	for id, p := range ic.pending {
		items = append(items, p)
		delete(ic.pending, id)
	}
	onResume := ic.onResumeHit
	ic.mu.Unlock()
	for _, p := range items {
		select {
		case p.resp <- model.BreakpointResolution{HitID: p.hit.HitID, Action: "abort"}:
		default:
		}
		if onResume != nil {
			onResume(p.hit.HitID)
		}
	}
}

func (ic *InterceptionController) matchBreakpoint(stage, method, rawURL string) (model.BreakpointRule, bool) {
	ic.mu.RLock()
	defer ic.mu.RUnlock()
	if !ic.cfg.BreakpointEnabled {
		return model.BreakpointRule{}, false
	}
	for _, r := range ic.cfg.BreakpointRules {
		if !r.Enabled {
			continue
		}
		if stage == "request" && !r.OnRequest {
			continue
		}
		if stage == "response" && !r.OnResponse {
			continue
		}
		if r.Method != "" && !strings.EqualFold(r.Method, method) {
			continue
		}
		if rules.MatchURL(r.URL, rawURL, r.Wildcard) {
			return r, true
		}
	}
	return model.BreakpointRule{}, false
}

func (ic *InterceptionController) waitForBreakpoint(hit model.BreakpointHit, timeout time.Duration) (model.BreakpointResolution, bool) {
	id := fmt.Sprintf("bp_%d", ic.seq.Add(1))
	hit.HitID = id
	hit.CreatedAt = time.Now().UnixMilli()

	ch := make(chan model.BreakpointResolution, 1)
	ic.mu.Lock()
	if ic.maxPending >= 0 && len(ic.pending) >= ic.maxPending {
		ic.mu.Unlock()
		return model.BreakpointResolution{HitID: id, Action: "continue"}, false
	}
	ic.pending[id] = &pendingBreakpoint{hit: hit, resp: ch}
	onPause := ic.onPause
	onResume := ic.onResumeHit
	ic.mu.Unlock()

	if onPause != nil {
		onPause(hit)
	}

	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case res := <-ch:
		return res, true
	case <-timer.C:
		ic.mu.Lock()
		delete(ic.pending, id)
		ic.mu.Unlock()
		if onResume != nil {
			onResume(id)
		}
		return model.BreakpointResolution{HitID: id, Action: "continue"}, false
	}
}

func sslHostMatchesRule(pattern, host string) bool {
	pattern = strings.ToLower(strings.TrimSpace(pattern))
	host = strings.ToLower(strings.TrimSpace(host))
	if pattern == "" {
		return false
	}
	if pattern == "*" {
		return true
	}
	return rules.MatchURL(pattern, host, true)
}

func (s *Server) shouldBypassTLS(hostname string) bool {
	lower := strings.ToLower(strings.TrimSpace(hostname))
	if h, _, err := net.SplitHostPort(lower); err == nil {
		lower = h
	}
	if s.certMgr == nil {
		return true
	}

	// Global SSL bypass host list always takes precedence over SSL Proxying rules.
	s.mu.RLock()
	bypass := s.bypassHosts[lower]
	if !bypass && lower != "" {
		for pattern := range s.bypassHosts {
			if strings.HasPrefix(pattern, "*.") {
				suffix := pattern[1:]
				if strings.HasSuffix(lower, suffix) || lower == pattern[2:] {
					bypass = true
					break
				}
			}
		}
	}
	s.mu.RUnlock()
	if bypass {
		return true
	}

	// Official SSL 代理: active profile mode + domain rules.
	if s.intercept != nil {
		cfg := s.intercept.GetEffectiveConfig()
		profile := model.ActiveSSLProxyProfile(cfg)
		matched := false
		for _, rule := range profile.Rules {
			if sslHostMatchesRule(rule, lower) {
				matched = true
				break
			}
		}
		if profile.Mode == model.SSLProxyBypass {
			return matched
		}
		return !matched
	}

	return false
}

// evaluateGateway returns decision: "pass" | "block" | "bypass" | "suspend" and matching rule name.
func (s *Server) evaluateGateway(targetURL string) (decision string, ruleName string) {
	if s.intercept == nil {
		return "pass", ""
	}
	cfg := s.intercept.GetEffectiveConfig()
	if !cfg.GatewayEnabled {
		return "pass", ""
	}
	return s.evaluateGatewayAt(targetURL, "out")
}

// evaluateGatewayAt evaluates gateway rules for outbound (request/CONNECT) or inbound (response) stage.
func (s *Server) evaluateGatewayAt(targetURL, direction string) (decision string, ruleName string) {
	if s.intercept == nil {
		return "pass", ""
	}
	cfg := s.intercept.GetEffectiveConfig()
	if !cfg.GatewayEnabled {
		return "pass", ""
	}
	host, port := splitHostPortFromURL(targetURL)
	direction = strings.ToLower(strings.TrimSpace(direction))
	for _, r := range cfg.GatewayRules {
		if !r.Enabled {
			continue
		}
		action := strings.ToLower(strings.TrimSpace(r.Action))
		// Inbound-only actions apply on response; outbound/L4 on request & CONNECT.
		if direction == "in" {
			if action != "block_in" && action != "suspend_in" {
				continue
			}
		} else {
			if action == "block_in" || action == "suspend_in" {
				continue
			}
		}
		if !gatewayRuleMatches(r, targetURL, host, port) {
			continue
		}
		switch action {
		case "allow":
			return "pass", r.Name
		case "bypass":
			return "bypass", r.Name
		case "suspend", "suspend_in":
			return "suspend", r.Name
		case "block", "block_in", "":
			return "block", r.Name
		default:
			return "block", r.Name
		}
	}
	return "pass", ""
}

// isGatewayBlocked keeps the legacy boolean API used by older call paths.
func (s *Server) isGatewayBlocked(targetURL string) (bool, string) {
	decision, name := s.evaluateGateway(targetURL)
	return decision == "block", name
}

func splitHostPortFromURL(raw string) (host, port string) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		// Fallback: host:port without scheme
		h, p, ok := strings.Cut(raw, "://")
		if ok {
			raw = p
			_ = h
		}
		hostPort := raw
		if i := strings.IndexByte(hostPort, '/'); i >= 0 {
			hostPort = hostPort[:i]
		}
		if hh, pp, err2 := splitHostPortLoose(hostPort); err2 == nil {
			return hh, pp
		}
		return hostPort, ""
	}
	hh := u.Hostname()
	pp := u.Port()
	if pp == "" {
		switch strings.ToLower(u.Scheme) {
		case "https", "wss":
			pp = "443"
		case "http", "ws":
			pp = "80"
		}
	}
	return hh, pp
}

func splitHostPortLoose(hostPort string) (string, string, error) {
	if strings.HasPrefix(hostPort, "[") {
		// [ipv6]:port
		end := strings.IndexByte(hostPort, ']')
		if end < 0 {
			return hostPort, "", fmt.Errorf("bad ipv6")
		}
		host := hostPort[1:end]
		rest := hostPort[end+1:]
		if strings.HasPrefix(rest, ":") {
			return host, rest[1:], nil
		}
		return host, "", nil
	}
	if h, p, ok := strings.Cut(hostPort, ":"); ok && !strings.Contains(p, ":") {
		return h, p, nil
	}
	return hostPort, "", nil
}

func gatewayRuleMatches(r model.GatewayRule, targetURL, host, port string) bool {
	if len(r.Entries) > 0 {
		for _, e := range r.Entries {
			if !e.Enabled {
				continue
			}
			if !matchGatewayHost(e.Host, host, r.MatchType) {
				continue
			}
			if !matchGatewayPort(e.Port, port) {
				continue
			}
			return true
		}
		return false
	}
	// Legacy URL pattern
	if strings.TrimSpace(r.URL) == "" {
		return false
	}
	return rules.MatchURL(r.URL, targetURL, r.Wildcard)
}

func matchGatewayHost(pattern, host, matchType string) bool {
	pattern = strings.TrimSpace(strings.ToLower(pattern))
	host = strings.TrimSpace(strings.ToLower(host))
	if pattern == "" || host == "" {
		return false
	}
	if matchType == "ip" {
		// Exact or CIDR-ish prefix match for simple cases; wildcards still allowed.
		if strings.ContainsAny(pattern, "*?") {
			return matchSimpleWildcard(pattern, host)
		}
		if strings.Contains(pattern, "/") {
			if _, ipNet, err := net.ParseCIDR(pattern); err == nil {
				if ip := net.ParseIP(host); ip != nil {
					return ipNet.Contains(ip)
				}
				return false
			}
			return host == pattern
		}
		return host == pattern
	}
	return matchSimpleWildcard(pattern, host)
}

func matchSimpleWildcard(pattern, value string) bool {
	if pattern == value {
		return true
	}
	// Reuse URL matcher by treating host as path-like target.
	return rules.MatchURL(pattern, value, true) ||
		rules.MatchURL("*."+strings.TrimPrefix(pattern, "*."), value, true)
}

func matchGatewayPort(spec, port string) bool {
	spec = strings.TrimSpace(spec)
	if spec == "" {
		return true // empty = all ports
	}
	port = strings.TrimSpace(port)
	if port == "" {
		return true
	}
	for _, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if lo, hi, ok := strings.Cut(part, "-"); ok {
			if portNumInRange(port, strings.TrimSpace(lo), strings.TrimSpace(hi)) {
				return true
			}
			continue
		}
		if part == port {
			return true
		}
	}
	return false
}

func portNumInRange(port, lo, hi string) bool {
	p, err1 := atoiSafe(port)
	a, err2 := atoiSafe(lo)
	b, err3 := atoiSafe(hi)
	if err1 != nil || err2 != nil || err3 != nil {
		return false
	}
	if a > b {
		a, b = b, a
	}
	return p >= a && p <= b
}

func atoiSafe(s string) (int, error) {
	n := 0
	if s == "" {
		return 0, fmt.Errorf("empty")
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0, fmt.Errorf("nan")
		}
		n = n*10 + int(c-'0')
	}
	return n, nil
}

func mirrorHostOnly(hostport string) string {
	hostport = strings.TrimSpace(hostport)
	if hostport == "" {
		return ""
	}
	if h, _, err := splitHostPortSafe(hostport); err == nil && h != "" {
		return h
	}
	return hostport
}

func splitHostPortSafe(hostport string) (string, string, error) {
	if strings.HasPrefix(hostport, "[") {
		return net.SplitHostPort(hostport)
	}
	if strings.Count(hostport, ":") == 1 {
		return net.SplitHostPort(hostport)
	}
	return hostport, "", fmt.Errorf("no port")
}

func mirrorRuleMatchesHost(r model.MirrorRule, host string) bool {
	r = model.NormalizeMirrorRule(r)
	host = strings.ToLower(mirrorHostOnly(host))
	if r.Domain == "" {
		return false
	}
	return rules.MatchURL(strings.ToLower(r.Domain), host, true)
}

func (s *Server) findMirrorRuleForHost(host string) *model.MirrorRule {
	if s.intercept == nil {
		return nil
	}
	cfg := s.intercept.GetEffectiveConfig()
	if !cfg.MirrorEnabled {
		return nil
	}
	host = strings.ToLower(mirrorHostOnly(host))
	for i := range cfg.MirrorRules {
		r := model.NormalizeMirrorRule(cfg.MirrorRules[i])
		if !r.Enabled || r.Target == "" || r.Domain == "" {
			continue
		}
		if rules.MatchURL(strings.ToLower(r.Domain), host, true) {
			out := r
			return &out
		}
	}
	return nil
}

func resolveMirrorRewriteHost(mode model.MirrorRewriteMode, connectHost, mirrorHost, preserveHost string) string {
	switch model.NormalizeMirrorRewriteMode(mode) {
	case model.MirrorRewriteConnect:
		return connectHost
	case model.MirrorRewriteMirror:
		return mirrorHost
	default:
		return preserveHost
	}
}

func (s *Server) applyMirrorRule(req *http.Request) (*http.Request, string, bool) {
	if s.intercept == nil || req == nil || req.URL == nil {
		return req, "", false
	}
	cfg := s.intercept.GetEffectiveConfig()
	if !cfg.MirrorEnabled {
		return req, "", false
	}

	connectHost := mirrorHostOnly(req.URL.Host)
	if connectHost == "" {
		connectHost = mirrorHostOnly(req.Host)
	}
	origHostHeader := req.Host
	if origHostHeader == "" {
		origHostHeader = req.URL.Host
	}

	for _, raw := range cfg.MirrorRules {
		r := model.NormalizeMirrorRule(raw)
		if !r.Enabled || r.Target == "" {
			continue
		}
		if !mirrorRuleMatchesHost(r, connectHost) {
			continue
		}

		targetHost := strings.TrimSpace(r.Target)
		mirrorHostOnlyName := mirrorHostOnly(targetHost)
		req.URL.Host = targetHost

		hostHeader := resolveMirrorRewriteHost(r.HostHeader, connectHost, targetHost, origHostHeader)
		if hostHeader == "" {
			hostHeader = targetHost
		}
		req.Host = hostHeader

		sniHost := resolveMirrorRewriteHost(r.SNI, connectHost, mirrorHostOnlyName, connectHost)
		if sniHost != "" {
			req = req.WithContext(withMirrorSNI(req.Context(), sniHost))
		}
		return req, r.Name, true
	}
	return req, "", false
}

func (s *Server) applyRequestScripts(req *http.Request, body []byte) ([]byte, []string) {
	res := s.applyRequestScriptsDetailed(req, body)
	names := make([]string, 0, len(res.MatchedRules))
	for _, mr := range res.MatchedRules {
		names = append(names, mr.RuleName)
	}
	return res.Body, names
}

func (s *Server) applyRequestScriptsDetailed(req *http.Request, body []byte) rules.ScriptExecResult {
	if s.intercept == nil {
		return rules.ScriptExecResult{Body: body}
	}
	cfg := s.intercept.GetEffectiveConfig()
	res := rules.ApplyScriptsDetailed("request", req, nil, body, cfg)
	if res.WireModified && res.ShortCircuit == nil {
		next := res.Body
		req.Body = io.NopCloser(bytes.NewReader(next))
		req.ContentLength = int64(len(next))
		bodyCopy := next
		req.GetBody = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(bodyCopy)), nil
		}
	}
	return res
}

func (s *Server) applyResponseScripts(req *http.Request, resp *http.Response, body []byte) ([]byte, []string) {
	res := s.applyResponseScriptsDetailed(req, resp, body)
	names := make([]string, 0, len(res.MatchedRules))
	for _, mr := range res.MatchedRules {
		names = append(names, mr.RuleName)
	}
	return res.Body, names
}

func (s *Server) applyResponseScriptsDetailed(req *http.Request, resp *http.Response, body []byte) rules.ScriptExecResult {
	if s.intercept == nil {
		return rules.ScriptExecResult{Body: body}
	}
	cfg := s.intercept.GetEffectiveConfig()
	return rules.ApplyScriptsDetailed("response", req, resp, body, cfg)
}

func (s *Server) applyLatencyIfThrottled() {
	if s.intercept == nil {
		return
	}
	th := s.intercept.GetEffectiveConfig().Throttling
	if th.Enabled && th.LatencyMs > 0 {
		time.Sleep(time.Duration(th.LatencyMs) * time.Millisecond)
	}
}

func (s *Server) throttledBodyReader(rc io.ReadCloser, kbps int) io.ReadCloser {
	if rc == nil || kbps <= 0 {
		return rc
	}
	return &rateLimitedReadCloser{
		rc:          rc,
		bytesPerSec: int64(kbps) * 1024,
	}
}

type rateLimitedReadCloser struct {
	rc          io.ReadCloser
	bytesPerSec int64
}

func (r *rateLimitedReadCloser) Read(p []byte) (int, error) {
	chunkCap := len(p)
	if chunkCap > 16*1024 {
		chunkCap = 16 * 1024
	}
	n, err := r.rc.Read(p[:chunkCap])
	if n > 0 && r.bytesPerSec > 0 {
		wait := time.Duration(int64(n)*int64(time.Second)) / time.Duration(r.bytesPerSec)
		if wait > 0 {
			time.Sleep(wait)
		}
	}
	return n, err
}

func (r *rateLimitedReadCloser) Close() error {
	return r.rc.Close()
}

func (s *Server) recordGatewayBlock(method, scheme, host, port, path, rawURL, proto, clientAddr, ruleName string, headers ...http.Header) {
	id, seq, gen := s.captureMgr.NextIDWithGen()
	var hdr http.Header
	if len(headers) > 0 {
		hdr = headers[0]
	}
	appInfo := s.resolveProcWithHeaders(clientAddr, hdr)
	now := time.Now()
	if ruleName == "" {
		ruleName = "Gateway Block"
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
		Protocol:     proto,
		StatusCode:   http.StatusForbidden,
		StatusText:   "403 Blocked by Gateway",
		State:        model.StateFailed,
		ErrorMessage: "Blocked by Gateway rule: " + ruleName,
		ClientAddr:   clientAddr,
		ConnectionID: connIDFromAddr(clientAddr),
		Connection: &model.ConnectionInfo{
			ID:                 seq,
			ConnectedAtUs:      now.UnixMicro(),
			FrontendClientAddr: clientAddr,
		},
		Timing: model.TimingInfo{
			StartMs:    now.UnixMilli(),
			ReqStartUs: now.UnixMicro(),
		},
		MatchedRules: []model.MatchedRuleRef{
			{RuleName: ruleName, Stage: "request", Summary: "Gateway Blocked"},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	applyAppInfo(rec, appInfo)
	s.captureMgr.Upsert(rec)
}

func decodeBodyWithTurbo(data []byte, ce, ct string, turbo bool) (string, string, bool) {
	if turbo {
		if len(data) == 0 {
			return "", "", false
		}
		if len(data) > 4096 {
			return fmt.Sprintf("[Turbo mode: %d bytes]", len(data)), "", false
		}
		return string(data), "", false
	}
	return DecodeBodyForInspect(data, ce, ct)
}

func formatHexSnippet(data []byte) string {
	if len(data) > 1024 {
		data = data[:1024]
	}
	return hex.EncodeToString(data)
}
