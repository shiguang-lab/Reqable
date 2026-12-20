package model

import (
	"encoding/json"
	"net"
	"strings"
	"time"
)

// CaptureState represents the lifecycle state of a captured traffic record.
type CaptureState string

const (
	StateConnecting CaptureState = "connecting"
	StateSending    CaptureState = "sending"
	StateReceiving  CaptureState = "receiving"
	StatePaused     CaptureState = "paused"
	StateCompleted  CaptureState = "completed"
	StateFailed     CaptureState = "failed"
	StateAborted    CaptureState = "aborted"
)

// MediaCategory classifies traffic payloads for quick filter chips and icons.
type MediaCategory string

const (
	MediaUnknown   MediaCategory = "unknown"
	MediaJSON      MediaCategory = "json"
	MediaXML       MediaCategory = "xml"
	MediaText      MediaCategory = "text"
	MediaHTML      MediaCategory = "html"
	MediaJS        MediaCategory = "js"
	MediaCSS       MediaCategory = "css"
	MediaImage     MediaCategory = "image"
	MediaMedia     MediaCategory = "media"
	MediaBinary    MediaCategory = "binary"
	MediaWebSocket MediaCategory = "websocket"
	MediaGRPC      MediaCategory = "grpc"
)

// HeaderEntry represents a single HTTP header key-value pair.
type HeaderEntry struct {
	Key      string `json:"key"`
	Value    string `json:"value"`
	Disabled bool   `json:"disabled,omitempty"`
	Internal bool   `json:"internal,omitempty"`
}

// QueryEntry represents a URL query parameter.
type QueryEntry struct {
	Key      string `json:"key"`
	Value    string `json:"value"`
	Disabled bool   `json:"disabled,omitempty"`
}

// TimingInfo holds millisecond-resolution timing segments and microsecond lifecycle timestamps.
type TimingInfo struct {
	StartMs     int64   `json:"startMs"`
	DNSMs       float64 `json:"dnsMs"`
	ConnectMs   float64 `json:"connectMs"`
	TLSMs       float64 `json:"tlsMs"`
	SendMs      float64 `json:"sendMs"`
	WaitMs      float64 `json:"waitMs"`
	ReceiveMs   float64 `json:"receiveMs"`
	TotalMs     float64 `json:"totalMs"`
	ReqStartUs  int64   `json:"reqStartUs,omitempty"`
	ReqEndUs    int64   `json:"reqEndUs,omitempty"`
	RespStartUs int64   `json:"respStartUs,omitempty"`
	RespEndUs   int64   `json:"respEndUs,omitempty"`
}

// ConnectionInfo holds frontend (client->proxy) and backend (proxy->upstream) socket metadata.
type ConnectionInfo struct {
	ID                 int64  `json:"id,omitempty"`
	ConnectedAtUs      int64  `json:"connectedAtUs,omitempty"`
	FrontendClientAddr string `json:"frontendClientAddr,omitempty"`
	FrontendServerAddr string `json:"frontendServerAddr,omitempty"`
	BackendClientAddr  string `json:"backendClientAddr,omitempty"`
	BackendServerAddr  string `json:"backendServerAddr,omitempty"`
}

// CertNameInfo holds X.509 Subject or Issuer distinguished name fields.
type CertNameInfo struct {
	CommonName         string `json:"commonName,omitempty"`
	Country            string `json:"country,omitempty"`
	Province           string `json:"province,omitempty"`
	Locality           string `json:"locality,omitempty"`
	Organization       string `json:"organization,omitempty"`
	OrganizationalUnit string `json:"organizationalUnit,omitempty"`
}

