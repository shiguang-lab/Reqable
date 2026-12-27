package service

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"net/http/httptrace"
	"os"
	"os/user"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/procinfo"
	"github.com/askable/askable/storage"
	"github.com/quic-go/quic-go/http3"
)

// SettingsService manages persisted UI and application preferences.
type SettingsService struct {
	mu          sync.Mutex
	store       *storage.Store
	bus         *eventbus.Bus
	prefs       *model.AppPrefs
	entitlement *entitlement.Manager
	onChange    func()
}

// SetOnChange registers a callback invoked after preferences are saved.
func (s *SettingsService) SetOnChange(fn func()) {
	s.mu.Lock()
	s.onChange = fn
	s.mu.Unlock()
}

// SetEntitlement attaches the entitlement manager used to gate data masking.
func (s *SettingsService) SetEntitlement(mgr *entitlement.Manager) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entitlement = mgr
}

// NewSettingsService constructs a SettingsService.
func NewSettingsService(store *storage.Store, bus *eventbus.Bus, prefs *model.AppPrefs) *SettingsService {
	return &SettingsService{
		store: store,
		bus:   bus,
		prefs: prefs,
	}
}

func (s *SettingsService) checkDataMaskingLocked(next model.AppPrefs) error {
	if s.entitlement == nil || next.DataMasking == nil || !*next.DataMasking {
		return nil
	}
	alreadyOn := s.prefs.DataMasking != nil && *s.prefs.DataMasking
	if alreadyOn {
		return nil
	}
	return s.entitlement.RequireFeature(entitlement.FeatureDataMasking)
}

var sharedPrefsMu sync.RWMutex

func readPrefsSnapshot(p *model.AppPrefs) model.AppPrefs {
	if p == nil {
		return model.AppPrefs{}
	}
	sharedPrefsMu.RLock()
	snap := *p
	sharedPrefsMu.RUnlock()
	return snap
}

func mutatePrefs(p *model.AppPrefs, fn func(*model.AppPrefs)) model.AppPrefs {
	if p == nil {
		return model.AppPrefs{}
	}
	sharedPrefsMu.Lock()
	fn(p)
	snap := *p
	sharedPrefsMu.Unlock()
	return snap
}

// GetPrefs returns the current preferences.
func (s *SettingsService) GetPrefs() model.AppPrefs {
	return readPrefsSnapshot(s.prefs)
}

// UpdatePrefs persists UI theme, accent color, layout direction, and proxy preferences.
func (s *SettingsService) UpdatePrefs(next model.AppPrefs) (model.AppPrefs, error) {
	s.mu.Lock()
	sharedPrefsMu.Lock()
	if next.ProxyPort <= 0 {
		next.ProxyPort = s.prefs.ProxyPort
	}
	if next.ProxyHost == "" {
		next.ProxyHost = s.prefs.ProxyHost
	}
	if next.ThemeMode == "" {
		next.ThemeMode = s.prefs.ThemeMode
	}
	if next.AccentColor == "" {
		next.AccentColor = s.prefs.AccentColor
	}
	if next.SplitDirection == "" {
		next.SplitDirection = s.prefs.SplitDirection
	}
	if err := s.checkDataMaskingLocked(next); err != nil {
		saved := *s.prefs
		sharedPrefsMu.Unlock()
		s.mu.Unlock()
		return saved, err
	}
	*s.prefs = next
	saved := *s.prefs
	err := s.store.SavePrefs(saved)
	onChange := s.onChange
	sharedPrefsMu.Unlock()
	s.mu.Unlock()

	s.bus.Emit("prefs:updated", saved)
	if onChange != nil {
		onChange()
	}
	return saved, err
}

// ResetPrefs restores all application preferences to their defaults.
func (s *SettingsService) ResetPrefs() (model.AppPrefs, error) {
	s.mu.Lock()
	sharedPrefsMu.Lock()
	*s.prefs = model.DefaultPrefs()
	saved := *s.prefs
	err := s.store.SavePrefs(saved)
	onChange := s.onChange
	sharedPrefsMu.Unlock()
	s.mu.Unlock()

	s.bus.Emit("prefs:updated", saved)
	if onChange != nil {
		onChange()
	}
	return saved, err
}

