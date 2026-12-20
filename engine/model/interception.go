package model

import (
	"strings"
)

// GatewayEntry is one host/port row inside a gateway rule.
type GatewayEntry struct {
	Enabled bool   `json:"enabled"`
	Host    string `json:"host"`
	Port    string `json:"port"`
}

// GatewayRule controls allow / bypass / block / suspend for matching hosts.
// Action: allow | bypass | block | block_in | suspend | suspend_in
// Layer: L4 | L7 ; MatchType: domain | ip
// Legacy URL/Wildcard fields remain for older interception.json payloads.
type GatewayRule struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Folder    string         `json:"folder,omitempty"`
	Enabled   bool           `json:"enabled"`
	Layer     string         `json:"layer,omitempty"`
	Action    string         `json:"action"`
	MatchType string         `json:"matchType,omitempty"`
	Entries   []GatewayEntry `json:"entries,omitempty"`
	URL       string         `json:"url,omitempty"`
	Wildcard  bool           `json:"wildcard,omitempty"`
}

// MirrorRewriteMode controls Host / SNI / certificate CN when a mirror rule hits.
// Official options: 保留(preserve) / 使用CONNECT*(connect) / 使用镜像*(mirror).
type MirrorRewriteMode string

const (
	MirrorRewritePreserve MirrorRewriteMode = "preserve"
	MirrorRewriteConnect  MirrorRewriteMode = "connect"
	MirrorRewriteMirror   MirrorRewriteMode = "mirror"
)

// MirrorRule maps a matched domain to an alternate upstream host (official「镜像」).
type MirrorRule struct {
	ID         string            `json:"id"`
	Name       string            `json:"name"`
	Folder     string            `json:"folder,omitempty"`
	Enabled    bool              `json:"enabled"`
	Domain     string            `json:"domain"` // match host; wildcards * and ?
	Target     string            `json:"target"` // mirror upstream host
	HostHeader MirrorRewriteMode `json:"hostHeader"`
	SNI        MirrorRewriteMode `json:"sni"`
	CertCN     MirrorRewriteMode `json:"certCN"`
}

// NormalizeMirrorRewriteMode coerces empty / unknown values to preserve.
func NormalizeMirrorRewriteMode(m MirrorRewriteMode) MirrorRewriteMode {
	switch m {
	case MirrorRewriteConnect, MirrorRewriteMirror:
		return m
	default:
		return MirrorRewritePreserve
	}
}

// NormalizeMirrorRule trims fields and defaults rewrite modes.
func NormalizeMirrorRule(r MirrorRule) MirrorRule {
	r.Domain = strings.TrimSpace(r.Domain)
	r.Target = strings.TrimSpace(r.Target)
	r.HostHeader = NormalizeMirrorRewriteMode(r.HostHeader)
	r.SNI = NormalizeMirrorRewriteMode(r.SNI)
	r.CertCN = NormalizeMirrorRewriteMode(r.CertCN)
	return r
}

// BreakpointRule defines which requests/responses pause for live manual editing.
type BreakpointRule struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Folder     string `json:"folder,omitempty"`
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

// SSLProxyMode is official SSL 代理 mode: 拦截模式 | 绕行模式.
type SSLProxyMode string

const (
	SSLProxyIntercept SSLProxyMode = "intercept"
	SSLProxyBypass    SSLProxyMode = "bypass"
)

// Built-in SSL proxy profile IDs (official fixed rows).
const (
	SSLProfileInterceptAllID = "ssl_intercept_all"
	SSLProfileBypassAllID    = "ssl_bypass_all"
	SSLProfileBypassAppleID  = "ssl_bypass_apple"
)

// SSLProxyProfile is one SSL interception / bypass strategy (official「SSL代理」row).
type SSLProxyProfile struct {
	ID                string       `json:"id"`
	Name              string       `json:"name"`
	Mode              SSLProxyMode `json:"mode"`
	Rules             []string     `json:"rules"` // domain patterns; * and ?
	HideBypassTraffic bool         `json:"hideBypassTraffic,omitempty"`
	Locked            bool         `json:"locked,omitempty"` // 全部拦截 / 全部绕行
}

// DefaultSSLBypassAppleRules are official Bypass Apple domains (capture_ssl_proxying).
func DefaultSSLBypassAppleRules() []string {
	return []string{
		"*.apple.com",
		"*.icloud.com",
		"*.cdn-apple.com",
		"*.mzstatic.com",
		"*.vertexsmb.com",
		"*.apple-mapkit.com",
		"*.mzstatic.com",
		"*.apple-cloudkit.com",
		"*.apple-livephotoskit.com",
		"*.apzones.com",
		"*.icloud.com.cn",
		"*.icloud-content.com",
		"upload.appleschoolcontent.com",
		"icons.axm-usercontent-apple.com",
		"appldnld.apple.com.edgesuite.net",
		"itunes.com",
		"api.apple-cloudkit.com",
		"crl.entrust.net",
		"crl3.digicert.com",
		"crl4.digicert.com",
		"ocsp.digicert.cn",
		"ocsp.digicert.com",
		"ocsp.entrust.net",
		"app-site-association.networking.apple",
		"gateway.icloud.com",
		"h-adashx.dingtalkapps.com",
	}
}

