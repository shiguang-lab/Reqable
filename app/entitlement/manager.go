package entitlement

import (
	"strings"
	"sync"
	"time"
)

// Snapshot is the read-only entitlement state exposed to the frontend UI.
type Snapshot struct {
	Plan          Plan            `json:"plan"`
	Source        string          `json:"source,omitempty"`
	Verified      bool            `json:"verified"`
	DeviceID      string          `json:"deviceId"`
	ExpiresAt     int64           `json:"expiresAt,omitempty"`
	PlanExpiresAt int64           `json:"planExpiresAt,omitempty"`
	RemainingDays int             `json:"remainingDays,omitempty"`
	TrialEligible bool            `json:"trialEligible,omitempty"`
	TrialReason   string          `json:"trialReason,omitempty"`
	Features      map[string]bool `json:"features"`
	Quotas        map[string]int  `json:"quotas"`
	Usage         map[string]int  `json:"usage,omitempty"`
}

// QuotaMirror persists secondary copies of MCP quota state and the HMAC key (e.g. OS Keychain).
type QuotaMirror struct {
	Load func(name string) (string, bool)
	Save func(name, value string) bool
}

// Manager is the single backend source of truth for subscription plans, features, and quotas.
type Manager struct {
	mu       sync.RWMutex
	verifier *Verifier
	policy   Policy
	claims   *LicenseClaims
	verified bool

	mcpDay          string
	mcpCount        int
	mcpLastUnix     int64
	mcpLoaded       bool
	mcpSecret       []byte
	mcpSecretLoaded bool
	quotaMirror     *QuotaMirror
	dataDir         string
	now             func() time.Time
}

// SetQuotaMirror attaches an optional secondary store (such as OS Keychain) for MCP quota durability.
func (m *Manager) SetQuotaMirror(mirror QuotaMirror) {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := mirror
	m.quotaMirror = &cp
	m.mcpLoaded = false
	m.mcpSecretLoaded = false
	m.mcpSecret = nil
}

// NewManager initializes an entitlement Manager defaulting to FreePolicy.
func NewManager(dataDir string) *Manager {
	return &Manager{
		verifier: NewVerifier(dataDir),
		policy:   FreePolicy(),
		dataDir:  dataDir,
		now:      time.Now,
	}
}

// Verifier returns the underlying license verifier (e.g. for configuring rotated keys).
func (m *Manager) Verifier() *Verifier {
	return m.verifier
}

// Policy returns a copy of the active entitlement policy.
func (m *Manager) Policy() Policy {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.policy.Clone()
}

// Plan returns the active subscription tier.
func (m *Manager) Plan() Plan {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.policy.Plan
}

// HasFeature reports whether feature is unlocked in the active policy.
func (m *Manager) HasFeature(feature string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.policy.HasFeature(feature)
}

// RequireFeature returns nil if feature is enabled, or PlanRequiredError otherwise.
func (m *Manager) RequireFeature(feature string) error {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.policy.HasFeature(feature) {
		return nil
	}
	return &PlanRequiredError{
		RequiredPlan: MinimumPlanForFeature(feature),
		Feature:      feature,
	}
}

// QuotaLimit returns the numeric quota for key (-1 means unlimited).
func (m *Manager) QuotaLimit(key string) int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.policy.QuotaLimit(key)
}

// CheckQuota returns nil if desiredCount is within the active policy's quota, or QuotaExceededError.
func (m *Manager) CheckQuota(key string, desiredCount int) error {
	m.mu.RLock()
	defer m.mu.RUnlock()
	limit := m.policy.QuotaLimit(key)
	if limit == UnlimitedQuota || desiredCount <= limit {
		return nil
	}
	return &QuotaExceededError{
		QuotaKey: key,
		Limit:    limit,
	}
}

// CheckMCPCall enforces per-tier MCP tool access and daily call quotas.
func (m *Manager) CheckMCPCall(toolName string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	switch mcpToolClass(toolName) {
	case mcpToolUnknown, mcpToolAdvanced:
		if !m.policy.HasFeature(FeatureMCPFull) {
			return &PlanRequiredError{RequiredPlan: PlanUltra, Feature: FeatureMCPFull}
		}
	case mcpToolWrite:
		if !m.policy.HasFeature(FeatureMCPWrite) {
			return &PlanRequiredError{RequiredPlan: PlanPro, Feature: FeatureMCPWrite}
		}
	}

	limit := m.policy.QuotaLimit(QuotaMCPDailyCalls)
	if limit == UnlimitedQuota {
		return nil
	}
	nowUnix, today := m.effectiveMCPClockLocked()
	m.loadMCPQuotaLocked(today, nowUnix, limit)
	if m.advanceMCPDayLocked(today, nowUnix) {
		m.saveMCPQuotaLocked()
	}
	if m.mcpCount >= limit {
		return &QuotaExceededError{
			QuotaKey: QuotaMCPDailyCalls,
			Limit:    limit,
		}
	}
	m.mcpCount++
	if nowUnix > m.mcpLastUnix {
		m.mcpLastUnix = nowUnix
	}
	m.saveMCPQuotaLocked()
	return nil
}

