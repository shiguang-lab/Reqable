package service

import (
	"context"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/platform/procinfo"
	"github.com/coder/websocket"
)

// RestWSConnectInput opens a managed WebSocket from a REST/Socket tab.
type RestWSConnectInput struct {
	TabID            string              `json:"tabId"`
	URL              string              `json:"url"`
	Headers          []model.HeaderEntry `json:"headers"`
	ProxyMode        string              `json:"proxyMode,omitempty"` // none|debug|system
	SSLVerify        *bool               `json:"sslVerify,omitempty"`
	PingIntervalSec  int                 `json:"pingIntervalSec,omitempty"`
	FollowDebug      bool                `json:"followDebug,omitempty"`
	AskableIDEnabled bool                `json:"askableIdEnabled,omitempty"`
}

// RestWSResult is a simple ack / error payload for connect/send/close.
type RestWSResult struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
	State string `json:"state,omitempty"` // connecting|open|closed
}

// RestWSSendInput sends a text or binary frame on an open connection.
type RestWSSendInput struct {
	TabID    string `json:"tabId"`
	DataType string `json:"dataType"` // text|json|binary
	Payload  string `json:"payload"`  // raw text, or hex for binary
}

type restWSConn struct {
	mu        sync.Mutex
	ctx       context.Context
	conn      *websocket.Conn
	cancel    context.CancelFunc
	captureID string
	start     time.Time
	frameSeq  atomic.Int64
}

// ConnectWS dials a WebSocket with optional handshake headers, proxy, TLS, and ping.
func (s *RestService) ConnectWS(input RestWSConnectInput) RestWSResult {
	tabID := strings.TrimSpace(input.TabID)
	rawURL := strings.TrimSpace(input.URL)
	if tabID == "" {
		return RestWSResult{Error: "missing tabId"}
	}
	if rawURL == "" {
		return RestWSResult{Error: "请输入 WebSocket URL"}
	}

	s.DisconnectWS(tabID)
	if s.entitlement != nil {
		s.wsMu.Lock()
		active := len(s.wsConns)
		s.wsMu.Unlock()
		if err := s.entitlement.CheckQuota(entitlement.QuotaWSConcurrent, active+1); err != nil {
			return RestWSResult{Error: err.Error()}
		}
	}

	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	tlsCfg := &tls.Config{InsecureSkipVerify: !sslVerify}
	tr := &http.Transport{
		TLSClientConfig:   tlsCfg,
		ForceAttemptHTTP2: true,
	}

	proxyMode := strings.ToLower(strings.TrimSpace(input.ProxyMode))
	if proxyMode == "" {
		if input.FollowDebug {
			proxyMode = "debug"
		} else {
			proxyMode = "none"
		}
	} else if !input.FollowDebug && proxyMode == "debug" {
		proxyMode = "none"
	}
	viaDebugProxy := proxyMode == "debug" &&
		s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != ""
	applyProxy(tr, RestHTTPInput{ProxyMode: proxyMode, UseProxy: viaDebugProxy}, s)

	hdr := http.Header{}
	reqHeaders := make([]model.HeaderEntry, 0, len(input.Headers)+1)
	hasAskable := false
	for _, h := range input.Headers {
		if h.Disabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		key := strings.TrimSpace(h.Key)
		hdr.Add(key, h.Value)
		reqHeaders = append(reqHeaders, model.HeaderEntry{Key: key, Value: h.Value})
		lk := strings.ToLower(key)
		if lk == "askable-id" {
			hasAskable = true
		}
	}
	if input.AskableIDEnabled && !hasAskable {
		askableID := fmt.Sprintf("askable-%d", time.Now().UnixNano())
		hdr.Set("Askable-Id", askableID)
		reqHeaders = append(reqHeaders, model.HeaderEntry{Key: "Askable-Id", Value: askableID})
	}

	client := &http.Client{
		Transport: tr,
		Timeout:   30 * time.Second,
	}

	ctx, cancel := context.WithCancel(context.Background())
	s.emitWSState(tabID, "connecting", "")

	start := time.Now()
	conn, _, err := websocket.Dial(ctx, rawURL, &websocket.DialOptions{
		HTTPClient: client,
		HTTPHeader: hdr,
	})
	if err != nil {
		cancel()
		s.emitWSState(tabID, "closed", err.Error())
		if !viaDebugProxy {
			s.injectWSCaptureFailed(rawURL, reqHeaders, start, err)
		}
		return RestWSResult{Error: err.Error(), State: "closed"}
	}
	conn.SetReadLimit(16 << 20)

	session := &restWSConn{ctx: ctx, conn: conn, cancel: cancel, start: start}
	if !viaDebugProxy {
		session.captureID = s.injectWSCaptureOpen(rawURL, reqHeaders, start)
	}

	s.wsMu.Lock()
	s.wsConns[tabID] = session
	s.wsMu.Unlock()

	s.emitWSState(tabID, "open", "")
	go s.readWSLoop(tabID, session)
	if input.PingIntervalSec > 0 {
		go s.pingWSLoop(tabID, session, time.Duration(input.PingIntervalSec)*time.Second)
	}
	return RestWSResult{OK: true, State: "open"}
}

