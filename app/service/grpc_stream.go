package service

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/model"
	"golang.org/x/net/http2"
)

// GrpcStreamStartInput opens an interactive client/bidi gRPC stream.
type GrpcStreamStartInput struct {
	TabID         string              `json:"tabId"`
	URL           string              `json:"url"`
	Method        string              `json:"method"`
	Headers       []model.HeaderEntry `json:"headers,omitempty"`
	ProxyMode     string              `json:"proxyMode,omitempty"`
	SSLVerify     *bool               `json:"sslVerify,omitempty"`
	FollowDebug   bool                `json:"followDebug,omitempty"`
	BytesBase64   *bool               `json:"bytesBase64,omitempty"`
	ProtoSource   string              `json:"protoSource,omitempty"`
	ProtoPath     string              `json:"protoPath,omitempty"`
	ImportPaths   []string            `json:"importPaths,omitempty"`
	ScriptEnabled bool                `json:"scriptEnabled,omitempty"`
	Script        string              `json:"script,omitempty"`
	InitialBody   string              `json:"initialBody,omitempty"`
}

// GrpcStreamResult is an ack for stream start/send/close.
type GrpcStreamResult struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
	State string `json:"state,omitempty"` // connecting|open|closed
}

// GrpcStreamSendInput writes one JSON message on an open stream.
type GrpcStreamSendInput struct {
	TabID   string `json:"tabId"`
	Payload string `json:"payload"`
}

type restGrpcStream struct {
	tabID     string
	ctx       context.Context
	cancel    context.CancelFunc
	pw        *io.PipeWriter
	tr        *http2.Transport
	md        grpcMethodDesc
	bytesB64  bool
	target    grpcTarget
	path      string
	headers   []model.HeaderEntry
	script    GrpcInvokeInput
	start     time.Time
	mu        sync.Mutex
	writeMu   sync.Mutex
	reqMsgs   []string
	respMsgs  []string
	closed    bool
	halfClose bool
}