// ApplyLicenseToken verifies a signed license_token or OAuth access_token and updates the active policy.
// If verification fails, it safely resets to FreePolicy and returns the error.
func (m *Manager) ApplyLicenseToken(token string) error {
	claims, err := m.verifier.Verify(token)
	if err != nil {
		m.ResetToFree()
		return err
	}
	if !audienceMatches(claims.Audience, expectedAudience) {
		m.ResetToFree()
		return &PlanRequiredError{RequiredPlan: PlanPro, Feature: "license.desktop"}
	}
	if strings.TrimSpace(claims.DeviceID) == "" || claims.DeviceID != DeviceID() {
		m.ResetToFree()
		return &PlanRequiredError{RequiredPlan: PlanPro, Feature: "license.device"}
	}
	plan := resolvePlanFromClaims(claims)
	next := tightenPolicy(PolicyForPlan(plan), claims)

	m.mu.Lock()
	m.policy = next
	m.claims = &claims
	m.verified = true
	m.mu.Unlock()
	return nil
}

func resolvePlanFromClaims(claims LicenseClaims) Plan {
	if claims.Plan != "" {
		return ParsePlan(claims.Plan)
	}
	has := func(target string) bool {
		for _, e := range claims.Entitlements {
			if e == target {
				return true
			}
		}
		for _, r := range claims.Roles {
			if r == target {
				return true
			}
		}
		return false
	}
	switch {
	case has("askable:ultra") || has("askable:plan:ultra"):
		return PlanUltra
	case has("askable:pro") || has("askable:plan:pro"):
		return PlanPro
	default:
		return PlanFree
	}
}

// ResetToFree downgrades the active policy to FreePolicy.
func (m *Manager) ResetToFree() {
	m.mu.Lock()
	m.policy = FreePolicy()
	m.claims = nil
	m.verified = false
	m.mu.Unlock()
}

// Snapshot returns a read-only snapshot for frontend UI consumption.
func (m *Manager) Snapshot(usage map[string]int) Snapshot {
	m.mu.RLock()
	defer m.mu.RUnlock()
	p := m.policy.Clone()
	var exp int64
	if m.claims != nil {
		exp = m.claims.ExpiresAt
	}
	source := "free"
	var planExp int64
	if m.claims != nil {
		source = licenseSource(*m.claims, p.Plan)
		planExp = m.claims.PlanExpiresAt
	}
	remaining := 0
	if source == "trial" && planExp > 0 {
		remaining = remainingDays(m.now(), planExp)
	}
	return Snapshot{
		Plan:          p.Plan,
		Source:        source,
		Verified:      m.verified,
		DeviceID:      DeviceID(),
		ExpiresAt:     exp,
		PlanExpiresAt: planExp,
		RemainingDays: remaining,
		Features:      p.Features,
		Quotas:        p.Quotas,
		Usage:         usage,
	}
}

func licenseSource(claims LicenseClaims, plan Plan) string {
	switch strings.TrimSpace(claims.Source) {
	case "trial", "paid", "free":
		return claims.Source
	}
	if plan == PlanFree {
		return "free"
	}
	return "paid"
}

func remainingDays(now time.Time, expUnix int64) int {
	exp := time.Unix(expUnix, 0)
	if !exp.After(now) {
		return 0
	}
	d := exp.Sub(now)
	days := int(d / (24 * time.Hour))
	if d%(24*time.Hour) != 0 {
		days++
	}
	if days < 1 {
		return 1
	}
	return days
}

func tightenPolicy(base Policy, claims LicenseClaims) Policy {
	for key, enabled := range claims.Features {
		if !enabled {
			base.Features[key] = false
		}
	}
	for key, claimed := range claims.Quotas {
		current, ok := base.Quotas[key]
		if !ok {
			continue
		}
		if current == UnlimitedQuota {
			if claimed >= 0 {
				base.Quotas[key] = claimed
			}
			continue
		}
		if claimed >= 0 && claimed < current {
			base.Quotas[key] = claimed
		}
	}
	return base
}