// GetLocalDeviceName returns the configured device name or a platform-qualified default (e.g. mac@yanxlg).
func (s *SettingsService) GetLocalDeviceName() string {
	name := strings.TrimSpace(readPrefsSnapshot(s.prefs).DeviceName)
	if name != "" {
		return name
	}
	osPrefix := runtime.GOOS
	switch osPrefix {
	case "darwin":
		osPrefix = "mac"
	case "windows":
		osPrefix = "win"
	}
	userOrHost := ""
	if u, err := user.Current(); err == nil && strings.TrimSpace(u.Username) != "" {
		userOrHost = strings.TrimSpace(u.Username)
	} else if h, err := os.Hostname(); err == nil && strings.TrimSpace(h) != "" {
		userOrHost = strings.TrimSuffix(strings.TrimSpace(h), ".local")
	}
	if userOrHost == "" {
		return osPrefix
	}
	return fmt.Sprintf("%s@%s", osPrefix, userOrHost)
}

// RestHTTPInput represents a REST request composed from the UI or Compose action.
type RestHTTPInput struct {
	Method        string              `json:"method"`
	URL           string              `json:"url"`
	Headers       []model.HeaderEntry `json:"headers"`
	Body          string              `json:"body"`
	BodyBase64    bool                `json:"bodyBase64,omitempty"`
	UseProxy      bool                `json:"useProxy"`
	ProxyMode     string              `json:"proxyMode,omitempty"` // none|debug|system
	RedirectMax   *int                `json:"redirectMax,omitempty"`
	UseCookie     bool                `json:"useCookie,omitempty"`
	Protocol      string              `json:"protocol,omitempty"` // 自动|HTTP/1.1|HTTP/2|HTTP/3
	SSLVerify     *bool               `json:"sslVerify,omitempty"`
	ScriptEnabled bool                `json:"scriptEnabled,omitempty"`
	Script        string              `json:"script,omitempty"`
	// Digest Auth — negotiated via 401 WWW-Authenticate challenge.
	DigestUser      string `json:"digestUser,omitempty"`
	DigestPass      string `json:"digestPass,omitempty"`
	DigestRealm     string `json:"digestRealm,omitempty"`
	DigestAlgorithm string `json:"digestAlgorithm,omitempty"`
	DigestQOP       string `json:"digestQop,omitempty"`
	DigestNonce     string `json:"digestNonce,omitempty"`
	DigestOpaque    string `json:"digestOpaque,omitempty"`
	// StreamID lets the UI receive SSE chunks and cancel an in-flight send.
	StreamID string `json:"streamId,omitempty"`
}

// RestHTTPOutput holds the executed REST response for the REST Tab inspector.
type RestHTTPOutput struct {
	StatusCode  int                    `json:"statusCode"`
	StatusText  string                 `json:"statusText"`
	Protocol    string                 `json:"protocol"`
	DurationMs  float64                `json:"durationMs"`
	SizeBytes   int64                  `json:"sizeBytes"`
	Headers     []model.HeaderEntry    `json:"headers"`
	BodyText    string                 `json:"bodyText"`
	BodyHex     string                 `json:"bodyHex"`
	IsBinary    bool                   `json:"isBinary"`
	ContentType string                 `json:"contentType"`
	Timing      *model.TimingInfo      `json:"timing,omitempty"`
	Error       string                 `json:"error,omitempty"`
	ScriptError string                 `json:"scriptError,omitempty"`
	ScriptLogs  []model.ScriptLogEntry `json:"scriptLogs,omitempty"`
	Warning     string                 `json:"warning,omitempty"`
}

// RestService executes ad-hoc REST HTTP / WebSocket requests (Compose from Capture).
type RestService struct {
	proxySrv    *proxy.Server
	bus         *eventbus.Bus
	store       *storage.Store
	capMgr      *capture.Manager
	jar         http.CookieJar
	jarOnce     sync.Once
	wsMu        sync.Mutex
	wsConns     map[string]*restWSConn
	grpcMu      sync.Mutex
	grpcStreams map[string]*restGrpcStream
	httpMu      sync.Mutex
	httpCancels map[string]context.CancelFunc
	entitlement *entitlement.Manager
}

