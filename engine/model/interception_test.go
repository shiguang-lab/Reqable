package model

import "testing"

func TestDefaultInterceptionConfigUsesBypassApple(t *testing.T) {
	cfg := DefaultInterceptionConfig()
	if !cfg.SSLProxyingEnabled {
		t.Fatalf("expected SSLProxyingEnabled true by default")
	}
	if cfg.SSLProxyActiveID != SSLProfileBypassAppleID {
		t.Fatalf("expected default SSLProxyActiveID %q, got %q", SSLProfileBypassAppleID, cfg.SSLProxyActiveID)
	}
	active := ActiveSSLProxyProfile(cfg)
	if active.ID != SSLProfileBypassAppleID || active.Mode != SSLProxyBypass {
		t.Fatalf("expected active profile Bypass Apple (%s, %s), got (%s, %s)",
			SSLProfileBypassAppleID, SSLProxyBypass, active.ID, active.Mode)
	}
	if !active.HideBypassTraffic {
		t.Fatalf("expected Bypass Apple HideBypassTraffic true by default")
	}
}

func TestEnsureSSLProxyProfilesFallbacks(t *testing.T) {
	cfgEnabled := InterceptionConfig{SSLProxyingEnabled: true}
	EnsureSSLProxyProfiles(&cfgEnabled)
	if cfgEnabled.SSLProxyActiveID != SSLProfileBypassAppleID {
		t.Fatalf("expected enabled config without activeId to default to %q, got %q",
			SSLProfileBypassAppleID, cfgEnabled.SSLProxyActiveID)
	}

	cfgDisabled := InterceptionConfig{SSLProxyingEnabled: false}
	EnsureSSLProxyProfiles(&cfgDisabled)
	if cfgDisabled.SSLProxyActiveID != SSLProfileBypassAllID {
		t.Fatalf("expected disabled config without activeId to map to %q, got %q",
			SSLProfileBypassAllID, cfgDisabled.SSLProxyActiveID)
	}

	cfgMissing := InterceptionConfig{SSLProxyActiveID: "nonexistent"}
	EnsureSSLProxyProfiles(&cfgMissing)
	if cfgMissing.SSLProxyActiveID != SSLProfileBypassAppleID {
		t.Fatalf("expected unknown activeId to fallback to %q, got %q",
			SSLProfileBypassAppleID, cfgMissing.SSLProxyActiveID)
	}
}
