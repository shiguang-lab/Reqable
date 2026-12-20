package entitlement

import (
	"fmt"
	"strings"

	"github.com/askable/askable/engine/model"
)

// Plan identifies a subscription tier.
type Plan string

const (
	PlanFree  Plan = "free"
	PlanPro   Plan = "pro"
	PlanUltra Plan = "ultra"
)

// UnlimitedQuota indicates no upper bound for a quota key.
const UnlimitedQuota = -1

// Feature keys gated by subscription tier.
const (
	FeatureTurboMode           = "proxy.turbo_mode"
	FeatureDataMasking         = "privacy.data_masking"
	FeatureThrottlingCustom    = "proxy.throttling_custom"
	FeatureSecondaryProxyMulti = "proxy.secondary_multi"
	FeatureDiffUnlimited       = "diff.unlimited"
	FeatureAdbAutoInstall      = "adb.auto_install"
	FeatureMultiWindow         = "window.multi"
	FeatureToolboxAdvanced     = "toolbox.advanced"
	FeatureGrpcReflection      = "grpc.reflection"
	FeatureGrpcStream          = "grpc.stream"
	FeatureReplayLoop          = "replay.loop"
	FeatureReplayPerf          = "replay.performance"
	FeatureMCPWrite            = "mcp.write"
	FeatureMCPFull             = "mcp.full"
	FeatureLocalAPI            = "local_api.rewrite"
	FeatureReportServer        = "report.server"
)

// Quota keys enforced across services and engines.
const (
	QuotaRewriteActiveRules    = "rewrite.active_rules"
	QuotaScriptActiveRules     = "script.active_rules"
	QuotaGatewayActiveRules    = "gateway.active_rules"
	QuotaMirrorActiveRules     = "mirror.active_rules"
	QuotaBreakpointActiveRules = "breakpoint.active_rules"
	QuotaBreakpointMaxPending  = "breakpoint.max_pending"
	QuotaSSLCustomProfiles     = "ssl.custom_profiles"
	QuotaCollectionFolders     = "collection.folders"
	QuotaCollectionItems       = "collection.items"
	QuotaEnvCount              = "env.count"
	QuotaEnvVarsPerSet         = "env.vars_per_set"
	QuotaBookmarks             = "capture.bookmarks"
	QuotaHistoryDays           = "history.retention_days"
	QuotaExportHARMax          = "export.har_max"
	QuotaWSConcurrent          = "ws.concurrent"
	QuotaGrpcProtoFiles        = "grpc.proto_files"
	QuotaDiffMaxItems          = "diff.max_items"
	QuotaWindowMaxOpen         = "window.max_open"
	QuotaSecondaryProxies      = "proxy.secondary_count"
	QuotaDevicesMax            = "devices.max"
	QuotaMCPDailyCalls         = "mcp.daily_calls"
)

// Policy defines the effective feature flags and numeric quotas for a plan.
type Policy struct {
	Plan     Plan            `json:"plan"`
	Features map[string]bool `json:"features"`
	Quotas   map[string]int  `json:"quotas"`
}

// PlanRequiredError is returned when a feature requires a higher subscription plan.
type PlanRequiredError struct {
	RequiredPlan Plan
	Feature      string
}

func (e *PlanRequiredError) Error() string {
	return fmt.Sprintf("ERR_PLAN_REQUIRED:%s:%s", e.RequiredPlan, e.Feature)
}

// QuotaExceededError is returned when an operation exceeds the current plan's quota.
type QuotaExceededError struct {
	QuotaKey string
	Limit    int
}

func (e *QuotaExceededError) Error() string {
	return fmt.Sprintf("ERR_QUOTA_EXCEEDED:%s:%d", e.QuotaKey, e.Limit)
}

// MinimumPlanForFeature returns the lowest subscription tier that unlocks feature.
func MinimumPlanForFeature(feature string) Plan {
	switch feature {
	case FeatureGrpcStream, FeatureReplayPerf, FeatureMCPFull, FeatureLocalAPI, FeatureReportServer:
		return PlanUltra
	default:
		return PlanPro
	}
}