// StartGrpcStream opens an interactive gRPC call (client or bidi streaming).
func (s *RestService) StartGrpcStream(input GrpcStreamStartInput) GrpcStreamResult {
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureGrpcStream); err != nil {
			return GrpcStreamResult{Error: err.Error()}
		}
	}
	tabID := strings.TrimSpace(input.TabID)
	method := strings.TrimSpace(input.Method)
	if tabID == "" {
		return GrpcStreamResult{Error: "missing tabId"}
	}
	if method == "" {
		return GrpcStreamResult{Error: "未选择方法"}
	}
	target, err := parseGrpcTarget(input.URL)
	if err != nil {
		return GrpcStreamResult{Error: err.Error()}
	}
	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	bytesB64 := true
	if input.BytesBase64 != nil {
		bytesB64 = *input.BytesBase64
	}
	proxyMode := effectiveGrpcProxyMode(input.FollowDebug, input.ProxyMode)

	_ = s.StopGrpcStream(tabID)
	s.emitGrpcState(tabID, "connecting", "")

	ctx, cancel := context.WithCancel(context.Background())
	inv := GrpcInvokeInput{
		URL:           input.URL,
		Method:        method,
		Headers:       input.Headers,
		ProxyMode:     proxyMode,
		SSLVerify:     input.SSLVerify,
		FollowDebug:   input.FollowDebug,
		BytesBase64:   input.BytesBase64,
		ProtoSource:   input.ProtoSource,
		ProtoPath:     input.ProtoPath,
		ImportPaths:   input.ImportPaths,
		ScriptEnabled: input.ScriptEnabled,
		Script:        input.Script,
	}
	md, _, err := s.resolveGrpcMethod(ctx, target, proxyMode, sslVerify, inv)
	if err != nil {
		cancel()
		s.emitGrpcState(tabID, "closed", err.Error())
		return GrpcStreamResult{Error: err.Error(), State: "closed"}
	}
	if !md.ClientStreaming {
		cancel()
		s.emitGrpcState(tabID, "closed", "该方法不是客户端流，请直接调用")
		return GrpcStreamResult{Error: "该方法不是客户端流，请直接调用", State: "closed"}
	}

	path := "/" + strings.TrimPrefix(method, "/")
	headers := append([]model.HeaderEntry(nil), input.Headers...)
	bodyText := strings.TrimSpace(input.InitialBody)
	if bodyText == "" {
		bodyText = "{}"
	}
	var scriptErrs []string
	var scriptLogs []model.ScriptLogEntry
	headers, bodyText, scriptErrs, scriptLogs = s.applyGrpcScripts("request", target, path, headers, bodyText, nil, 0, inv)
	for _, log := range scriptLogs {
		s.emitGrpcMessage(tabID, "sys", "脚本: "+log.Message)
	}
	if len(scriptErrs) > 0 {
		s.emitGrpcMessage(tabID, "sys", "脚本: "+strings.Join(scriptErrs, "\n"))
	}

	tr := &http2.Transport{
		AllowHTTP: true,
		DialTLSContext: func(ctx context.Context, network, addr string, _ *tls.Config) (net.Conn, error) {
			raw, err := s.dialGrpc(ctx, addr, proxyMode)
			if err != nil {
				return nil, err
			}
			if !target.useTLS {
				return h2cConn{Conn: raw}, nil
			}
			serverName := target.host
			if net.ParseIP(serverName) != nil {
				serverName = ""
			}
			tc := tls.Client(raw, &tls.Config{
				ServerName:         serverName,
				NextProtos:         []string{http2.NextProtoTLS},
				InsecureSkipVerify: !sslVerify,
			})
			if err := tc.HandshakeContext(ctx); err != nil {
				_ = raw.Close()
				return nil, err
			}
			return tc, nil
		},
	}

	scheme := "http"
	if target.useTLS {
		scheme = "https"
	}
	pr, pw := io.Pipe()
	reqURL := scheme + "://" + target.addr + path
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, pr)
	if err != nil {
		cancel()
		_ = pw.Close()
		tr.CloseIdleConnections()
		s.emitGrpcState(tabID, "closed", err.Error())
		return GrpcStreamResult{Error: err.Error(), State: "closed"}
	}
	req.Header.Set("Content-Type", "application/grpc")
	req.Header.Set("TE", "trailers")
	req.Header.Set("User-Agent", "Askable/1.0")
	for _, h := range headers {
		key := strings.TrimSpace(h.Key)
		if key == "" || h.Disabled {
			continue
		}
		req.Header.Add(strings.ToLower(key), h.Value)
	}

	start := time.Now()
	session := &restGrpcStream{
		tabID:    tabID,
		ctx:      ctx,
		cancel:   cancel,
		pw:       pw,
		tr:       tr,
		md:       md,
		bytesB64: bytesB64,
		target:   target,
		path:     path,
		headers:  headers,
		script:   inv,
		start:    start,
	}

	s.grpcMu.Lock()
	s.grpcStreams[tabID] = session
	s.grpcMu.Unlock()

	done := make(chan roundTripResult, 1)
	go func() {
		resp, rtErr := tr.RoundTrip(req)
		done <- roundTripResult{resp: resp, err: rtErr}
	}()

	// Send initial body as first message when non-empty object/array.
	if strings.TrimSpace(bodyText) != "" && bodyText != "{}" {
		payloads := expandClientStreamPayloads([]string{bodyText})
		for _, p := range payloads {
			if err := session.writeJSON(p); err != nil {
				s.finishGrpcStream(session, nil, err)
				return GrpcStreamResult{Error: err.Error(), State: "closed"}
			}
			s.emitGrpcMessage(tabID, "out", p)
		}
	}

	s.emitGrpcState(tabID, "open", "")

	go s.readGrpcStream(session, done)
	return GrpcStreamResult{OK: true, State: "open"}
}

