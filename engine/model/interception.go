package model

// GatewayRule blocks or allows matching requests before upstream forwarding.
type GatewayRule struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Enabled  bool   `json:"enabled"`
	URL      string `json:"url"`
	Wildcard bool   `json:"wildcard"`
	Action   string `json:"action"` // "block" | "allow"
}

// MirrorRule maps matching request URLs or hosts to an alternate target server.
type MirrorRule struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Enabled   bool   `json:"enabled"`
	SourceURL string `json:"sourceUrl"`
	Wildcard  bool   `json:"wildcard"`
	TargetURL string `json:"targetUrl"`
}

// BreakpointRule defines which requests/responses pause for live manual editing.
type BreakpointRule struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Enabled    bool   `json:"enabled"`
	Method     string `json:"method,omitempty"`
	URL        string `json:"url"`
	Wildcard   bool   `json:"wildcard"`
	OnRequest  bool   `json:"onRequest"`
	OnResponse bool   `json:"onResponse"`
}

// ThrottlingConfig simulates network latency and upload/download bandwidth limits.
type ThrottlingConfig struct {
	Enabled      bool `json:"enabled"`
	LatencyMs    int  `json:"latencyMs"`
	DownloadKBps int  `json:"downloadKbps"`
	UploadKBps   int  `json:"uploadKbps"`
}

// InterceptionConfig stores proxy-level interception, mirroring, throttling, and runtime modes.
type InterceptionConfig struct {
	SSLProxyingEnabled bool             `json:"sslProxyingEnabled"`
	TurboMode          bool             `json:"turboMode"`
	IncognitoMode      bool             `json:"incognitoMode"`
	Throttling         ThrottlingConfig `json:"throttling"`
	GatewayEnabled     bool             `json:"gatewayEnabled"`
	GatewayRules       []GatewayRule    `json:"gatewayRules"`
	MirrorEnabled      bool             `json:"mirrorEnabled"`
	MirrorRules        []MirrorRule     `json:"mirrorRules"`
	BreakpointEnabled  bool             `json:"breakpointEnabled"`
	BreakpointRules    []BreakpointRule `json:"breakpointRules"`
	ScriptEnabled      bool             `json:"scriptEnabled"`
	ScriptRules        []ScriptRule     `json:"scriptRules"`
}

// DefaultInterceptionConfig returns default proxy interception settings.
func DefaultInterceptionConfig() InterceptionConfig {
	return InterceptionConfig{
		SSLProxyingEnabled: true,
		GatewayRules:       []GatewayRule{},
		MirrorRules:        []MirrorRule{},
		BreakpointRules:    []BreakpointRule{},
		ScriptRules:        []ScriptRule{},
	}
}

// BreakpointHit describes a request or response currently paused at a breakpoint.
type BreakpointHit struct {
	HitID      string        `json:"hitId"`
	RecordID   string        `json:"recordId"`
	RuleName   string        `json:"ruleName"`
	Stage      string        `json:"stage"` // "request" | "response"
	Method     string        `json:"method"`
	URL        string        `json:"url"`
	StatusCode int           `json:"statusCode,omitempty"`
	Headers    []HeaderEntry `json:"headers"`
	Body       string        `json:"body"`
	CreatedAt  int64         `json:"createdAt"`
}

// BreakpointResolution specifies how the user resolves a paused breakpoint.
type BreakpointResolution struct {
	HitID      string        `json:"hitId"`
	Action     string        `json:"action"` // "continue" | "abort"
	Method     string        `json:"method,omitempty"`
	URL        string        `json:"url,omitempty"`
	StatusCode int           `json:"statusCode,omitempty"`
	Headers    []HeaderEntry `json:"headers,omitempty"`
	Body       string        `json:"body,omitempty"`
}