// ServerCertInfo holds upstream leaf X.509 certificate metadata for HTTPS/WSS traffic.
type ServerCertInfo struct {
	Subject            CertNameInfo `json:"subject"`
	Issuer             CertNameInfo `json:"issuer"`
	Version            int          `json:"version,omitempty"`
	SignatureAlgorithm string       `json:"signatureAlgorithm,omitempty"`
	NotBeforeMs        int64        `json:"notBeforeMs,omitempty"`
	NotAfterMs         int64        `json:"notAfterMs,omitempty"`
	FingerprintSHA1    string       `json:"fingerprintSha1,omitempty"`
	FingerprintSHA256  string       `json:"fingerprintSha256,omitempty"`
	SerialNumber       string       `json:"serialNumber,omitempty"`
	DNSNames           []string     `json:"dnsNames,omitempty"`
	PEM                string       `json:"pem,omitempty"`
}

// TLSInfo holds negotiated TLS metadata for HTTPS traffic.
type TLSInfo struct {
	Version            string          `json:"version,omitempty"`
	CipherSuite        string          `json:"cipherSuite,omitempty"`
	ALPN               string          `json:"alpn,omitempty"`
	ClientALPN         []string        `json:"clientAlpn,omitempty"`
	ClientCipherSuites []string        `json:"clientCipherSuites,omitempty"`
	ServerName         string          `json:"serverName,omitempty"`
	Intercepted        bool            `json:"intercepted"`
	Certificate        *ServerCertInfo `json:"certificate,omitempty"`
}

// MatchedRuleRef records a rewrite or rule match applied to a traffic record.
type MatchedRuleRef struct {
	RuleID     string            `json:"ruleId"`
	RuleName   string            `json:"ruleName"`
	ActionType RewriteActionType `json:"actionType"`
	Stage      string            `json:"stage"` // "request" or "response"
	Summary    string            `json:"summary,omitempty"`
}

// WSFrame records a single WebSocket message frame exchanged over a captured connection.
type WSFrame struct {
	Seq         int64  `json:"seq"`
	Direction   string `json:"direction"` // "send" | "recv"
	Opcode      string `json:"opcode"`    // "text" | "binary" | "ping" | "pong" | "close"
	PayloadText string `json:"payloadText,omitempty"`
	PayloadHex  string `json:"payloadHex,omitempty"`
	Size        int    `json:"size"`
	TimestampMs int64  `json:"timestampMs"`
}

// ColdPayload holds large per-record fields offloaded from RAM to disk.
type ColdPayload struct {
	ReqBody      []byte
	ReqBodyText  string
	ReqBodyHex   string
	RespBodyText string
	RespBodyHex  string
	CertPEM      string
	WSFrames     []WSFrame
}

// DecodedPayload stores non-destructive decoded/decrypted views produced by scripts or codecs
// for UI inspection without altering the actual wire request/response.
type DecodedPayload struct {
	RuleID      string            `json:"ruleId,omitempty"`
	RuleName    string            `json:"ruleName,omitempty"`
	Label       string            `json:"label,omitempty"`
	Queries     []QueryEntry      `json:"queries,omitempty"`
	Headers     []HeaderEntry     `json:"headers,omitempty"`
	BodyText    string            `json:"bodyText,omitempty"`
	BodyHex     string            `json:"bodyHex,omitempty"`
	BodySize    int64             `json:"bodySize,omitempty"`
	IsBinary    bool              `json:"isBinary,omitempty"`
	ContentType string            `json:"contentType,omitempty"`
	Metadata    map[string]string `json:"metadata,omitempty"`
}

// ScriptLogEntry records console output or errors emitted while executing a script on a traffic record.
type ScriptLogEntry struct {
	RuleID      string `json:"ruleId,omitempty"`
	RuleName    string `json:"ruleName,omitempty"`
	Stage       string `json:"stage"` // "request" | "response" | "on_demand"
	Level       string `json:"level"` // "info" | "error"
	Message     string `json:"message"`
	TimestampMs int64  `json:"timestampMs"`
}

