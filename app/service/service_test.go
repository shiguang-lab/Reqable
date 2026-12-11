package service

import (
	"net"
	"strings"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestContainerWorkbenchAndRewritePersistence(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	cfg, err := c.RewriteService.SaveRule(model.RewriteRule{
		Name:      "Mock API",
		IsEnabled: true,
		Method:    "GET",
		URL:       "https://api.demo.local/*",
		Wildcard:  true,
		Action: model.RewriteAction{
			Type:              model.RewriteReplaceResponse,
			StatusLineEnabled: true,
			Code:              200,
			BodyEnabled:       true,
			Body:              model.RewriteReplaceBody{Type: model.RewriteBodyText, Payload: `{"ok":true}`},
		},
	})
	if err != nil {
		t.Fatalf("SaveRule: %v", err)
	}
	if len(cfg.Rules) != 1 {
		t.Fatalf("expected 1 rule, got %d", len(cfg.Rules))
	}

	// Re-open container on same dataDir to verify persistence
	c2, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer reload: %v", err)
	}
	defer c2.Shutdown()

	reloaded := c2.RewriteService.GetConfig()
	if len(reloaded.Rules) != 1 || reloaded.Rules[0].Name != "Mock API" {
		t.Fatalf("expected persisted rewrite rule after reload, got %#v", reloaded.Rules)
	}

	// Verify InterceptionConfig persistence and System Proxy host fallback
	ic, err := c2.ProxyService.SetInterceptionConfig(model.InterceptionConfig{
		SSLProxyingEnabled: false,
		TurboMode:          true,
		Throttling:         model.ThrottlingConfig{Enabled: true, LatencyMs: 42},
	})
	if err != nil || ic.SSLProxyingEnabled || !ic.TurboMode {
		t.Fatalf("SetInterceptionConfig failed: %#v err=%v", ic, err)
	}
	c3, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer reload 3: %v", err)
	}
	defer c3.Shutdown()
	gotIC := c3.ProxyService.GetInterceptionConfig()
	if gotIC.SSLProxyingEnabled || !gotIC.TurboMode || gotIC.Throttling.LatencyMs != 42 {
		t.Fatalf("expected persisted interception config, got %#v", gotIC)
	}
}

type fakeSysProxy struct {
	enabledHost string
	enabledPort int
	enabled     bool
}

func (f *fakeSysProxy) Enable(host string, port int) error {
	f.enabledHost = host
	f.enabledPort = port
	f.enabled = true
	return nil
}

func (f *fakeSysProxy) Disable() error {
	f.enabled = false
	return nil
}

func (f *fakeSysProxy) IsEnabled(host string, port int) bool {
	return f.enabled && f.enabledHost == host && f.enabledPort == port
}

func TestSystemProxyHostFallback(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	fake := &fakeSysProxy{}
	c.ProxyService.sysProxy = fake
	c.Prefs.ProxyHost = "" // simulate blank host preference

	if _, err := c.ProxyService.SetOverrideSystemProxy(true); err != nil {
		t.Fatalf("SetOverrideSystemProxy: %v", err)
	}
	if !fake.enabled || fake.enabledHost != "127.0.0.1" {
		t.Fatalf("expected system proxy host fallback to 127.0.0.1, got %q (enabled=%v)", fake.enabledHost, fake.enabled)
	}
}

func TestAutoSystemProxyLifecycleOnStartAndStop(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	fake := &fakeSysProxy{}
	c.ProxyService.sysProxy = fake
	c.Prefs.ProxyPort = 0 // use ephemeral port so Start never conflicts

	// Default AutoSystemProxy=true: stopped -> sysProxy disabled
	if c.ProxyService.GetStatus().OverrideSystemProxy {
		t.Fatalf("expected OverrideSystemProxy=false before Start")
	}

	// Start() automatically enables system proxy
	st, err := c.ProxyService.Start()
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if !st.Running || !st.OverrideSystemProxy || !fake.enabled {
		t.Fatalf("expected Start() to auto-enable system proxy, got st=%#v fake.enabled=%v", st, fake.enabled)
	}

	// Stop() automatically disables system proxy while keeping AutoSystemProxy=true
	stStop, err := c.ProxyService.Stop()
	if err != nil {
		t.Fatalf("Stop: %v", err)
	}
	if stStop.Running || stStop.OverrideSystemProxy || fake.enabled {
		t.Fatalf("expected Stop() to auto-disable system proxy, got st=%#v fake.enabled=%v", stStop, fake.enabled)
	}
	if !c.Prefs.AutoSystemProxy {
		t.Fatalf("expected AutoSystemProxy to remain true after Stop()")
	}
}

func TestStartDetectsIPv4PortConflict(t *testing.T) {
	occupier, err := net.Listen("tcp4", "0.0.0.0:0")
	if err != nil {
		t.Fatalf("listen tcp4: %v", err)
	}
	defer occupier.Close()

	port := occupier.Addr().(*net.TCPAddr).Port

	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	fake := &fakeSysProxy{}
	c.ProxyService.sysProxy = fake
	c.Prefs.ProxyHost = "127.0.0.1"
	c.Prefs.ProxyPort = port

	st, err := c.ProxyService.Start()
	if err == nil || !strings.Contains(err.Error(), "已被占用") {
		t.Fatalf("expected IPv4 port conflict error, got st=%#v err=%v", st, err)
	}
	if st.Running || fake.enabled {
		t.Fatalf("expected proxy and sysproxy inactive on port conflict, got st=%#v fake.enabled=%v", st, fake.enabled)
	}
}

func TestContainerCapturePersistenceAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}

	id1, seq1 := c.Capture.NextID()
	c.Capture.Upsert(&model.TrafficRecord{
		ID:          id1,
		Sequence:    seq1,
		Method:      "GET",
		Scheme:      "https",
		Host:        "api.example.com",
		Port:        "443",
		Path:        "/v1/items",
		URL:         "https://api.example.com/v1/items",
		Protocol:    "HTTP/1.1",
		StatusCode:  200,
		State:       model.StateCompleted,
		AppName:     "Google Chrome",
		AppID:       "com.google.Chrome",
		AppIcon:     "data:image/png;base64,AAAA",
		ReqBodyText: `{"q":1}`,
		Bookmarked:  true,
		Note:        "keep-me",
	})
	c.Shutdown()

	c2, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer reload: %v", err)
	}
	res := c2.CaptureService.QueryTraffic(model.FilterQuery{})
	if res.TotalCount != 1 || len(res.Items) != 1 {
		t.Fatalf("expected 1 persisted record after restart, got total=%d len=%d", res.TotalCount, len(res.Items))
	}
	if res.Items[0].Note != "keep-me" || !res.Items[0].Bookmarked {
		t.Fatalf("expected metadata persisted, got %#v", res.Items[0])
	}
	if len(res.Workbench.Applications) != 1 || res.Workbench.Applications[0].AppIcon != "data:image/png;base64,AAAA" {
		t.Fatalf("expected AppIcon restored in Workbench, got %#v", res.Workbench.Applications)
	}
	nextID, _ := c2.Capture.NextID()
	if nextID != "2" {
		t.Fatalf("expected next sequence ID 2 after reload, got %q", nextID)
	}

	// Clearing traffic persists cleared state on restart.
	c2.CaptureService.ClearTraffic()
	c2.Shutdown()

	c3, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer reload after clear: %v", err)
	}
	defer c3.Shutdown()
	if got := c3.CaptureService.QueryTraffic(model.FilterQuery{}).TotalCount; got != 0 {
		t.Fatalf("expected 0 records after ClearTraffic + restart, got %d", got)
	}
}