// DisconnectWS closes a managed WebSocket for the tab.
func (s *RestService) DisconnectWS(tabID string) RestWSResult {
	tabID = strings.TrimSpace(tabID)
	s.wsMu.Lock()
	session := s.wsConns[tabID]
	delete(s.wsConns, tabID)
	s.wsMu.Unlock()
	if session == nil {
		return RestWSResult{OK: true, State: "closed"}
	}
	session.cancel()
	_ = session.conn.Close(websocket.StatusNormalClosure, "")
	s.finalizeWSCapture(session, "")
	s.emitWSState(tabID, "closed", "")
	return RestWSResult{OK: true, State: "closed"}
}

// WSState returns whether the tab currently has an open WebSocket.
func (s *RestService) WSState(tabID string) RestWSResult {
	tabID = strings.TrimSpace(tabID)
	s.wsMu.Lock()
	_, ok := s.wsConns[tabID]
	s.wsMu.Unlock()
	if ok {
		return RestWSResult{OK: true, State: "open"}
	}
	return RestWSResult{OK: true, State: "closed"}
}

// SendWS writes a text or binary frame.
func (s *RestService) SendWS(input RestWSSendInput) RestWSResult {
	tabID := strings.TrimSpace(input.TabID)
	s.wsMu.Lock()
	session := s.wsConns[tabID]
	s.wsMu.Unlock()
	if session == nil {
		return RestWSResult{Error: "请先连接 WebSocket", State: "closed"}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	dataType := strings.ToLower(strings.TrimSpace(input.DataType))
	var (
		msgType websocket.MessageType
		payload []byte
		display string
		isBin   bool
	)
	switch dataType {
	case "binary":
		isBin = true
		msgType = websocket.MessageBinary
		raw := strings.TrimSpace(input.Payload)
		var cleaned strings.Builder
		for _, r := range raw {
			if r == ' ' || r == '\t' || r == '\n' || r == '\r' || r == ':' || r == '-' {
				continue
			}
			if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F') {
				cleaned.WriteRune(r)
				continue
			}
			return RestWSResult{Error: fmt.Sprintf("无效的 hex 字符: %q", r)}
		}
		hexStr := cleaned.String()
		if hexStr == "" {
			return RestWSResult{Error: "二进制内容为空（需要 hex）"}
		}
		if len(hexStr)%2 == 1 {
			hexStr = "0" + hexStr
		}
		decoded, err := hex.DecodeString(hexStr)
		if err != nil {
			return RestWSResult{Error: "无效的 hex: " + err.Error()}
		}
		payload = decoded
		display = hex.EncodeToString(decoded)
	default: // text / json
		msgType = websocket.MessageText
		payload = []byte(input.Payload)
		display = input.Payload
	}

	if err := session.conn.Write(ctx, msgType, payload); err != nil {
		return RestWSResult{Error: err.Error()}
	}
	s.emitWSMessage(tabID, "out", display, isBin)
	s.appendWSCaptureFrame(session, "send", isBin, payload, display)
	return RestWSResult{OK: true, State: "open"}
}

