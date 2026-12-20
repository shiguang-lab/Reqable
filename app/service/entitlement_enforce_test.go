package service

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestFreePlanBlocksPaidRuntimeFeatures(t *testing.T) {
	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	t.Cleanup(c.Shutdown)

	if err := c.CaptureService.ReplayBatch([]string{"missing"}, "none", false, 2, 0, 0); err == nil || !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED:pro:replay.loop") {
		t.Fatalf("expected replay loop to require pro, got %v", err)
	}
	if err := c.CaptureService.CheckCompareLimit(3); err == nil || !strings.Contains(err.Error(), "ERR_QUOTA_EXCEEDED:diff.max_items:2") {
		t.Fatalf("expected compare limit 2, got %v", err)
	}
	if _, err := c.ProxyService.SetSecondaryProxy("socks5://127.0.0.1:1080"); err == nil || !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED:pro:proxy.secondary_multi") {
		t.Fatalf("expected socks secondary proxy to require pro, got %v", err)
	}
	if res := c.ToolboxService.GenerateRSA(2048); res.Error == "" || !strings.Contains(res.Error, "ERR_PLAN_REQUIRED:pro:toolbox.advanced") {
		t.Fatalf("expected RSA toolbox to require pro, got %#v", res)
	}
	if res := c.ToolboxService.JWTSign("HS256", "secret", `{"alg":"HS256"}`, `{"sub":"1"}`); res.Error == "" || !strings.Contains(res.Error, "ERR_PLAN_REQUIRED:pro:toolbox.advanced") {
		t.Fatalf("expected JWT sign to require pro, got %#v", res)
	}

	_, err = c.ProxyService.SetInterceptionConfig(model.InterceptionConfig{
		TurboMode:  true,
		Throttling: model.ThrottlingConfig{Enabled: true, LatencyMs: 42},
	})
	if err == nil {
		t.Fatal("expected free plan to reject turbo mode")
	}

	grantPlanForTest(t, c.Entitlement, "pro")
	c.reapplyEntitlements()
	if _, err := c.ProxyService.SetInterceptionConfig(model.InterceptionConfig{
		SSLProxyingEnabled: true,
		TurboMode:          true,
		Throttling:         model.ThrottlingConfig{Enabled: true, LatencyMs: 42},
	}); err != nil {
		t.Fatalf("pro should allow turbo and custom throttling: %v", err)
	}
	c.Entitlement.ResetToFree()
	c.reapplyEntitlements()
	effective := c.ProxySrv.Interception().GetEffectiveConfig()
	if effective.TurboMode || effective.Throttling.Enabled {
		t.Fatalf("downgrade must stop turbo and custom throttling at runtime: %+v", effective)
	}
	raw := c.ProxySrv.Interception().GetConfig()
	if !raw.TurboMode || !raw.Throttling.Enabled {
		t.Fatal("downgrade must keep the saved raw interception config")
	}
}

func TestHistoryReadHonorsRetention(t *testing.T) {
	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	t.Cleanup(c.Shutdown)

	old := time.Now().AddDate(0, 0, -20).UnixMilli()
	if err := c.Store.SaveDebugSession(model.DebugSessionMeta{
		ID: "old-session", StartedAt: old, EndedAt: old + 1000, RecordCount: 1,
	}, []*model.TrafficRecord{{ID: "1", Method: "GET", URL: "https://example.com"}}); err != nil {
		t.Fatalf("SaveDebugSession: %v", err)
	}
	if _, err := c.WorkspaceService.LoadDebugHistorySessionItems("old-session"); err == nil || !strings.Contains(err.Error(), "ERR_QUOTA_EXCEEDED:history.retention_days:") {
		t.Fatalf("expected expired history read to fail, got %v", err)
	}
}

func TestLocalAPIRejectsNonLoopbackAndFreePlan(t *testing.T) {
	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	t.Cleanup(c.Shutdown)
	api := &LocalAPI{Rewrite: c.RewriteService, Entitlement: c.Entitlement}

	req := httptest.NewRequest(http.MethodGet, "/capture/rewrite/list", nil)
	req.RemoteAddr = "192.0.2.8:9999"
	w := httptest.NewRecorder()
	if !api.Serve(w, req) || w.Code != http.StatusForbidden {
		t.Fatalf("non-loopback local API status = %d", w.Code)
	}

	req = httptest.NewRequest(http.MethodGet, "/capture/rewrite/list", nil)
	req.RemoteAddr = "127.0.0.1:9999"
	w = httptest.NewRecorder()
	if !api.Serve(w, req) || w.Code != http.StatusForbidden {
		t.Fatalf("free plan local API status = %d body=%s", w.Code, w.Body.String())
	}
}

func TestFreePlanCannotEnableDataMasking(t *testing.T) {
	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Shutdown)
	prefs := c.SettingsService.GetPrefs()
	on := true
	prefs.DataMasking = &on
	if _, err := c.SettingsService.UpdatePrefs(prefs); err == nil || !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED:pro:privacy.data_masking") {
		t.Fatalf("expected data masking to require pro, got %v", err)
	}
}