// TrafficRecord stores the complete captured HTTP/HTTPS/WS request and response.
type TrafficRecord struct {
	ID             string           `json:"id"`
	Sequence       int64            `json:"sequence"`
	Method         string           `json:"method"`
	Scheme         string           `json:"scheme"`
	Host           string           `json:"host"`
	Port           string           `json:"port"`
	Path           string           `json:"path"`
	RawQuery       string           `json:"rawQuery,omitempty"`
	URL            string           `json:"url"`
	Protocol       string           `json:"protocol"` // HTTP/1.1, h2, WebSocket, gRPC
	RemoteAddr     string           `json:"remoteAddr,omitempty"`
	StatusCode     int              `json:"statusCode"`
	StatusText     string           `json:"statusText,omitempty"`
	State          CaptureState     `json:"state"`
	ErrorMessage   string           `json:"errorMessage,omitempty"`
	AppName        string           `json:"appName"`
	AppID          string           `json:"appId"`
	AppPath        string           `json:"appPath,omitempty"`
	AppIcon        string           `json:"appIcon,omitempty"`
	PID            int              `json:"pid"`
	ClientAddr     string           `json:"clientAddr,omitempty"`
	ContentType    string           `json:"contentType,omitempty"`
	ReqContentType string           `json:"reqContentType,omitempty"`
	MediaCategory  MediaCategory    `json:"mediaCategory"`
	ReqHeaders     []HeaderEntry    `json:"reqHeaders"`
	ReqBody        []byte           `json:"-"`
	ReqBodyText    string           `json:"reqBodyText,omitempty"`
	ReqBodyHex     string           `json:"reqBodyHex,omitempty"`
	ReqBodySize    int64            `json:"reqBodySize"`
	ReqIsBinary    bool             `json:"reqIsBinary"`
	RespHeaders    []HeaderEntry    `json:"respHeaders"`
	RespBody       []byte           `json:"-"`
	RespBodyText   string           `json:"respBodyText,omitempty"`
	RespBodyHex    string           `json:"respBodyHex,omitempty"`
	RespBodySize   int64            `json:"respBodySize"`
	RespIsBinary   bool             `json:"respIsBinary"`
	ReqRaw         string           `json:"reqRaw,omitempty"`
	RespRaw        string           `json:"respRaw,omitempty"`
	Timing         TimingInfo       `json:"timing"`
	Connection     *ConnectionInfo  `json:"connection,omitempty"`
	TLS            *TLSInfo         `json:"tls,omitempty"`
	KeepAlive      bool             `json:"keepAlive"`
	StreamID       string           `json:"streamId,omitempty"`
	ConnectionID   string           `json:"connectionId,omitempty"`
	Source         string           `json:"source,omitempty"`
	Proxy          string           `json:"proxy,omitempty"`
	Device         string           `json:"device,omitempty"`
	Bookmarked     bool             `json:"bookmarked"`
	BookmarkColor  string           `json:"bookmarkColor,omitempty"`
	Favorited      bool             `json:"favorited"`
	Highlight      string           `json:"highlight,omitempty"`
	Note           string           `json:"note,omitempty"`
	MatchedRules   []MatchedRuleRef `json:"matchedRules,omitempty"`
	ReqDecoded     *DecodedPayload  `json:"reqDecoded,omitempty"`
	RespDecoded    *DecodedPayload  `json:"respDecoded,omitempty"`
	ScriptLogs     []ScriptLogEntry `json:"scriptLogs,omitempty"`
	WSFrames       []WSFrame        `json:"wsFrames,omitempty"`
	Streaming      bool             `json:"streaming,omitempty"`
	CreatedAt      time.Time        `json:"createdAt"`
	UpdatedAt      time.Time        `json:"updatedAt"`

	// Internal storage/sync metadata (never serialized to JSON).
	BlobOffset  int64 `json:"-"`
	BlobLength  int64 `json:"-"`
	SyncVersion int64 `json:"-"`
	ClearGen    int64 `json:"-"`
}

