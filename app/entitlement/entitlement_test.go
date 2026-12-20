package entitlement

import (
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func signTestToken(t *testing.T, priv ed25519.PrivateKey, kid string, claims LicenseClaims) string {
	t.Helper()
	hdrBytes, _ := json.Marshal(tokenHeader{Alg: "EdDSA", Typ: "JWT", Kid: kid})
	payBytes, _ := json.Marshal(claims)
	input := base64.RawURLEncoding.EncodeToString(hdrBytes) + "." + base64.RawURLEncoding.EncodeToString(payBytes)
	sig := ed25519.Sign(priv, []byte(input))
	return input + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestFreePolicyDefaults(t *testing.T) {
	m := NewManager(t.TempDir())
	if m.Plan() != PlanFree {
		t.Fatalf("expected free plan, got %s", m.Plan())
	}
	if err := m.CheckQuota(QuotaRewriteActiveRules, 3); err != nil {
		t.Fatalf("free plan should allow 3 rewrite rules: %v", err)
	}
	if err := m.CheckQuota(QuotaRewriteActiveRules, 4); err == nil || !strings.HasPrefix(err.Error(), "ERR_QUOTA_EXCEEDED:") {
		t.Fatalf("expected quota exceeded on 4th rewrite rule, got %v", err)
	}
	if err := m.RequireFeature(FeatureLocalAPI); err == nil || err.Error() != "ERR_PLAN_REQUIRED:ultra:local_api.rewrite" {
		t.Fatalf("expected ultra plan error for LocalAPI, got %v", err)
	}
}

func TestVerifyAndApplyLicenseToken(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	m := NewManager(dir)
	m.Verifier().SetPublicKeys(map[string]ed25519.PublicKey{"k1": pub})

	now := time.Now().Unix()
	tok := signTestToken(t, priv, "k1", LicenseClaims{
		Issuer:    expectedIssuer,
		Audience:  expectedAudience,
		Subject:   "user-1",
		DeviceID:  DeviceID(),
		Plan:      "pro",
		IssuedAt:  now - 60,
		ExpiresAt: now + 3600,
	})
	if err := m.ApplyLicenseToken(tok); err != nil {
		t.Fatalf("expected valid token to apply: %v", err)
	}
	if m.Plan() != PlanPro {
		t.Fatalf("expected pro plan, got %s", m.Plan())
	}
	if err := m.CheckQuota(QuotaRewriteActiveRules, 100); err != nil {
		t.Fatalf("pro plan should have unlimited rewrite rules: %v", err)
	}

	// Tampered payload must downgrade back to Free.
	parts := strings.Split(tok, ".")
	parts[1] = base64.RawURLEncoding.EncodeToString([]byte(`{"iss":"https://shiguanglab.com","aud":"askable-desktop","sub":"user-1","plan":"ultra","iat":1,"exp":9999999999}`))
	if err := m.ApplyLicenseToken(strings.Join(parts, ".")); err == nil {
		t.Fatal("expected tampered token to fail verification")
	}
	if m.Plan() != PlanFree {
		t.Fatalf("expected downgrade to free on verification failure, got %s", m.Plan())
	}
}

func TestClampInterceptionConfig(t *testing.T) {
	cfg := model.DefaultInterceptionConfig()
	cfg.TurboMode = true
	cfg.GatewayRules = []model.GatewayRule{
		{ID: "1", Enabled: true},
		{ID: "2", Enabled: true},
		{ID: "3", Enabled: true},
		{ID: "4", Enabled: true},
	}
	clamped := ClampInterceptionConfig(cfg, FreePolicy())
	if clamped.TurboMode {
		t.Fatal("free policy must disable TurboMode")
	}
	enabled := 0
	for _, r := range clamped.GatewayRules {
		if r.Enabled {
			enabled++
		}
	}
	if enabled != 3 {
		t.Fatalf("expected 3 enabled gateway rules after clamp, got %d", enabled)
	}
}

func TestMCPCallDailyLimit(t *testing.T) {
	m := NewManager(t.TempDir())
	for i := 0; i < 20; i++ {
		if err := m.CheckMCPCall("capture_record_filter"); err != nil {
			t.Fatalf("call %d should succeed: %v", i, err)
		}
	}
	if err := m.CheckMCPCall("capture_record_filter"); err == nil {
		t.Fatal("21st MCP call should exceed free daily limit")
	}
	if err := m.CheckMCPCall("capture_record_delete"); err == nil || !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED:pro:") {
		t.Fatalf("write tool should require pro: %v", err)
	}
}

func TestRS256AndDefaultProductionKeyLoaded(t *testing.T) {
	m := NewManager(t.TempDir())
	if m.Verifier().rsaKeys["sg-auth-2026-01"] == nil {
		t.Fatal("expected built-in production RSA key sg-auth-2026-01 to be loaded")
	}

	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	m.Verifier().SetRSAPublicKeys(map[string]*rsa.PublicKey{"rsa-test": &priv.PublicKey})

	hdr, _ := json.Marshal(tokenHeader{Alg: "RS256", Typ: "JWT", Kid: "rsa-test"})
	now := time.Now().Unix()
	pay, _ := json.Marshal(LicenseClaims{
		Issuer:       expectedIssuer,
		Audience:     "askable",
		Subject:      "user-rs256",
		Entitlements: []string{"askable:pro"},
		IssuedAt:     now - 30,
		ExpiresAt:    now + 3600,
	})
	input := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pay)
	digest := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	tok := input + "." + base64.RawURLEncoding.EncodeToString(sig)

	if err := m.ApplyLicenseToken(tok); err == nil {
		t.Fatal("OAuth access token must not unlock a desktop plan")
	}
	if m.Plan() != PlanFree {
		t.Fatalf("expected free plan after rejecting OAuth token, got %s", m.Plan())
	}
}