func (s *RestService) readWSLoop(tabID string, session *restWSConn) {
	defer func() {
		s.wsMu.Lock()
		removed := false
		if cur := s.wsConns[tabID]; cur == session {
			delete(s.wsConns, tabID)
			removed = true
		}
		s.wsMu.Unlock()
		session.cancel()
		_ = session.conn.Close(websocket.StatusNormalClosure, "")
		s.finalizeWSCapture(session, "")
		// DisconnectWS already emitted closed when it removed the session.
		if removed {
			s.emitWSState(tabID, "closed", "")
		}
	}()

	for {
		msgType, data, err := session.conn.Read(context.Background())
		if err != nil {
			return
		}
		isBin := msgType == websocket.MessageBinary
		var display string
		if isBin {
			display = hex.EncodeToString(data)
		} else {
			display = string(data)
		}
		s.emitWSMessage(tabID, "in", display, isBin)
		s.appendWSCaptureFrame(session, "recv", isBin, data, display)
	}
}

func (s *RestService) pingWSLoop(tabID string, session *restWSConn, every time.Duration) {
	if every <= 0 {
		return
	}
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		select {
		case <-session.ctx.Done():
			return
		case <-ticker.C:
			s.wsMu.Lock()
			cur := s.wsConns[tabID]
			s.wsMu.Unlock()
			if cur != session {
				return
			}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			err := session.conn.Ping(ctx)
			cancel()
			if err != nil {
				s.emitWSMessage(tabID, "sys", "Ping 失败，断开连接: "+err.Error(), false)
				s.DisconnectWS(tabID)
				return
			}
		}
	}
}

func (s *RestService) emitWSState(tabID, state, errMsg string) {
	if s.bus == nil {
		return
	}
	s.bus.Emit("ws:state", map[string]any{
		"tabId": tabID,
		"state": state,
		"error": errMsg,
		"at":    time.Now().UnixMilli(),
	})
}

func (s *RestService) emitWSMessage(tabID, dir, text string, isBinary bool) {
	if s.bus == nil {
		return
	}
	s.bus.Emit("ws:message", map[string]any{
		"tabId":    tabID,
		"dir":      dir,
		"text":     text,
		"isBinary": isBinary,
		"at":       time.Now().UnixMilli(),
	})
}

func (s *RestService) injectWSCaptureOpen(rawURL string, headers []model.HeaderEntry, start time.Time) string {
	if s.capMgr == nil {
		return ""
	}
	u, err := url.Parse(rawURL)
	if err != nil || u == nil {
		return ""
	}
	id, seq, gen := s.capMgr.NextIDWithGen()
	scheme := strings.ToLower(u.Scheme)
	if scheme == "http" {
		scheme = "ws"
	} else if scheme == "https" {
		scheme = "wss"
	}
	if scheme == "" {
		scheme = "ws"
	}
	host := u.Hostname()
	port := u.Port()
	if port == "" {
		if scheme == "wss" {
			port = "443"
		} else {
			port = "80"
		}
	}
	path := u.EscapedPath()
	if path == "" {
		path = "/"
	}
	display := *u
	display.Scheme = scheme

	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		ClearGen:      gen,
		Method:        http.MethodGet,
		Scheme:        scheme,
		Host:          host,
		Port:          port,
		Path:          path,
		RawQuery:      u.RawQuery,
		URL:           display.String(),
		Protocol:      "WebSocket",
		StatusCode:    101,
		StatusText:    "Switching Protocols",
		State:         model.StateReceiving,
		MediaCategory: model.MediaWebSocket,
		ReqHeaders:    append([]model.HeaderEntry(nil), headers...),
		Streaming:     true,
		Source:        "rest",
		Device:        "本机",
		Timing:        model.TimingInfo{StartMs: start.UnixMilli()},
		CreatedAt:     start,
		UpdatedAt:     time.Now(),
	}
	self := procinfo.Self()
	rec.AppName = self.AppName
	rec.AppID = self.AppID
	rec.AppPath = self.AppPath
	rec.AppIcon = self.AppIcon
	rec.PID = self.PID
	s.capMgr.ForceUpsert(rec)
	return id
}