// TrafficSummary is the lightweight row payload streamed to the virtualized UI table.
type TrafficSummary struct {
	ID               string            `json:"id"`
	Sequence         int64             `json:"sequence"`
	Method           string            `json:"method"`
	Scheme           string            `json:"scheme"`
	Host             string            `json:"host"`
	Port             string            `json:"port,omitempty"`
	Path             string            `json:"path"`
	URL              string            `json:"url"`
	Protocol         string            `json:"protocol"`
	StatusCode       int               `json:"statusCode"`
	StatusText       string            `json:"statusText,omitempty"`
	State            CaptureState      `json:"state"`
	AppName          string            `json:"appName"`
	AppID            string            `json:"appId"`
	ContentType      string            `json:"contentType,omitempty"`
	MediaCategory    MediaCategory     `json:"mediaCategory"`
	RemoteAddr       string            `json:"remoteAddr,omitempty"`
	ClientAddr       string            `json:"clientAddr,omitempty"`
	StreamID         string            `json:"streamId,omitempty"`
	ConnectionID     string            `json:"connectionId,omitempty"`
	Source           string            `json:"source,omitempty"`
	Proxy            string            `json:"proxy,omitempty"`
	Device           string            `json:"device,omitempty"`
	DurationMs       float64           `json:"durationMs"`
	Timing           TimingInfo        `json:"timing"`
	ReqSize          int64             `json:"reqSize"`
	RespSize         int64             `json:"respSize"`
	TotalSize        int64             `json:"totalSize"`
	Bookmarked       bool              `json:"bookmarked"`
	BookmarkColor    string            `json:"bookmarkColor,omitempty"`
	Favorited        bool              `json:"favorited"`
	Highlight        string            `json:"highlight,omitempty"`
	Note             string            `json:"note,omitempty"`
	HasRewriteHit     bool              `json:"hasRewriteHit"`
	HasRewriteRuleHit bool              `json:"hasRewriteRuleHit,omitempty"`
	HasScriptHit      bool              `json:"hasScriptHit,omitempty"`
	HasDecoded        bool              `json:"hasDecoded,omitempty"`
	HasScriptError   bool              `json:"hasScriptError,omitempty"`
	MatchedRuleNames []string          `json:"matchedRuleNames,omitempty"`
	ReqHeaders       map[string]string `json:"reqHeaders,omitempty"`
	RespHeaders      map[string]string `json:"respHeaders,omitempty"`
	TimestampMs      int64             `json:"timestampMs"`
}

func headersToSummaryMap(entries []HeaderEntry) map[string]string {
	if len(entries) == 0 {
		return nil
	}
	var out map[string]string
	for _, h := range entries {
		if h.Internal || h.Disabled {
			continue
		}
		k := strings.ToLower(strings.TrimSpace(h.Key))
		if k == "" {
			continue
		}
		if out == nil {
			out = make(map[string]string, len(entries))
		}
		if prev, ok := out[k]; ok && prev != "" {
			out[k] = prev + ", " + h.Value
		} else {
			out[k] = h.Value
		}
	}
	return out
}

func clientHostInfo(clientAddr string) (host string, local bool) {
	raw := strings.TrimSpace(clientAddr)
	if raw == "" {
		return "", true
	}
	if h, _, err := net.SplitHostPort(raw); err == nil {
		raw = h
	}
	ip := net.ParseIP(raw)
	if ip != nil && ip.IsLoopback() {
		return raw, true
	}
	if raw == "localhost" {
		return raw, true
	}
	return raw, false
}

// DeviceLabel returns the workbench device name for this record (本机 / remote host).
func (r *TrafficRecord) DeviceLabel() string {
	if r == nil {
		return "本机"
	}
	if strings.TrimSpace(r.Device) != "" {
		return r.Device
	}
	clientHost, isLocal := clientHostInfo(r.ClientAddr)
	if isLocal || clientHost == "" {
		return "本机"
	}
	return clientHost
}

// ToSummary projects a full TrafficRecord into a lightweight TrafficSummary.
func (r *TrafficRecord) ToSummary() TrafficSummary {
	return r.toSummary(true, nil)
}