// DefaultSSLProxyProfiles returns the three official built-in profiles.
func DefaultSSLProxyProfiles() []SSLProxyProfile {
	return []SSLProxyProfile{
		{
			ID: SSLProfileInterceptAllID, Name: "全部拦截", Mode: SSLProxyIntercept,
			Rules: []string{"*"}, Locked: true,
		},
		{
			ID: SSLProfileBypassAllID, Name: "全部绕行", Mode: SSLProxyBypass,
			Rules: []string{"*"}, Locked: true,
		},
		{
			ID: SSLProfileBypassAppleID, Name: "Bypass Apple", Mode: SSLProxyBypass,
			Rules: DefaultSSLBypassAppleRules(), HideBypassTraffic: true, Locked: false,
		},
	}
}

// EnsureSSLProxyProfiles fills missing built-ins and active id.
// Stored list order is preserved so UI reorder (including locked rows) sticks.
func EnsureSSLProxyProfiles(cfg *InterceptionConfig) {
	if cfg == nil {
		return
	}
	defaults := DefaultSSLProxyProfiles()
	defaultByID := make(map[string]SSLProxyProfile, len(defaults))
	for _, d := range defaults {
		defaultByID[d.ID] = d
	}
	seen := map[string]bool{}
	next := make([]SSLProxyProfile, 0, len(defaults)+len(cfg.SSLProxyProfiles))

	normalize := func(p SSLProxyProfile) (SSLProxyProfile, bool) {
		if p.ID == "" || seen[p.ID] {
			return SSLProxyProfile{}, false
		}
		if d, ok := defaultByID[p.ID]; ok {
			if d.Locked {
				p.Name = d.Name
				p.Mode = d.Mode
				p.Rules = append([]string{}, d.Rules...)
				p.Locked = true
			} else {
				p.Locked = false
				if p.Name == "" {
					p.Name = d.Name
				}
				if p.Mode == "" {
					p.Mode = d.Mode
				}
				if len(p.Rules) == 0 {
					p.Rules = append([]string{}, d.Rules...)
				}
			}
			seen[p.ID] = true
			return p, true
		}
		p.Locked = false
		if p.Name == "" {
			p.Name = "未命名"
		}
		if p.Mode != SSLProxyBypass {
			p.Mode = SSLProxyIntercept
		}
		seen[p.ID] = true
		return p, true
	}

	for _, p := range cfg.SSLProxyProfiles {
		if n, ok := normalize(p); ok {
			next = append(next, n)
		}
	}
	for _, d := range defaults {
		if seen[d.ID] {
			continue
		}
		next = append(next, d)
	}
	cfg.SSLProxyProfiles = next
	if cfg.SSLProxyActiveID == "" {
		if cfg.SSLProxyingEnabled {
			cfg.SSLProxyActiveID = SSLProfileBypassAppleID
		} else {
			cfg.SSLProxyActiveID = SSLProfileBypassAllID
		}
	}
	found := false
	for _, p := range cfg.SSLProxyProfiles {
		if p.ID == cfg.SSLProxyActiveID {
			found = true
			break
		}
	}
	if !found {
		cfg.SSLProxyActiveID = SSLProfileBypassAppleID
	}
	cfg.SSLProxyingEnabled = cfg.SSLProxyActiveID != SSLProfileBypassAllID
}

// ActiveSSLProxyProfile returns the selected SSL strategy (after Ensure).
func ActiveSSLProxyProfile(cfg InterceptionConfig) SSLProxyProfile {
	EnsureSSLProxyProfiles(&cfg)
	for _, p := range cfg.SSLProxyProfiles {
		if p.ID == cfg.SSLProxyActiveID {
			return p
		}
	}
	return DefaultSSLProxyProfiles()[0]
}

// InterceptionConfig stores proxy-level interception, mirroring, throttling, and runtime modes.
type InterceptionConfig struct {
	SSLProxyingEnabled bool              `json:"sslProxyingEnabled"`
	SSLProxyActiveID   string            `json:"sslProxyActiveId,omitempty"`
	SSLProxyProfiles   []SSLProxyProfile `json:"sslProxyProfiles,omitempty"`
	TurboMode          bool              `json:"turboMode"`
	IncognitoMode      bool              `json:"incognitoMode"`
	DNSCacheDisabled   bool              `json:"dnsCacheDisabled,omitempty"`
	Throttling         ThrottlingConfig  `json:"throttling"`
	GatewayEnabled     bool              `json:"gatewayEnabled"`
	GatewayRules       []GatewayRule     `json:"gatewayRules"`
	MirrorEnabled      bool              `json:"mirrorEnabled"`
	MirrorRules        []MirrorRule      `json:"mirrorRules"`
	BreakpointEnabled  bool              `json:"breakpointEnabled"`
	BreakpointRules    []BreakpointRule  `json:"breakpointRules"`
	ScriptEnabled      bool              `json:"scriptEnabled"`
	ScriptRules        []ScriptRule      `json:"scriptRules"`
}

// DefaultInterceptionConfig returns default proxy interception settings.
func DefaultInterceptionConfig() InterceptionConfig {
	cfg := InterceptionConfig{
		SSLProxyingEnabled: true,
		SSLProxyActiveID:   SSLProfileBypassAppleID,
		SSLProxyProfiles:   DefaultSSLProxyProfiles(),
		GatewayRules:       []GatewayRule{},
		MirrorRules:        []MirrorRule{},
		BreakpointRules:    []BreakpointRule{},
		ScriptRules:        []ScriptRule{},
	}
	return cfg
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