func TestDesktopLicenseRequiresDeviceAndCannotWiden(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	m := NewManager(t.TempDir())
	m.Verifier().SetPublicKeys(map[string]ed25519.PublicKey{"k1": pub})
	now := time.Now().Unix()

	missingDevice := signTestToken(t, priv, "k1", LicenseClaims{
		Issuer: expectedIssuer, Audience: expectedAudience, Subject: "user-1",
		Plan: "ultra", IssuedAt: now - 10, ExpiresAt: now + 3600,
	})
	if err := m.ApplyLicenseToken(missingDevice); err == nil {
		t.Fatal("desktop license without device_id must be rejected")
	}

	tok := signTestToken(t, priv, "k1", LicenseClaims{
		Issuer: expectedIssuer, Audience: expectedAudience, Subject: "user-1",
		DeviceID: DeviceID(), Plan: "free", IssuedAt: now - 10, ExpiresAt: now + 3600,
		Features: map[string]bool{FeatureLocalAPI: true},
		Quotas:   map[string]int{QuotaRewriteActiveRules: -1},
	})
	if err := m.ApplyLicenseToken(tok); err != nil {
		t.Fatalf("apply free license: %v", err)
	}
	if err := m.RequireFeature(FeatureLocalAPI); err == nil {
		t.Fatal("signed features must not widen the free plan")
	}
	if err := m.CheckQuota(QuotaRewriteActiveRules, 4); err == nil {
		t.Fatal("signed quotas must not widen the free plan")
	}
}

func TestTrialLicenseIsProWithOneDevice(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	m := NewManager(t.TempDir())
	m.Verifier().SetPublicKeys(map[string]ed25519.PublicKey{"k1": pub})
	now := time.Now().Unix()
	tok := signTestToken(t, priv, "k1", LicenseClaims{
		Issuer: expectedIssuer, Audience: expectedAudience, Subject: "user-1",
		DeviceID: DeviceID(), Plan: "pro", Source: "trial", PlanExpiresAt: now + 3*24*3600,
		IssuedAt: now - 10, ExpiresAt: now + 3600,
		Quotas: map[string]int{QuotaDevicesMax: 1},
	})
	if err := m.ApplyLicenseToken(tok); err != nil {
		t.Fatalf("apply trial license: %v", err)
	}
	if m.Plan() != PlanPro {
		t.Fatalf("trial should enforce pro, got %s", m.Plan())
	}
	if err := m.RequireFeature(FeatureLocalAPI); err == nil {
		t.Fatal("trial must not unlock ultra features")
	}
	if m.QuotaLimit(QuotaDevicesMax) != 1 {
		t.Fatalf("trial device quota = %d, want 1", m.QuotaLimit(QuotaDevicesMax))
	}
	snap := m.Snapshot(nil)
	if snap.Source != "trial" || snap.RemainingDays != 3 || snap.PlanExpiresAt == 0 {
		t.Fatalf("unexpected trial snapshot: %+v", snap)
	}
}

func TestClampCustomThrottlingAndSSL(t *testing.T) {
	cfg := model.DefaultInterceptionConfig()
	cfg.Throttling = model.ThrottlingConfig{Enabled: true, LatencyMs: 42}
	cfg.SSLProxyProfiles = append(cfg.SSLProxyProfiles,
		model.SSLProxyProfile{ID: "custom-1", Name: "c1"},
		model.SSLProxyProfile{ID: "custom-2", Name: "c2"},
		model.SSLProxyProfile{ID: "custom-3", Name: "c3"},
		model.SSLProxyProfile{ID: "custom-4", Name: "c4"},
	)
	cfg.SSLProxyActiveID = "custom-4"
	clamped := ClampInterceptionConfig(cfg, FreePolicy())
	if clamped.Throttling.Enabled {
		t.Fatal("free policy must disable custom throttling")
	}
	custom := 0
	for _, p := range clamped.SSLProxyProfiles {
		if !isBuiltinSSLProfile(p.ID) {
			custom++
		}
	}
	if custom != 3 {
		t.Fatalf("expected 3 custom ssl profiles, got %d", custom)
	}
	if clamped.SSLProxyActiveID == "custom-4" {
		t.Fatal("dropped ssl profile must not stay active")
	}
}

func TestMCPQuotaSurvivesRestart(t *testing.T) {
	dir := t.TempDir()
	m := NewManager(dir)
	for i := 0; i < 20; i++ {
		if err := m.CheckMCPCall("capture_record_filter"); err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
	}
	restarted := NewManager(dir)
	if err := restarted.CheckMCPCall("capture_record_filter"); err == nil {
		t.Fatal("daily MCP quota must survive process restart")
	}
	if err := restarted.CheckMCPCall("not_a_real_tool"); err == nil || !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED:ultra:") {
		t.Fatalf("unknown MCP tool must require ultra, got %v", err)
	}
}