func (s *RestService) injectWSCaptureFailed(rawURL string, headers []model.HeaderEntry, start time.Time, dialErr error) {
	if s.capMgr == nil {
		return
	}
	u, err := url.Parse(rawURL)
	if err != nil || u == nil {
		return
	}
	id, seq, gen := s.capMgr.NextIDWithGen()
	scheme := strings.ToLower(u.Scheme)
	if scheme == "http" {
		scheme = "ws"
	} else if scheme == "https" {
		scheme = "wss"
	}
	if scheme == "" {
		scheme = "ws"
	}
	host := u.Hostname()
	port := u.Port()
	if port == "" {
		if scheme == "wss" {
			port = "443"
		} else {
			port = "80"
		}
	}
	path := u.EscapedPath()
	if path == "" {
		path = "/"
	}
	display := *u
	display.Scheme = scheme
	now := time.Now()
	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		ClearGen:      gen,
		Method:        http.MethodGet,
		Scheme:        scheme,
		Host:          host,
		Port:          port,
		Path:          path,
		RawQuery:      u.RawQuery,
		URL:           display.String(),
		Protocol:      "WebSocket",
		State:         model.StateFailed,
		ErrorMessage:  dialErr.Error(),
		MediaCategory: model.MediaWebSocket,
		ReqHeaders:    append([]model.HeaderEntry(nil), headers...),
		Source:        "rest",
		Device:        "本机",
		Timing: model.TimingInfo{
			StartMs: start.UnixMilli(),
			TotalMs: float64(now.Sub(start).Microseconds()) / 1000.0,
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
	s.capMgr.ForceUpsert(rec)
}

func (s *RestService) appendWSCaptureFrame(session *restWSConn, direction string, isBin bool, payload []byte, display string) {
	if session == nil || s.capMgr == nil {
		return
	}
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.captureID == "" {
		return
	}
	rec, ok := s.capMgr.GetByID(session.captureID)
	if !ok || rec == nil {
		return
	}
	opcode := "text"
	payloadText := display
	payloadHex := ""
	if isBin {
		opcode = "binary"
		payloadText = ""
		if len(payload) > 1024 {
			payloadHex = hex.EncodeToString(payload[:1024])
		} else {
			payloadHex = hex.EncodeToString(payload)
		}
	}
	frame := model.WSFrame{
		Seq:         session.frameSeq.Add(1),
		Direction:   direction,
		Opcode:      opcode,
		PayloadText: payloadText,
		PayloadHex:  payloadHex,
		Size:        len(payload),
		TimestampMs: time.Now().UnixMilli(),
	}
	if len(rec.WSFrames) < 500 {
		rec.WSFrames = append(rec.WSFrames, frame)
	}
	if direction == "send" {
		rec.ReqBodySize += int64(len(payload))
	} else {
		rec.RespBodySize += int64(len(payload))
	}
	rec.State = model.StateReceiving
	rec.Streaming = true
	rec.Timing.TotalMs = float64(time.Since(session.start).Microseconds()) / 1000.0
	rec.UpdatedAt = time.Now()
	s.capMgr.ForceUpsert(rec)
}

func (s *RestService) finalizeWSCapture(session *restWSConn, errMsg string) {
	if session == nil || s.capMgr == nil {
		return
	}
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.captureID == "" {
		return
	}
	captureID := session.captureID
	session.captureID = ""
	rec, ok := s.capMgr.GetByID(captureID)
	if !ok || rec == nil {
		return
	}
	now := time.Now()
	rec.Streaming = false
	rec.Timing.TotalMs = float64(now.Sub(session.start).Microseconds()) / 1000.0
	rec.UpdatedAt = now
	if errMsg != "" {
		rec.State = model.StateFailed
		rec.ErrorMessage = errMsg
	} else if rec.State != model.StateFailed {
		rec.State = model.StateCompleted
	}
	s.capMgr.ForceUpsert(rec)
}
