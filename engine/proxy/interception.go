package proxy

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"io"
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
	pending     map[string]*pendingBreakpoint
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
	return &InterceptionController{
		cfg:     model.DefaultInterceptionConfig(),
		pending: make(map[string]*pendingBreakpoint),
	}
}

// SetCallbacks sets UI notification hooks for breakpoint pause and resolution events.
func (ic *InterceptionController) SetCallbacks(onPause func(model.BreakpointHit), onResume func(string)) {
	ic.mu.Lock()
	defer ic.mu.Unlock()
	ic.onPause = onPause
	ic.onResumeHit = onResume
}

// GetConfig returns a snapshot of the current interception configuration.
func (ic *InterceptionController) GetConfig() model.InterceptionConfig {
	ic.mu.RLock()
	defer ic.mu.RUnlock()
	return ic.cfg
}

// SetConfig atomically updates interception configuration.
func (ic *InterceptionController) SetConfig(cfg model.InterceptionConfig) {
	ic.mu.Lock()
	ic.cfg = cfg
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

func (s *Server) shouldBypassTLS(hostname string) bool {
	s.mu.RLock()
	bypass := s.bypassHosts[strings.ToLower(hostname)] || s.certMgr == nil
	s.mu.RUnlock()
	if bypass {
		return true
	}
	if s.intercept != nil {
		cfg := s.intercept.GetConfig()
		if !cfg.SSLProxyingEnabled {
			return true
		}
	}
	return false
}

func (s *Server) isGatewayBlocked(targetURL string) (bool, string) {
	if s.intercept == nil {
		return false, ""
	}
	cfg := s.intercept.GetConfig()
	if !cfg.GatewayEnabled {
		return false, ""
	}
	for _, r := range cfg.GatewayRules {
		if !r.Enabled {
			continue
		}
		if rules.MatchURL(r.URL, targetURL, r.Wildcard) {
			if strings.EqualFold(r.Action, "allow") {
				return false, ""
			}
			return true, r.Name
		}
	}
	return false, ""
}

func (s *Server) applyMirrorRule(req *http.Request) (string, bool) {
	if s.intercept == nil || req == nil || req.URL == nil {
		return "", false
	}
	cfg := s.intercept.GetConfig()
	if !cfg.MirrorEnabled {
		return "", false
	}
	rawURL := req.URL.String()
	for _, r := range cfg.MirrorRules {
		if !r.Enabled || strings.TrimSpace(r.TargetURL) == "" {
			continue
		}
		if !rules.MatchURL(r.SourceURL, rawURL, r.Wildcard) {
			continue
		}
		targetParsed, err := url.Parse(strings.TrimSpace(r.TargetURL))
		if err != nil || targetParsed.Host == "" {
			continue
		}
		if targetParsed.Scheme != "" {
			req.URL.Scheme = targetParsed.Scheme
		}
		req.URL.Host = targetParsed.Host
		req.Host = targetParsed.Host
		if targetParsed.Path != "" && targetParsed.Path != "/" {
			req.URL.Path = strings.TrimRight(targetParsed.Path, "/") + "/" + strings.TrimLeft(req.URL.Path, "/")
		}
		return r.Name, true
	}
	return "", false
}

func (s *Server) applyRequestScripts(req *http.Request, body []byte) ([]byte, []string) {
	if s.intercept == nil {
		return body, nil
	}
	cfg := s.intercept.GetConfig()
	next, names := rules.ApplyScripts("request", req, nil, body, cfg)
	if len(names) > 0 {
		req.Body = io.NopCloser(bytes.NewReader(next))
		req.ContentLength = int64(len(next))
	}
	return next, names
}

func (s *Server) applyResponseScripts(req *http.Request, resp *http.Response, body []byte) ([]byte, []string) {
	if s.intercept == nil {
		return body, nil
	}
	cfg := s.intercept.GetConfig()
	return rules.ApplyScripts("response", req, resp, body, cfg)
}

func (s *Server) applyLatencyIfThrottled() {
	if s.intercept == nil {
		return
	}
	th := s.intercept.GetConfig().Throttling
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

func (s *Server) recordGatewayBlock(method, scheme, host, port, path, rawURL, proto, clientAddr, ruleName string) {
	id, seq := s.captureMgr.NextID()
	appInfo := s.resolveProc(clientAddr)
	now := time.Now()
	if ruleName == "" {
		ruleName = "Gateway Block"
	}
	rec := &model.TrafficRecord{
		ID:           id,
		Sequence:     seq,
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