// ParsePlan normalizes a plan string, defaulting to PlanFree.
func ParsePlan(raw string) Plan {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case string(PlanUltra):
		return PlanUltra
	case string(PlanPro):
		return PlanPro
	default:
		return PlanFree
	}
}

// FreePolicy returns the built-in baseline policy for unauthenticated and free users.
func FreePolicy() Policy {
	return Policy{
		Plan: PlanFree,
		Features: map[string]bool{
			FeatureTurboMode:           false,
			FeatureDataMasking:         false,
			FeatureThrottlingCustom:    false,
			FeatureSecondaryProxyMulti: false,
			FeatureDiffUnlimited:       false,
			FeatureAdbAutoInstall:      false,
			FeatureMultiWindow:         false,
			FeatureToolboxAdvanced:     false,
			FeatureGrpcReflection:      false,
			FeatureGrpcStream:          false,
			FeatureReplayLoop:          false,
			FeatureReplayPerf:          false,
			FeatureMCPWrite:            false,
			FeatureMCPFull:             false,
			FeatureLocalAPI:            false,
			FeatureReportServer:        false,
		},
		Quotas: map[string]int{
			QuotaRewriteActiveRules:    3,
			QuotaScriptActiveRules:     3,
			QuotaGatewayActiveRules:    3,
			QuotaMirrorActiveRules:     3,
			QuotaBreakpointActiveRules: 3,
			QuotaBreakpointMaxPending:  2,
			QuotaSSLCustomProfiles:     3,
			QuotaCollectionFolders:     3,
			QuotaCollectionItems:       30,
			QuotaEnvCount:              3,
			QuotaEnvVarsPerSet:         15,
			QuotaBookmarks:             10,
			QuotaHistoryDays:           14,
			QuotaExportHARMax:          20,
			QuotaWSConcurrent:          2,
			QuotaGrpcProtoFiles:        3,
			QuotaDiffMaxItems:          2,
			QuotaWindowMaxOpen:         1,
			QuotaSecondaryProxies:      1,
			QuotaDevicesMax:            1,
			QuotaMCPDailyCalls:         20,
		},
	}
}

// ProPolicy returns the policy for Pro subscribers.
func ProPolicy() Policy {
	return Policy{
		Plan: PlanPro,
		Features: map[string]bool{
			FeatureTurboMode:           true,
			FeatureDataMasking:         true,
			FeatureThrottlingCustom:    true,
			FeatureSecondaryProxyMulti: true,
			FeatureDiffUnlimited:       true,
			FeatureAdbAutoInstall:      true,
			FeatureMultiWindow:         true,
			FeatureToolboxAdvanced:     true,
			FeatureGrpcReflection:      true,
			FeatureGrpcStream:          false,
			FeatureReplayLoop:          true,
			FeatureReplayPerf:          false,
			FeatureMCPWrite:            true,
			FeatureMCPFull:             false,
			FeatureLocalAPI:            false,
			FeatureReportServer:        false,
		},
		Quotas: map[string]int{
			QuotaRewriteActiveRules:    UnlimitedQuota,
			QuotaScriptActiveRules:     UnlimitedQuota,
			QuotaGatewayActiveRules:    UnlimitedQuota,
			QuotaMirrorActiveRules:     UnlimitedQuota,
			QuotaBreakpointActiveRules: UnlimitedQuota,
			QuotaBreakpointMaxPending:  UnlimitedQuota,
			QuotaSSLCustomProfiles:     UnlimitedQuota,
			QuotaCollectionFolders:     UnlimitedQuota,
			QuotaCollectionItems:       UnlimitedQuota,
			QuotaEnvCount:              UnlimitedQuota,
			QuotaEnvVarsPerSet:         UnlimitedQuota,
			QuotaBookmarks:             UnlimitedQuota,
			QuotaHistoryDays:           30,
			QuotaExportHARMax:          UnlimitedQuota,
			QuotaWSConcurrent:          UnlimitedQuota,
			QuotaGrpcProtoFiles:        UnlimitedQuota,
			QuotaDiffMaxItems:          UnlimitedQuota,
			QuotaWindowMaxOpen:         UnlimitedQuota,
			QuotaSecondaryProxies:      UnlimitedQuota,
			QuotaDevicesMax:            6,
			QuotaMCPDailyCalls:         200,
		},
	}
}