// ToSummaryWithHeaderKeys projects a TrafficRecord into a TrafficSummary,
// omitting full header maps unless specific "reqHeader:<key>" / "respHeader:<key>" columns are requested.
func (r *TrafficRecord) ToSummaryWithHeaderKeys(headerKeys []string) TrafficSummary {
	return r.toSummary(false, headerKeys)
}

func filterHeadersByKeys(entries []HeaderEntry, wanted map[string]struct{}) map[string]string {
	if len(entries) == 0 || len(wanted) == 0 {
		return nil
	}
	var out map[string]string
	for _, h := range entries {
		if h.Internal || h.Disabled {
			continue
		}
		k := strings.ToLower(strings.TrimSpace(h.Key))
		if k == "" {
			continue
		}
		if _, ok := wanted[k]; !ok {
			continue
		}
		if out == nil {
			out = make(map[string]string, len(wanted))
		}
		if prev, ok := out[k]; ok && prev != "" {
			out[k] = prev + ", " + h.Value
		} else {
			out[k] = h.Value
		}
	}
	return out
}

func (r *TrafficRecord) toSummary(includeAllHeaders bool, headerKeys []string) TrafficSummary {
	ruleNames := make([]string, 0, len(r.MatchedRules))
	seen := make(map[string]struct{}, len(r.MatchedRules))
	hasScriptHit := false
	hasRewriteRuleHit := false
	for _, mr := range r.MatchedRules {
		if strings.HasPrefix(mr.Summary, "Script") || strings.HasPrefix(mr.RuleID, "script_") {
			hasScriptHit = true
		} else {
			hasRewriteRuleHit = true
		}
		if _, ok := seen[mr.RuleName]; !ok {
			seen[mr.RuleName] = struct{}{}
			ruleNames = append(ruleNames, mr.RuleName)
		}
	}
	_, isLocal := clientHostInfo(r.ClientAddr)
	source := r.Source
	if source == "" {
		if isLocal {
			source = "系统代理"
		} else {
			source = "外部设备"
		}
	}
	device := r.DeviceLabel()

	var reqHdrs, respHdrs map[string]string
	if includeAllHeaders {
		reqHdrs = headersToSummaryMap(r.ReqHeaders)
		respHdrs = headersToSummaryMap(r.RespHeaders)
	} else if len(headerKeys) > 0 {
		var reqWant, respWant map[string]struct{}
		for _, col := range headerKeys {
			if strings.HasPrefix(col, "reqHeader:") {
				k := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(col, "reqHeader:")))
				if k != "" {
					if reqWant == nil {
						reqWant = make(map[string]struct{})
					}
					reqWant[k] = struct{}{}
				}
			} else if strings.HasPrefix(col, "respHeader:") {
				k := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(col, "respHeader:")))
				if k != "" {
					if respWant == nil {
						respWant = make(map[string]struct{})
					}
					respWant[k] = struct{}{}
				}
			}
		}
		reqHdrs = filterHeadersByKeys(r.ReqHeaders, reqWant)
		respHdrs = filterHeadersByKeys(r.RespHeaders, respWant)
	}

	hasScriptError := false
	for _, entry := range r.ScriptLogs {
		if entry.Level == "error" {
			hasScriptError = true
			break
		}
	}

	return TrafficSummary{
		ID:               r.ID,
		Sequence:         r.Sequence,
		Method:           r.Method,
		Scheme:           r.Scheme,
		Host:             r.Host,
		Port:             r.Port,
		Path:             r.Path,
		URL:              r.URL,
		Protocol:         r.Protocol,
		StatusCode:       r.StatusCode,
		StatusText:       r.StatusText,
		State:            r.State,
		AppName:          r.AppName,
		AppID:            r.AppID,
		ContentType:      r.ContentType,
		MediaCategory:    r.MediaCategory,
		RemoteAddr:       r.RemoteAddr,
		ClientAddr:       r.ClientAddr,
		StreamID:         r.StreamID,
		ConnectionID:     r.ConnectionID,
		Source:           source,
		Proxy:            r.Proxy,
		Device:           device,
		DurationMs:       r.Timing.TotalMs,
		Timing:           r.Timing,
		ReqSize:          r.ReqBodySize,
		RespSize:         r.RespBodySize,
		TotalSize:        r.ReqBodySize + r.RespBodySize,
		Bookmarked:       r.Bookmarked,
		BookmarkColor:    r.BookmarkColor,
		Favorited:        r.Favorited,
		Highlight:        r.Highlight,
		Note:             r.Note,
		HasRewriteHit:     len(r.MatchedRules) > 0,
		HasRewriteRuleHit: hasRewriteRuleHit,
		HasScriptHit:      hasScriptHit,
		HasDecoded:        r.ReqDecoded != nil || r.RespDecoded != nil,
		HasScriptError:   hasScriptError,
		MatchedRuleNames: ruleNames,
		ReqHeaders:       reqHdrs,
		RespHeaders:      respHdrs,
		TimestampMs:      r.CreatedAt.UnixMilli(),
	}
}