// SendGrpcStream writes one JSON message on an open interactive stream.
func (s *RestService) SendGrpcStream(input GrpcStreamSendInput) GrpcStreamResult {
	tabID := strings.TrimSpace(input.TabID)
	payload := strings.TrimSpace(input.Payload)
	if tabID == "" {
		return GrpcStreamResult{Error: "missing tabId"}
	}
	if payload == "" {
		payload = "{}"
	}
	s.grpcMu.Lock()
	session := s.grpcStreams[tabID]
	s.grpcMu.Unlock()
	if session == nil {
		return GrpcStreamResult{Error: "流未打开", State: "closed"}
	}
	session.mu.Lock()
	closed := session.closed || session.halfClose
	session.mu.Unlock()
	if closed {
		return GrpcStreamResult{Error: "流已关闭", State: "closed"}
	}
	if err := session.writeJSON(payload); err != nil {
		return GrpcStreamResult{Error: err.Error()}
	}
	s.emitGrpcMessage(tabID, "out", payload)
	return GrpcStreamResult{OK: true, State: "open"}
}

// HalfCloseGrpcStream ends the client request stream (server may still respond).
func (s *RestService) HalfCloseGrpcStream(tabID string) GrpcStreamResult {
	tabID = strings.TrimSpace(tabID)
	s.grpcMu.Lock()
	session := s.grpcStreams[tabID]
	s.grpcMu.Unlock()
	if session == nil {
		return GrpcStreamResult{Error: "流未打开", State: "closed"}
	}
	session.mu.Lock()
	if session.closed {
		session.mu.Unlock()
		return GrpcStreamResult{OK: true, State: "closed"}
	}
	if !session.halfClose {
		session.halfClose = true
		_ = session.pw.Close()
	}
	session.mu.Unlock()
	return GrpcStreamResult{OK: true, State: "open"}
}

// StopGrpcStream cancels an interactive gRPC stream.
func (s *RestService) StopGrpcStream(tabID string) GrpcStreamResult {
	tabID = strings.TrimSpace(tabID)
	s.grpcMu.Lock()
	session := s.grpcStreams[tabID]
	delete(s.grpcStreams, tabID)
	s.grpcMu.Unlock()
	if session == nil {
		return GrpcStreamResult{OK: true, State: "closed"}
	}
	session.mu.Lock()
	already := session.closed
	session.closed = true
	session.mu.Unlock()
	if session.cancel != nil {
		session.cancel()
	}
	_ = session.pw.Close()
	if session.tr != nil {
		session.tr.CloseIdleConnections()
	}
	if !already {
		s.emitGrpcState(tabID, "closed", "")
	}
	return GrpcStreamResult{OK: true, State: "closed"}
}

func (session *restGrpcStream) writeJSON(payload string) error {
	wire, err := encodeGrpcJSON(session.md.Input, payload, session.bytesB64)
	if err != nil {
		return errors.New("请求体无效: " + err.Error())
	}
	session.writeMu.Lock()
	err = writeGRPCFrame(session.pw, wire)
	session.writeMu.Unlock()
	if err != nil {
		return err
	}
	session.mu.Lock()
	session.reqMsgs = append(session.reqMsgs, payload)
	session.mu.Unlock()
	return nil
}