// UltraPolicy returns the policy for Ultra subscribers.
func UltraPolicy() Policy {
	return Policy{
		Plan: PlanUltra,
		Features: map[string]bool{
			FeatureTurboMode:           true,
			FeatureDataMasking:         true,
			FeatureThrottlingCustom:    true,
			FeatureSecondaryProxyMulti: true,
			FeatureDiffUnlimited:       true,
			FeatureAdbAutoInstall:      true,
			FeatureMultiWindow:         true,
			FeatureToolboxAdvanced:     true,
			FeatureGrpcReflection:      true,
			FeatureGrpcStream:          true,
			FeatureReplayLoop:          true,
			FeatureReplayPerf:          true,
			FeatureMCPWrite:            true,
			FeatureMCPFull:             true,
			FeatureLocalAPI:            true,
			FeatureReportServer:        true,
		},
		Quotas: map[string]int{
			QuotaRewriteActiveRules:    UnlimitedQuota,
			QuotaScriptActiveRules:     UnlimitedQuota,
			QuotaGatewayActiveRules:    UnlimitedQuota,
			QuotaMirrorActiveRules:     UnlimitedQuota,
			QuotaBreakpointActiveRules: UnlimitedQuota,
			QuotaBreakpointMaxPending:  UnlimitedQuota,
			QuotaSSLCustomProfiles:     UnlimitedQuota,
			QuotaCollectionFolders:     UnlimitedQuota,
			QuotaCollectionItems:       UnlimitedQuota,
			QuotaEnvCount:              UnlimitedQuota,
			QuotaEnvVarsPerSet:         UnlimitedQuota,
			QuotaBookmarks:             UnlimitedQuota,
			QuotaHistoryDays:           UnlimitedQuota,
			QuotaExportHARMax:          UnlimitedQuota,
			QuotaWSConcurrent:          UnlimitedQuota,
			QuotaGrpcProtoFiles:        UnlimitedQuota,
			QuotaDiffMaxItems:          UnlimitedQuota,
			QuotaWindowMaxOpen:         UnlimitedQuota,
			QuotaSecondaryProxies:      UnlimitedQuota,
			QuotaDevicesMax:            10,
			QuotaMCPDailyCalls:         UnlimitedQuota,
		},
	}
}

// PolicyForPlan returns the baseline policy for the given plan.
func PolicyForPlan(plan Plan) Policy {
	switch plan {
	case PlanUltra:
		return UltraPolicy()
	case PlanPro:
		return ProPolicy()
	default:
		return FreePolicy()
	}
}

// Clone returns a deep copy of the policy.
func (p Policy) Clone() Policy {
	out := Policy{
		Plan:     p.Plan,
		Features: make(map[string]bool, len(p.Features)),
		Quotas:   make(map[string]int, len(p.Quotas)),
	}
	for k, v := range p.Features {
		out.Features[k] = v
	}
	for k, v := range p.Quotas {
		out.Quotas[k] = v
	}
	return out
}

// HasFeature reports whether feature is enabled under this policy.
func (p Policy) HasFeature(feature string) bool {
	return p.Features[feature]
}

// QuotaLimit returns the numeric limit for key (-1 means unlimited).
func (p Policy) QuotaLimit(key string) int {
	v, ok := p.Quotas[key]
	if !ok {
		return 0
	}
	return v
}