// ClassifyMediaCategory determines the Askable media category from Content-Type and protocol.
func ClassifyMediaCategory(contentType, protocol, urlPath string) MediaCategory {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if idx := strings.Index(ct, ";"); idx >= 0 {
		ct = strings.TrimSpace(ct[:idx])
	}
	proto := strings.ToLower(protocol)
	if strings.Contains(proto, "websocket") {
		return MediaWebSocket
	}
	if strings.Contains(proto, "grpc") || strings.Contains(ct, "application/grpc") {
		return MediaGRPC
	}
	switch {
	case strings.Contains(ct, "json"):
		return MediaJSON
	case strings.Contains(ct, "xml"):
		return MediaXML
	case strings.Contains(ct, "html"):
		return MediaHTML
	case strings.Contains(ct, "javascript") || strings.Contains(ct, "ecmascript"):
		return MediaJS
	case strings.Contains(ct, "css"):
		return MediaCSS
	case strings.HasPrefix(ct, "image/"):
		return MediaImage
	case strings.HasPrefix(ct, "audio/") || strings.HasPrefix(ct, "video/"):
		return MediaMedia
	case strings.HasPrefix(ct, "text/"):
		return MediaText
	case ct == "application/x-www-form-urlencoded":
		return MediaText
	case ct == "application/octet-stream" || strings.Contains(ct, "protobuf") || strings.Contains(ct, "pdf") || strings.Contains(ct, "zip") || strings.Contains(ct, "x-x509") || strings.Contains(ct, "pkix") || strings.Contains(ct, "pkcs"):
		return MediaBinary
	}

	lowerPath := strings.ToLower(urlPath)
	switch {
	case strings.HasSuffix(lowerPath, ".json"):
		return MediaJSON
	case strings.HasSuffix(lowerPath, ".xml"):
		return MediaXML
	case strings.HasSuffix(lowerPath, ".html") || strings.HasSuffix(lowerPath, ".htm"):
		return MediaHTML
	case strings.HasSuffix(lowerPath, ".js") || strings.HasSuffix(lowerPath, ".mjs"):
		return MediaJS
	case strings.HasSuffix(lowerPath, ".css"):
		return MediaCSS
	case strings.HasSuffix(lowerPath, ".png") || strings.HasSuffix(lowerPath, ".jpg") || strings.HasSuffix(lowerPath, ".jpeg") || strings.HasSuffix(lowerPath, ".gif") || strings.HasSuffix(lowerPath, ".webp") || strings.HasSuffix(lowerPath, ".svg") || strings.HasSuffix(lowerPath, ".ico"):
		return MediaImage
	case strings.HasSuffix(lowerPath, ".mp4") || strings.HasSuffix(lowerPath, ".mp3") || strings.HasSuffix(lowerPath, ".m3u8"):
		return MediaMedia
	case strings.HasSuffix(lowerPath, ".der") || strings.HasSuffix(lowerPath, ".crt") || strings.HasSuffix(lowerPath, ".cer") || strings.HasSuffix(lowerPath, ".pem") || strings.HasSuffix(lowerPath, ".wasm") || strings.HasSuffix(lowerPath, ".bin") || strings.HasSuffix(lowerPath, ".zip") || strings.HasSuffix(lowerPath, ".pdf"):
		return MediaBinary
	case ct != "":
		return MediaBinary
	}
	return MediaUnknown
}

