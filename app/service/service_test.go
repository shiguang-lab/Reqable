package service

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/model"
)

func grantPlanForTest(t *testing.T, mgr *entitlement.Manager, plan string) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	mgr.Verifier().SetPublicKeys(map[string]ed25519.PublicKey{"test": pub})
	hdr, _ := json.Marshal(map[string]string{"alg": "EdDSA", "typ": "JWT", "kid": "test"})
	now := time.Now().Unix()
	pay, _ := json.Marshal(entitlement.LicenseClaims{
		Issuer:    "https://shiguanglab.com",
		Audience:  "askable-desktop",
		Subject:   "test-user",
		DeviceID:  entitlement.DeviceID(),
		Plan:      plan,
		IssuedAt:  now - 60,
		ExpiresAt: now + 3600,
	})
	input := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pay)
	tok := input + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, []byte(input)))
	if err := mgr.ApplyLicenseToken(tok); err != nil {
		t.Fatalf("grantPlanForTest: %v", err)
	}
}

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
	grantPlanForTest(t, c2.Entitlement, "pro")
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
	mutatePrefs(c.Prefs, func(p *model.AppPrefs) {
		p.ProxyHost = "" // simulate blank host preference
	})

	if _, err := c.ProxyService.SetOverrideSystemProxy(true); err != nil {
		t.Fatalf("SetOverrideSystemProxy: %v", err)
	}
	if !fake.enabled || fake.enabledHost != "127.0.0.1" {
		t.Fatalf("expected system proxy host fallback to 127.0.0.1, got %q (enabled=%v)", fake.enabledHost, fake.enabled)
	}
}

func TestProxyEnabledRestoredOnRelaunch(t *testing.T) {
	occupier, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("reserve port: %v", err)
	}
	port := occupier.Addr().(*net.TCPAddr).Port
	_ = occupier.Close()

	dir := t.TempDir()
	c1, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	mutatePrefs(c1.Prefs, func(p *model.AppPrefs) {
		p.ProxyHost = "127.0.0.1"
		p.ProxyPort = port
	})
	c1.ProxyService.sysProxy = &fakeSysProxy{}
	if _, err := c1.ProxyService.Start(); err != nil {
		t.Fatalf("Start: %v", err)
	}
	if !readPrefsSnapshot(c1.Prefs).ProxyEnabled {
		t.Fatalf("expected ProxyEnabled=true after Start")
	}
	c1.Shutdown()

	c2, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("relaunch NewContainer: %v", err)
	}
	defer c2.Shutdown()
	st := c2.ProxyService.GetStatus()
	if !readPrefsSnapshot(c2.Prefs).ProxyEnabled || !st.Running {
		t.Fatalf("expected proxy auto-started on relaunch, prefs.ProxyEnabled=%v st=%#v", readPrefsSnapshot(c2.Prefs).ProxyEnabled, st)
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
	mutatePrefs(c.Prefs, func(p *model.AppPrefs) {
		p.ProxyPort = 0 // use ephemeral port so Start never conflicts
	})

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
	if !readPrefsSnapshot(c.Prefs).AutoSystemProxy {
		t.Fatalf("expected AutoSystemProxy to remain true after Stop()")
	}
}

func TestStartStealsLocalhostFromWildcardOccupier(t *testing.T) {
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
	mutatePrefs(c.Prefs, func(p *model.AppPrefs) {
		p.ProxyHost = "127.0.0.1"
		p.ProxyPort = port
	})

	st, err := c.ProxyService.Start()
	if err != nil {
		t.Fatalf("expected 127.0.0.1 bind to succeed while 0.0.0.0 is occupied, got st=%#v err=%v", st, err)
	}
	if !st.Running {
		t.Fatalf("expected proxy running after localhost steal, got st=%#v", st)
	}
}