// ClampInterceptionConfig enforces policy limits on an InterceptionConfig at runtime
// so manually edited ~/.askable/interception.json or scripts.json cannot bypass quotas.
func ClampInterceptionConfig(cfg model.InterceptionConfig, p Policy) model.InterceptionConfig {
	out := cfg
	if !p.HasFeature(FeatureTurboMode) {
		out.TurboMode = false
	}
	if !p.HasFeature(FeatureThrottlingCustom) && out.Throttling.Enabled && !IsBuiltinThrottling(out.Throttling) {
		out.Throttling.Enabled = false
	}
	out = clampSSLProfiles(out, p)

	if limit := p.QuotaLimit(QuotaGatewayActiveRules); limit >= 0 && len(out.GatewayRules) > 0 {
		rules := make([]model.GatewayRule, len(out.GatewayRules))
		copy(rules, out.GatewayRules)
		enabledCount := 0
		for i := range rules {
			if rules[i].Enabled {
				enabledCount++
				if enabledCount > limit {
					rules[i].Enabled = false
				}
			}
		}
		out.GatewayRules = rules
	}

	if limit := p.QuotaLimit(QuotaMirrorActiveRules); limit >= 0 && len(out.MirrorRules) > 0 {
		rules := make([]model.MirrorRule, len(out.MirrorRules))
		copy(rules, out.MirrorRules)
		enabledCount := 0
		for i := range rules {
			if rules[i].Enabled {
				enabledCount++
				if enabledCount > limit {
					rules[i].Enabled = false
				}
			}
		}
		out.MirrorRules = rules
	}

	if limit := p.QuotaLimit(QuotaBreakpointActiveRules); limit >= 0 && len(out.BreakpointRules) > 0 {
		rules := make([]model.BreakpointRule, len(out.BreakpointRules))
		copy(rules, out.BreakpointRules)
		enabledCount := 0
		for i := range rules {
			if rules[i].Enabled {
				enabledCount++
				if enabledCount > limit {
					rules[i].Enabled = false
				}
			}
		}
		out.BreakpointRules = rules
	}

	if limit := p.QuotaLimit(QuotaScriptActiveRules); limit >= 0 && len(out.ScriptRules) > 0 {
		rules := make([]model.ScriptRule, len(out.ScriptRules))
		copy(rules, out.ScriptRules)
		enabledCount := 0
		for i := range rules {
			if rules[i].Enabled {
				enabledCount++
				if enabledCount > limit {
					rules[i].Enabled = false
				}
			}
		}
		out.ScriptRules = rules
	}

	return out
}

// IsBuiltinThrottling reports whether throttling matches a Free-tier preset.
func IsBuiltinThrottling(t model.ThrottlingConfig) bool {
	switch {
	case t.LatencyMs == 0 && t.DownloadKBps == 0 && t.UploadKBps == 0:
		return true
	case t.LatencyMs == 300 && t.DownloadKBps == 96 && t.UploadKBps == 48:
		return true
	case t.LatencyMs == 100 && t.DownloadKBps == 512 && t.UploadKBps == 256:
		return true
	case t.LatencyMs == 1500 && t.DownloadKBps == 0 && t.UploadKBps == 0:
		return true
	default:
		return false
	}
}

func isBuiltinSSLProfile(id string) bool {
	switch id {
	case model.SSLProfileInterceptAllID, model.SSLProfileBypassAllID, model.SSLProfileBypassAppleID:
		return true
	default:
		return false
	}
}

func clampSSLProfiles(cfg model.InterceptionConfig, p Policy) model.InterceptionConfig {
	limit := p.QuotaLimit(QuotaSSLCustomProfiles)
	if limit < 0 || len(cfg.SSLProxyProfiles) == 0 {
		return cfg
	}
	model.EnsureSSLProxyProfiles(&cfg)
	kept := make([]model.SSLProxyProfile, 0, len(cfg.SSLProxyProfiles))
	custom := 0
	activeKept := false
	for _, profile := range cfg.SSLProxyProfiles {
		if isBuiltinSSLProfile(profile.ID) {
			kept = append(kept, profile)
			if profile.ID == cfg.SSLProxyActiveID {
				activeKept = true
			}
			continue
		}
		if custom >= limit {
			continue
		}
		custom++
		kept = append(kept, profile)
		if profile.ID == cfg.SSLProxyActiveID {
			activeKept = true
		}
	}
	cfg.SSLProxyProfiles = kept
	if !activeKept {
		cfg.SSLProxyActiveID = model.SSLProfileInterceptAllID
		cfg.SSLProxyingEnabled = true
	}
	return cfg
}