// ClassifyRecordMediaCategory classifies a completed HTTP exchange using response Content-Type,
// protocol, path extension, and response payload sniffing when headers omit type metadata.
func ClassifyRecordMediaCategory(respCT, protocol, urlPath, bodyText string, respIsBinary bool) MediaCategory {
	cat := ClassifyMediaCategory(respCT, protocol, urlPath)
	if cat == MediaText && looksLikeJSON(bodyText) {
		return MediaJSON
	}
	if cat != MediaUnknown {
		return cat
	}
	if respIsBinary {
		return MediaBinary
	}
	trimmed := strings.TrimSpace(bodyText)
	if trimmed == "" {
		return MediaUnknown
	}
	if looksLikeJSON(trimmed) {
		return MediaJSON
	}
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "<!doctype html") || strings.HasPrefix(lower, "<html") {
		return MediaHTML
	}
	if strings.HasPrefix(lower, "<?xml") {
		return MediaXML
	}
	return MediaText
}

func looksLikeJSON(s string) bool {
	trimmed := strings.TrimSpace(s)
	if len(trimmed) < 2 {
		return false
	}
	first := trimmed[0]
	if first != '{' && first != '[' {
		return false
	}
	return json.Valid([]byte(trimmed))
}

// NormalizeProtocol normalizes raw HTTP protocol tokens (e.g. h2 -> HTTP/2, h3 -> HTTP/3).
func NormalizeProtocol(p string) string {
	lp := strings.ToLower(strings.TrimSpace(p))
	switch {
	case lp == "":
		return ""
	case strings.Contains(lp, "http/3") || lp == "h3":
		return "HTTP/3"
	case strings.Contains(lp, "http/2") || lp == "h2":
		return "HTTP/2"
	case strings.Contains(lp, "http/1.1"):
		return "HTTP/1.1"
	case strings.Contains(lp, "http/1.0"):
		return "HTTP/1.0"
	default:
		return strings.TrimSpace(p)
	}
}

// NormalizeRawHTTPProtocol updates the HTTP start-line protocol token in stored raw messages
// (e.g. "h2 200 OK" -> "HTTP/2 200 OK", "POST /path h2" -> "POST /path HTTP/2").
func NormalizeRawHTTPProtocol(raw string) string {
	if raw == "" {
		return raw
	}
	lineEnd := strings.IndexByte(raw, '\n')
	firstLine := raw
	rest := ""
	if lineEnd >= 0 {
		firstLine = raw[:lineEnd]
		rest = raw[lineEnd:]
	}
	cr := ""
	if strings.HasSuffix(firstLine, "\r") {
		firstLine = strings.TrimSuffix(firstLine, "\r")
		cr = "\r"
	}

	// Response start line: "<proto> <code>..."
	if sp := strings.IndexByte(firstLine, ' '); sp > 0 {
		tok := firstLine[:sp]
		norm := NormalizeProtocol(tok)
		if norm != "" && norm != tok {
			return norm + firstLine[sp:] + cr + rest
		}
	}

	// Request start line: "<method> <target> <proto>"
	if sp := strings.LastIndexByte(firstLine, ' '); sp >= 0 && sp+1 < len(firstLine) {
		tok := firstLine[sp+1:]
		norm := NormalizeProtocol(tok)
		if norm != "" && norm != tok {
			return firstLine[:sp+1] + norm + cr + rest
		}
	}

	return raw
}