func TestStartDetectsPortConflictWhenWildcardAndLocalhostTaken(t *testing.T) {
	wild, err := net.Listen("tcp4", "0.0.0.0:0")
	if err != nil {
		t.Fatalf("listen wildcard: %v", err)
	}
	defer wild.Close()
	port := wild.Addr().(*net.TCPAddr).Port

	local, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatalf("listen localhost: %v", err)
	}
	defer local.Close()

	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	fake := &fakeSysProxy{}
	c.ProxyService.sysProxy = fake
	mutatePrefs(c.Prefs, func(p *model.AppPrefs) {
		p.ProxyHost = "127.0.0.1"
		p.ProxyPort = port
	})

	st, err := c.ProxyService.Start()
	if err == nil || !strings.Contains(err.Error(), "已被占用") {
		t.Fatalf("expected port conflict error, got st=%#v err=%v", st, err)
	}
	if st.Running || fake.enabled {
		t.Fatalf("expected proxy and sysproxy inactive on port conflict, got st=%#v fake.enabled=%v", st, fake.enabled)
	}
}

func TestDefaultPrefersLANHostAndFiltersFakeIP(t *testing.T) {
	if model.DefaultPrefs().LocalhostOnly {
		t.Fatalf("expected DefaultPrefs().LocalhostOnly=false so LAN IP is used by default")
	}
	if !isBenchmarkFakeIP(net.ParseIP("198.18.0.1")) || !isBenchmarkFakeIP(net.ParseIP("198.19.255.254")) {
		t.Fatalf("expected RFC 2544 Clash FakeIP range 198.18.0.0/15 to be detected")
	}
	if isBenchmarkFakeIP(net.ParseIP("192.168.5.2")) || isBenchmarkFakeIP(net.ParseIP("100.107.66.77")) {
		t.Fatalf("unexpected FakeIP match for real LAN or Tailscale IP")
	}

	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	for _, ip := range c.ProxyService.ListLocalIPs() {
		if isBenchmarkFakeIP(net.ParseIP(ip)) {
			t.Fatalf("ListLocalIPs leaked FakeIP %s", ip)
		}
	}

	if lan := detectLANIPv4(); lan != "" {
		st, err := c.ProxyService.SetDisplayHost("198.18.0.1")
		if err != nil {
			t.Fatalf("SetDisplayHost: %v", err)
		}
		if st.Host != lan {
			t.Fatalf("expected FakeIP display host to fall back to %s, got %s", lan, st.Host)
		}
		st, err = c.ProxyService.SetDisplayHost("127.0.0.1")
		if err != nil {
			t.Fatalf("SetDisplayHost loopback: %v", err)
		}
		if st.Host != lan {
			t.Fatalf("expected loopback display host to fall back to %s, got %s", lan, st.Host)
		}
	}

	c.ProxyService.sysProxy = &fakeSysProxy{}
	mutatePrefs(c.Prefs, func(p *model.AppPrefs) {
		p.ProxyPort = 0
		p.LocalhostOnly = false
	})
	st, err := c.ProxyService.Start()
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if h, _, _ := net.SplitHostPort(c.ProxySrv.Addr()); h != "0.0.0.0" {
		t.Fatalf("expected default bind 0.0.0.0, got %s (status host=%s)", c.ProxySrv.Addr(), st.Host)
	}

	next := readPrefsSnapshot(c.Prefs)
	next.LocalhostOnly = true
	if _, err := c.SettingsService.UpdatePrefs(next); err != nil {
		t.Fatalf("UpdatePrefs localhostOnly=true: %v", err)
	}
	if h, _, _ := net.SplitHostPort(c.ProxySrv.Addr()); h != "127.0.0.1" {
		t.Fatalf("expected rebound listener 127.0.0.1, got %s", c.ProxySrv.Addr())
	}
	if got := c.ProxyService.GetStatus().Host; got != "127.0.0.1" {
		t.Fatalf("expected status host 127.0.0.1 while LocalhostOnly=true, got %s", got)
	}

	next.LocalhostOnly = false
	if _, err := c.SettingsService.UpdatePrefs(next); err != nil {
		t.Fatalf("UpdatePrefs localhostOnly=false: %v", err)
	}
	if h, _, _ := net.SplitHostPort(c.ProxySrv.Addr()); h != "0.0.0.0" {
		t.Fatalf("expected rebound listener 0.0.0.0, got %s", c.ProxySrv.Addr())
	}
	if lan := detectLANIPv4(); lan != "" && c.ProxyService.GetStatus().Host != lan {
		t.Fatalf("expected status host restored to %s, got %s", lan, c.ProxyService.GetStatus().Host)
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

func TestCaptureServiceStripKnownIconsAndOnDemandRaw(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	id1, seq1 := c.Capture.NextID()
	c.Capture.Upsert(&model.TrafficRecord{
		ID:          id1,
		Sequence:    seq1,
		Method:      "POST",
		Scheme:      "https",
		Host:        "api.example.com",
		Port:        "443",
		Path:        "/v1/submit",
		RawQuery:    "a=1",
		URL:         "https://api.example.com/v1/submit?a=1",
		Protocol:    "HTTP/1.1",
		StatusCode:  201,
		StatusText:  "201 Created",
		State:       model.StateCompleted,
		AppName:     "Askable",
		AppID:       "com.askable.app",
		AppIcon:     "data:image/png;base64,BBBB",
		ReqHeaders:  []model.HeaderEntry{{Key: "Content-Type", Value: "application/json"}},
		ReqBodyText: `{"ok":true}`,
		RespHeaders: []model.HeaderEntry{{Key: "Content-Type", Value: "application/json"}},
		RespBodyText: `{"id":1}`,
		RespBodySize: 8,
	})

	res := c.CaptureService.QueryTraffic(model.FilterQuery{
		KnownAppIcons: []string{"com.askable.app"},
	})
	if len(res.Workbench.Applications) != 1 || res.Workbench.Applications[0].AppIcon != "" {
		t.Fatalf("expected known app icon stripped from Workbench, got %#v", res.Workbench.Applications)
	}

	detail, err := c.CaptureService.GetRecordDetail(id1)
	if err != nil {
		t.Fatalf("GetRecordDetail: %v", err)
	}
	if !strings.Contains(detail.ReqRaw, "POST /v1/submit?a=1 HTTP/1.1") || !strings.Contains(detail.ReqRaw, `{"ok":true}`) {
		t.Fatalf("expected ReqRaw built on demand, got %q", detail.ReqRaw)
	}
	if !strings.Contains(detail.RespRaw, "HTTP/1.1 201 Created") || !strings.Contains(detail.RespRaw, `{"id":1}`) {
		t.Fatalf("expected RespRaw built on demand, got %q", detail.RespRaw)
	}
}

func TestContainerBlobStorePersistenceAndParkedSessions(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}

	largeBody := `{"payload":"` + strings.Repeat("z", 8192) + `"}`
	id1, seq1 := c.Capture.NextID()
	c.Capture.Upsert(&model.TrafficRecord{
		ID:           id1,
		Sequence:     seq1,
		Method:       "POST",
		Scheme:       "https",
		Host:         "api.example.com",
		Port:         "443",
		Path:         "/v1/large",
		URL:          "https://api.example.com/v1/large",
		Protocol:     "HTTP/1.1",
		StatusCode:   200,
		StatusText:   "200 OK",
		State:        model.StateCompleted,
		AppName:      "Askable",
		AppID:        "com.askable.app",
		ReqBody:      []byte(`{"hello":"world"}`),
		ReqBodyText:  `{"hello":"world"}`,
		RespBodyText: largeBody,
		RespBodySize: int64(len(largeBody)),
	})

	// Incremental QueryTraffic + Workbench cache check.
	q1 := c.CaptureService.QueryTraffic(model.FilterQuery{})
	if q1.TotalCount != 1 || len(q1.Items) != 1 || q1.Version == 0 {
		t.Fatalf("unexpected initial QueryTraffic: %#v", q1)
	}
	q2 := c.CaptureService.QueryTraffic(model.FilterQuery{
		SinceVersion:      q1.Version,
		KnownWorkbenchVer: q1.Version,
	})
	if !q2.Incremental || !q2.WorkbenchUnchanged || len(q2.Items) != 0 {
		t.Fatalf("expected empty incremental QueryTraffic, got %#v", q2)
	}

	// Create parked session on backend -> only summaries returned; record hydrated on demand.
	parked, err := c.WorkspaceService.CreateParkedSession([]string{id1})
	if err != nil || parked.SessionID == "" || len(parked.Items) != 1 {
		t.Fatalf("CreateParkedSession failed: res=%#v err=%v", parked, err)
	}
	parkedRec, err := c.WorkspaceService.LoadParkedSessionRecord(parked.SessionID, id1)
	if err != nil || parkedRec == nil || parkedRec.RespBodyText != largeBody {
		t.Fatalf("LoadParkedSessionRecord failed: rec=%#v err=%v", parkedRec, err)
	}

	// Add second record to live capture, then swap parked session into live capture via ActivateParkedSession.
	id2, seq2 := c.Capture.NextID()
	c.Capture.Upsert(&model.TrafficRecord{
		ID:         id2,
		Sequence:   seq2,
		Method:     "GET",
		Scheme:     "https",
		Host:       "live.example.com",
		Path:       "/ping",
		URL:        "https://live.example.com/ping",
		Protocol:   "HTTP/1.1",
		StatusCode: 204,
		State:      model.StateCompleted,
	})
	swapped, err := c.WorkspaceService.ActivateParkedSession(parked.SessionID, "")
	if err != nil || swapped.SessionID == "" || len(swapped.Items) != 2 {
		t.Fatalf("ActivateParkedSession failed: swapped=%#v err=%v", swapped, err)
	}
	if err := c.WorkspaceService.DeleteParkedSession(swapped.SessionID); err != nil {
		t.Fatalf("DeleteParkedSession: %v", err)
	}

	// Restart container and verify hydrated largeBody persisted cleanly into capture.json.gz.
	c.Shutdown()
	c2, err := NewContainer(dir)
	if err != nil {
		t.Fatalf("NewContainer reload: %v", err)
	}
	defer c2.Shutdown()
	reloaded, err := c2.CaptureService.GetRecordDetail(id1)
	if err != nil || reloaded.RespBodyText != largeBody {
		t.Fatalf("expected largeBody persisted across restart, got len=%d err=%v", len(reloaded.RespBodyText), err)
	}

	// Verify WAL + indexed debug_history layout (and no monolithic capture.json.gz).
	if _, err := os.Stat(filepath.Join(dir, "live_meta.jsonl")); err != nil {
		t.Fatalf("expected live_meta.jsonl: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "live_blobs.dat")); err != nil {
		t.Fatalf("expected live_blobs.dat: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "capture.json.gz")); !os.IsNotExist(err) {
		t.Fatalf("expected capture.json.gz absent after WAL persistence, err=%v", err)
	}

	history, err := c2.WorkspaceService.ListDebugHistory()
	if err != nil || len(history) == 0 {
		t.Fatalf("expected debug history sessions, got %#v err=%v", history, err)
	}
	histID := history[0].ID
	if _, err := os.Stat(filepath.Join(dir, "debug_history", histID, "meta.jsonl")); err != nil {
		t.Fatalf("expected indexed debug_history meta.jsonl: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "debug_history", histID, "blobs.dat")); err != nil {
		t.Fatalf("expected indexed debug_history blobs.dat: %v", err)
	}
	items, err := c2.WorkspaceService.LoadDebugHistorySessionItems(histID)
	if err != nil || len(items) == 0 {
		t.Fatalf("LoadDebugHistorySessionItems failed: %v", err)
	}
	histRec, err := c2.WorkspaceService.LoadDebugHistoryRecord(histID, items[0].ID)
	if err != nil || histRec == nil || histRec.RespBodyText != largeBody {
		t.Fatalf("expected on-demand hydrated debug history record with largeBody, got err=%v", err)
	}

	// Bookmark add + ClearBookmarkFolder cache coherence check.
	if _, err := c2.CaptureService.AddBookmark("", "api.example.com", ""); err != nil {
		t.Fatalf("AddBookmark: %v", err)
	}
	qBM := c2.CaptureService.QueryTraffic(model.FilterQuery{})
	if len(qBM.Workbench.Bookmarks) == 0 || len(qBM.Workbench.Bookmarks[0].Items) != 1 || qBM.Workbench.Bookmarks[0].Items[0].Count != 1 {
		t.Fatalf("expected bookmark count 1, got %#v", qBM.Workbench.Bookmarks)
	}
	if _, err := c2.CaptureService.ClearBookmarkFolder(""); err != nil {
		t.Fatalf("ClearBookmarkFolder: %v", err)
	}
	qBMCleared := c2.CaptureService.QueryTraffic(model.FilterQuery{})
	if len(qBMCleared.Workbench.Bookmarks) == 0 || len(qBMCleared.Workbench.Bookmarks[0].Items) != 0 {
		t.Fatalf("expected bookmark folder cleared in cached nodes, got %#v", qBMCleared.Workbench.Bookmarks)
	}
}