// SetEntitlement attaches the entitlement manager for gRPC/WebSocket guards.
func (s *RestService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// NewRestService constructs a RestService.
func NewRestService(proxySrv *proxy.Server, bus *eventbus.Bus, store *storage.Store, capMgr *capture.Manager) *RestService {
	return &RestService{
		proxySrv:    proxySrv,
		bus:         bus,
		store:       store,
		capMgr:      capMgr,
		wsConns:     make(map[string]*restWSConn),
		grpcStreams: make(map[string]*restGrpcStream),
		httpCancels: make(map[string]context.CancelFunc),
	}
}

// CancelHTTP aborts an in-flight REST send identified by streamId.
func (s *RestService) CancelHTTP(streamID string) {
	streamID = strings.TrimSpace(streamID)
	if streamID == "" {
		return
	}
	s.httpMu.Lock()
	cancel := s.httpCancels[streamID]
	s.httpMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *RestService) cookieJar() http.CookieJar {
	s.jarOnce.Do(func() {
		s.jar = newPersistentCookieJar(s.store)
	})
	return s.jar
}

// SendHTTP executes an HTTP request and returns decoded headers/body/timing.
func (s *RestService) SendHTTP(input RestHTTPInput) RestHTTPOutput {
	start := time.Now()
	method := strings.ToUpper(strings.TrimSpace(input.Method))
	if method == "" {
		method = http.MethodGet
	}

	var bodyBytes []byte
	if input.Body != "" {
		if input.BodyBase64 {
			decoded, err := base64.StdEncoding.DecodeString(input.Body)
			if err != nil {
				return RestHTTPOutput{Error: "invalid base64 body: " + err.Error()}
			}
			bodyBytes = decoded
		} else {
			bodyBytes = []byte(input.Body)
		}
	}

	var bodyReader io.Reader
	if len(bodyBytes) > 0 && method != http.MethodGet && method != http.MethodHead {
		bodyReader = bytes.NewReader(bodyBytes)
	}

	req, err := http.NewRequest(method, strings.TrimSpace(input.URL), bodyReader)
	if err != nil {
		return RestHTTPOutput{Error: err.Error()}
	}
	for _, h := range input.Headers {
		if h.Disabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		if strings.EqualFold(h.Key, "Content-Length") && strings.TrimSpace(h.Value) == "" {
			continue
		}
		req.Header.Add(h.Key, h.Value)
	}
	if len(bodyBytes) > 0 && method != http.MethodGet && method != http.MethodHead {
		req.ContentLength = int64(len(bodyBytes))
	}

	var scriptErrs []string
	var scriptLogs []model.ScriptLogEntry
	if input.ScriptEnabled && strings.TrimSpace(input.Script) != "" {
		nextBody, logs, err := rules.ApplyRestScriptLogs("request", req, nil, bodyBytes, input.Script)
		scriptLogs = append(scriptLogs, logs...)
		if err != nil {
			scriptErrs = append(scriptErrs, "onRequest: "+err.Error())
		} else {
			bodyBytes = nextBody
		}
		if method != http.MethodGet && method != http.MethodHead {
			req.Body = io.NopCloser(bytes.NewReader(bodyBytes))
			req.ContentLength = int64(len(bodyBytes))
			req.GetBody = func() (io.ReadCloser, error) {
				return io.NopCloser(bytes.NewReader(bodyBytes)), nil
			}
		}
	}

	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	tlsCfg := &tls.Config{InsecureSkipVerify: !sslVerify}
	proto := strings.TrimSpace(input.Protocol)
	if proto == "" || proto == "自动" || strings.EqualFold(proto, "auto") {
		proto = "自动"
	}

	proxyMode := strings.ToLower(strings.TrimSpace(input.ProxyMode))
	if proxyMode == "" {
		if input.UseProxy {
			proxyMode = "debug"
		} else {
			proxyMode = "none"
		}
	}
	viaDebugProxy := proxyMode == "debug" &&
		s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != ""
	// HTTP/3 always bypasses proxies (official behavior); never expect a proxy-side capture row.
	isHTTP3 := strings.EqualFold(proto, "HTTP/3") || strings.EqualFold(proto, "HTTP3")
	capturedByProxy := viaDebugProxy && !isHTTP3

	var warning string
	var transport http.RoundTripper
	switch {
	case isHTTP3:
		if !strings.HasPrefix(strings.ToLower(req.URL.Scheme), "https") {
			return RestHTTPOutput{Error: "HTTP/3 仅支持 HTTPS 请求"}
		}
		// QUIC cannot use HTTP CONNECT proxies — same as official Reqable (direct only).
		if proxyMode == "debug" || proxyMode == "system" {
			warning = "HTTP/3 不支持代理，已直连目标服务器"
		}
		h3tr := &http3.Transport{TLSClientConfig: tlsCfg.Clone()}
		defer func() { _ = h3tr.Close() }()
		transport = h3tr
	case strings.EqualFold(proto, "HTTP/1.1"):
		tlsCfg.NextProtos = []string{"http/1.1"}
		tr := &http.Transport{
			ForceAttemptHTTP2: false,
			TLSClientConfig:   tlsCfg,
		}
		applyProxy(tr, input, s)
		defer tr.CloseIdleConnections()
		transport = tr
	case strings.EqualFold(proto, "HTTP/2") || strings.EqualFold(proto, "HTTP2"):
		tlsCfg.NextProtos = []string{"h2", "http/1.1"}
		tr := &http.Transport{
			ForceAttemptHTTP2: true,
			TLSClientConfig:   tlsCfg,
		}
		applyProxy(tr, input, s)
		defer tr.CloseIdleConnections()
		transport = tr
	default: // 自动 — negotiate H2 when available
		tr := &http.Transport{
			ForceAttemptHTTP2: true,
			TLSClientConfig:   tlsCfg,
		}
		applyProxy(tr, input, s)
		defer tr.CloseIdleConnections()
		transport = tr
	}

	redirectMax := 10
	if input.RedirectMax != nil {
		redirectMax = *input.RedirectMax
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	streamID := strings.TrimSpace(input.StreamID)
	if streamID != "" {
		s.httpMu.Lock()
		if prev := s.httpCancels[streamID]; prev != nil {
			prev()
		}
		if s.httpCancels == nil {
			s.httpCancels = make(map[string]context.CancelFunc)
		}
		s.httpCancels[streamID] = cancel
		s.httpMu.Unlock()
		defer func() {
			s.httpMu.Lock()
			delete(s.httpCancels, streamID)
			s.httpMu.Unlock()
		}()
	}
	timeout := time.AfterFunc(30*time.Second, cancel)
	defer timeout.Stop()
	req = req.WithContext(ctx)

	client := &http.Client{
		Transport: transport,
		Timeout:   0,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if redirectMax <= 0 {
				return http.ErrUseLastResponse
			}
			if len(via) >= redirectMax {
				return http.ErrUseLastResponse
			}
			return nil
		},
	}
	if input.UseCookie {
		if jar := s.cookieJar(); jar != nil {
			client.Jar = jar
		}
	}

	// Strip placeholder Digest Authorization; real Digest is negotiated below.
	if strings.TrimSpace(input.DigestUser) != "" {
		req.Header.Del("Authorization")
	}

	timing := &model.TimingInfo{StartMs: start.UnixMilli()}
	var traceMu sync.Mutex
	var dnsStart, connStart, tlsStart, wroteReq, firstByte time.Time
	attachTrace := func(r *http.Request) *http.Request {
		trace := &httptrace.ClientTrace{
			DNSStart: func(_ httptrace.DNSStartInfo) {
				traceMu.Lock()
				dnsStart = time.Now()
				traceMu.Unlock()
			},
			DNSDone: func(_ httptrace.DNSDoneInfo) {
				traceMu.Lock()
				if !dnsStart.IsZero() {
					timing.DNSMs = restMsSince(dnsStart)
				}
				traceMu.Unlock()
			},
			ConnectStart: func(_, _ string) {
				traceMu.Lock()
				connStart = time.Now()
				traceMu.Unlock()
			},
			ConnectDone: func(_, _ string, err error) {
				traceMu.Lock()
				if err == nil && !connStart.IsZero() {
					timing.ConnectMs = restMsSince(connStart)
				}
				traceMu.Unlock()
			},
			TLSHandshakeStart: func() {
				traceMu.Lock()
				tlsStart = time.Now()
				traceMu.Unlock()
			},
			TLSHandshakeDone: func(_ tls.ConnectionState, _ error) {
				traceMu.Lock()
				if !tlsStart.IsZero() {
					timing.TLSMs = restMsSince(tlsStart)
				}
				traceMu.Unlock()
			},
			WroteRequest: func(_ httptrace.WroteRequestInfo) {
				traceMu.Lock()
				wroteReq = time.Now()
				if timing.SendMs == 0 {
					timing.SendMs = restMsSince(start)
				}
				traceMu.Unlock()
			},
			GotFirstResponseByte: func() {
				traceMu.Lock()
				firstByte = time.Now()
				if !wroteReq.IsZero() {
					timing.WaitMs = restMsSince(wroteReq)
				}
				traceMu.Unlock()
			},
		}
		return r.WithContext(httptrace.WithClientTrace(r.Context(), trace))
	}

	req = attachTrace(req)
	resp, err := client.Do(req)
	if err != nil {
		timing.TotalMs = restMsSince(start)
		if !capturedByProxy {
			s.injectRestHTTPCapture(req, input.Headers, bodyBytes, nil, nil, start, err)
		}
		return RestHTTPOutput{
			DurationMs:  timing.TotalMs,
			Timing:      timing,
			Error:       err.Error(),
			ScriptError: strings.Join(scriptErrs, "\n"),
			ScriptLogs:  scriptLogs,
			Warning:     warning,
		}
	}

	// Digest Auth: on 401 + WWW-Authenticate Digest, compute response and retry once.
	if resp.StatusCode == http.StatusUnauthorized && strings.TrimSpace(input.DigestUser) != "" {
		ch, ok := findDigestChallenge(resp)
		if ok {
			if strings.TrimSpace(input.DigestRealm) != "" {
				ch.Realm = input.DigestRealm
			}
			if strings.TrimSpace(input.DigestNonce) != "" {
				ch.Nonce = input.DigestNonce
			}
			if strings.TrimSpace(input.DigestOpaque) != "" {
				ch.Opaque = input.DigestOpaque
			}
			if strings.TrimSpace(input.DigestAlgorithm) != "" {
				ch.Algorithm = input.DigestAlgorithm
			}
			if strings.TrimSpace(input.DigestQOP) != "" {
				ch.QOP = input.DigestQOP
			}
			_, _ = io.Copy(io.Discard, resp.Body)
			resp.Body.Close()

			cnonce := newCnonce()
			auth := buildDigestAuthorization(
				input.DigestUser,
				input.DigestPass,
				method,
				digestRequestURI(req),
				bodyBytes,
				ch,
				1,
				cnonce,
			)
			req2 := req.Clone(req.Context())
			if len(bodyBytes) > 0 && method != http.MethodGet && method != http.MethodHead {
				req2.Body = io.NopCloser(bytes.NewReader(bodyBytes))
				req2.ContentLength = int64(len(bodyBytes))
				req2.GetBody = func() (io.ReadCloser, error) {
					return io.NopCloser(bytes.NewReader(bodyBytes)), nil
				}
			}
			req2.Header.Set("Authorization", auth)
			req2 = attachTrace(req2)
			resp, err = client.Do(req2)
			if err != nil {
				timing.TotalMs = restMsSince(start)
				if !capturedByProxy {
					s.injectRestHTTPCapture(req2, input.Headers, bodyBytes, nil, nil, start, err)
				}
				return RestHTTPOutput{
					DurationMs:  timing.TotalMs,
					Timing:      timing,
					Error:       err.Error(),
					ScriptError: strings.Join(scriptErrs, "\n"),
					ScriptLogs:  scriptLogs,
					Warning:     warning,
				}
			}
			req = req2
		}
	}
	defer resp.Body.Close()

	eventStream := strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream")
	if eventStream {
		timeout.Stop()
	}
	var rawBody []byte
	if eventStream {
		rawBody, err = s.readSSE(streamID, resp.Body)
	} else {
		rawBody, err = io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	}
	receiveEnd := time.Now()
	traceMu.Lock()
	if !firstByte.IsZero() {
		timing.ReceiveMs = float64(receiveEnd.Sub(firstByte).Microseconds()) / 1000.0
	}
	traceMu.Unlock()
	if err != nil {
		timing.TotalMs = restMsSince(start)
		if !capturedByProxy {
			s.injectRestHTTPCapture(req, input.Headers, bodyBytes, resp, nil, start, err)
		}
		return RestHTTPOutput{
			StatusCode:  resp.StatusCode,
			StatusText:  resp.Status,
			DurationMs:  timing.TotalMs,
			Timing:      timing,
			Error:       err.Error(),
			ScriptError: strings.Join(scriptErrs, "\n"),
			ScriptLogs:  scriptLogs,
			Warning:     warning,
		}
	}

	if input.ScriptEnabled && strings.TrimSpace(input.Script) != "" {
		nextBody, logs, err := rules.ApplyRestScriptLogs("response", req, resp, rawBody, input.Script)
		scriptLogs = append(scriptLogs, logs...)
		if err != nil {
			scriptErrs = append(scriptErrs, "onResponse: "+err.Error())
		} else {
			rawBody = nextBody
		}
	}

	ct := resp.Header.Get("Content-Type")
	ce := resp.Header.Get("Content-Encoding")
	text, hexDump, isBin := proxy.DecodeBodyForInspect(rawBody, ce, ct)
	headers := make([]model.HeaderEntry, 0, len(resp.Header))
	for k, vals := range resp.Header {
		for _, v := range vals {
			headers = append(headers, model.HeaderEntry{Key: k, Value: v})
		}
	}

	protoOut := resp.Proto
	if strings.EqualFold(proto, "HTTP/3") || strings.EqualFold(proto, "HTTP3") {
		protoOut = "HTTP/3"
	}

	timing.TotalMs = restMsSince(start)
	if !capturedByProxy {
		s.injectRestHTTPCapture(req, input.Headers, bodyBytes, resp, rawBody, start, nil)
	}
	return RestHTTPOutput{
		StatusCode:  resp.StatusCode,
		StatusText:  fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode)),
		Protocol:    protoOut,
		DurationMs:  timing.TotalMs,
		SizeBytes:   int64(len(rawBody)),
		Headers:     headers,
		BodyText:    text,
		BodyHex:     hexDump,
		IsBinary:    isBin,
		ContentType: ct,
		Timing:      timing,
		ScriptError: strings.Join(scriptErrs, "\n"),
		ScriptLogs:  scriptLogs,
		Warning:     warning,
	}
}