func (s *RestService) readGrpcStream(session *restGrpcStream, done <-chan roundTripResult) {
	tabID := session.tabID
	var res roundTripResult
	select {
	case res = <-done:
	case <-session.ctx.Done():
		s.finishGrpcStream(session, nil, context.Canceled)
		return
	}
	if res.err != nil {
		s.finishGrpcStream(session, nil, res.err)
		return
	}
	resp := res.resp
	if resp == nil {
		s.finishGrpcStream(session, nil, errors.New("empty grpc response"))
		return
	}
	defer resp.Body.Close()

	code := 0
	msg := ""
	if c, ok := grpcStatusOf(resp.Header); ok && c != 0 {
		code = c
		msg = resp.Header.Get("grpc-message")
	}

	for {
		frame, rerr := readGRPCFrame(resp.Body)
		if rerr != nil {
			break
		}
		js, jerr := decodeGrpcJSON(session.md.Output, frame, session.bytesB64)
		if jerr != nil {
			js = string(frame)
		}
		session.mu.Lock()
		session.respMsgs = append(session.respMsgs, js)
		session.mu.Unlock()
		s.emitGrpcMessage(tabID, "in", js)
		if !session.md.ServerStreaming {
			// still drain for trailers on unary response of client-stream methods
		}
	}

	if resp.Trailer != nil {
		if c, ok := grpcStatusOf(resp.Trailer); ok {
			code = c
			if m := resp.Trailer.Get("grpc-message"); m != "" {
				msg = m
			}
		}
	}
	if code == 0 {
		if c, ok := grpcStatusOf(resp.Header); ok {
			code = c
			if msg == "" {
				msg = resp.Header.Get("grpc-message")
			}
		}
	}
	var callErr error
	if code != 0 {
		callErr = &reflectionStatusError{code: code, msg: msg}
	}
	s.finishGrpcStream(session, &grpcStreamEnd{code: code, msg: msg, err: callErr}, callErr)
}

type grpcStreamEnd struct {
	code int
	msg  string
	err  error
}

func (s *RestService) finishGrpcStream(session *restGrpcStream, end *grpcStreamEnd, callErr error) {
	if session == nil {
		return
	}
	session.mu.Lock()
	if session.closed {
		session.mu.Unlock()
		return
	}
	session.closed = true
	reqText := strings.Join(session.reqMsgs, "\n")
	respText := strings.Join(session.respMsgs, "\n")
	tabID := session.tabID
	target := session.target
	path := session.path
	headers := append([]model.HeaderEntry(nil), session.headers...)
	start := session.start
	session.mu.Unlock()

	s.grpcMu.Lock()
	if cur := s.grpcStreams[tabID]; cur == session {
		delete(s.grpcStreams, tabID)
	}
	s.grpcMu.Unlock()

	code := 0
	msg := ""
	if end != nil {
		code = end.code
		msg = end.msg
		if callErr == nil {
			callErr = end.err
		}
	}
	if session.script.ScriptEnabled && strings.TrimSpace(session.script.Script) != "" {
		_, nextBody, moreErrs, moreLogs := s.applyGrpcScripts("response", target, path, headers, respText, nil, code, session.script)
		for _, log := range moreLogs {
			s.emitGrpcMessage(tabID, "sys", "脚本: "+log.Message)
		}
		if len(moreErrs) > 0 {
			s.emitGrpcMessage(tabID, "sys", "脚本: "+strings.Join(moreErrs, "\n"))
		}
		if nextBody != "" {
			respText = nextBody
		}
	}
	s.injectGrpcCapture(target, path, headers, reqText, respText, code, msg, start, callErr)
	errText := ""
	if callErr != nil {
		errText = callErr.Error()
	}
	if code != 0 || msg != "" {
		statusLine := "gRPC status " + strconv.Itoa(code)
		if msg != "" {
			statusLine += ": " + msg
		}
		s.emitGrpcMessage(tabID, "sys", statusLine)
	}
	if session.cancel != nil {
		session.cancel()
	}
	_ = session.pw.Close()
	if session.tr != nil {
		session.tr.CloseIdleConnections()
	}
	s.emitGrpcState(tabID, "closed", errText)
}

func (s *RestService) emitGrpcState(tabID, state, errMsg string) {
	if s.bus == nil {
		return
	}
	payload := map[string]any{"tabId": tabID, "state": state}
	if errMsg != "" {
		payload["error"] = errMsg
	}
	s.bus.Emit("grpc:state", payload)
}

func (s *RestService) emitGrpcMessage(tabID, dir, text string) {
	if s.bus == nil {
		return
	}
	s.bus.Emit("grpc:message", map[string]any{
		"tabId": tabID,
		"dir":   dir,
		"text":  text,
	})
}