func (s *RestService) readSSE(streamID string, body io.Reader) ([]byte, error) {
	var buf bytes.Buffer
	tmp := make([]byte, 4096)
	for {
		n, err := body.Read(tmp)
		if n > 0 {
			_, _ = buf.Write(tmp[:n])
			if s.bus != nil && streamID != "" {
				s.bus.Emit("rest:sse", map[string]any{
					"id":    streamID,
					"chunk": string(tmp[:n]),
					"done":  false,
				})
			}
		}
		if err == io.EOF {
			if s.bus != nil && streamID != "" {
				s.bus.Emit("rest:sse", map[string]any{"id": streamID, "chunk": "", "done": true})
			}
			return buf.Bytes(), nil
		}
		if err != nil {
			return buf.Bytes(), err
		}
	}
}

func (s *RestService) injectRestHTTPCapture(
	req *http.Request,
	reqHeaders []model.HeaderEntry,
	reqBody []byte,
	resp *http.Response,
	respBody []byte,
	start time.Time,
	reqErr error,
) {
	if s.capMgr == nil || req == nil || req.URL == nil {
		return
	}
	id, seq, gen := s.capMgr.NextIDWithGen()
	u := req.URL
	host := u.Hostname()
	port := u.Port()
	scheme := u.Scheme
	if port == "" {
		if scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	path := u.EscapedPath()
	if path == "" {
		path = "/"
	}
	now := time.Now()
	totalMs := float64(now.Sub(start).Microseconds()) / 1000.0

	reqCT := ""
	for _, h := range reqHeaders {
		if strings.EqualFold(h.Key, "Content-Type") && !h.Disabled {
			reqCT = h.Value
			break
		}
	}
	reqText, reqHex, reqBin := proxy.DecodeBodyForInspect(reqBody, "", reqCT)

	rec := &model.TrafficRecord{
		ID:             id,
		Sequence:       seq,
		ClearGen:       gen,
		Method:         req.Method,
		Scheme:         scheme,
		Host:           host,
		Port:           port,
		Path:           path,
		RawQuery:       u.RawQuery,
		URL:            u.String(),
		Protocol:       "HTTP/1.1",
		State:          model.StateCompleted,
		ReqHeaders:     append([]model.HeaderEntry(nil), reqHeaders...),
		ReqBody:        append([]byte(nil), reqBody...),
		ReqBodyText:    reqText,
		ReqBodyHex:     reqHex,
		ReqBodySize:    int64(len(reqBody)),
		ReqIsBinary:    reqBin,
		ReqContentType: reqCT,
		Source:         "rest",
		Device:         "本机",
		Timing: model.TimingInfo{
			StartMs:     start.UnixMilli(),
			TotalMs:     totalMs,
			ReqStartUs:  start.UnixMicro(),
			ReqEndUs:    start.UnixMicro(),
			RespStartUs: now.UnixMicro(),
			RespEndUs:   now.UnixMicro(),
		},
		CreatedAt: start,
		UpdatedAt: now,
	}
	self := procinfo.Self()
	rec.AppName = self.AppName
	rec.AppID = self.AppID
	rec.AppPath = self.AppPath
	rec.AppIcon = self.AppIcon
	rec.PID = self.PID

	if reqErr != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = reqErr.Error()
		rec.MediaCategory = model.MediaUnknown
	} else if resp != nil {
		rec.StatusCode = resp.StatusCode
		rec.StatusText = resp.Status
		rec.Protocol = resp.Proto
		respCT := resp.Header.Get("Content-Type")
		respCE := resp.Header.Get("Content-Encoding")
		respText, respHex, respBin := proxy.DecodeBodyForInspect(respBody, respCE, respCT)
		rec.ContentType = respCT
		rec.MediaCategory = model.ClassifyMediaCategory(respCT, resp.Proto, path)
		rec.RespHeaders = headerMapToEntries(resp.Header)
		rec.RespBody = append([]byte(nil), respBody...)
		rec.RespBodyText = respText
		rec.RespBodyHex = respHex
		rec.RespBodySize = int64(len(respBody))
		rec.RespIsBinary = respBin
	}
	s.capMgr.ForceUpsert(rec)
}

func restMsSince(t time.Time) float64 {
	if t.IsZero() {
		return 0
	}
	return float64(time.Since(t).Microseconds()) / 1000.0
}

func applyProxy(tr *http.Transport, input RestHTTPInput, s *RestService) {
	proxyMode := strings.ToLower(strings.TrimSpace(input.ProxyMode))
	if proxyMode == "" {
		if input.UseProxy {
			proxyMode = "debug"
		} else {
			proxyMode = "none"
		}
	}
	switch proxyMode {
	case "debug":
		if s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
			if pURL := localProxyURL(s.proxySrv.Addr()); pURL != nil {
				tr.Proxy = http.ProxyURL(pURL)
			}
		}
	case "system":
		tr.Proxy = http.ProxyFromEnvironment
	default:
		tr.Proxy = nil
	}
}
