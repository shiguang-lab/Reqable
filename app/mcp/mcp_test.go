package mcp

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/service"
	"github.com/askable/askable/engine/model"
)

func grantUltraForTest(t *testing.T, mgr *entitlement.Manager) {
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
		Plan:      "ultra",
		IssuedAt:  now - 60,
		ExpiresAt: now + 3600,
	})
	input := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pay)
	tok := input + "." + base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, []byte(input)))
	if err := mgr.ApplyLicenseToken(tok); err != nil {
		t.Fatalf("grantUltraForTest: %v", err)
	}
}

func newTestServer(t *testing.T) (*Server, *service.Container) {
	t.Helper()
	c, err := service.NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer failed: %v", err)
	}
	t.Cleanup(c.Shutdown)
	grantUltraForTest(t, c.Entitlement)
	return NewServer(c), c
}

func callToolJSON(t *testing.T, exec Executor, name string, args any) map[string]any {
	t.Helper()
	raw, err := json.Marshal(args)
	if err != nil {
		t.Fatalf("marshal args: %v", err)
	}
	res := exec.CallTool(context.Background(), name, raw)
	if res.IsError {
		t.Fatalf("tool %s returned error: %+v", name, res.Content)
	}
	if len(res.Content) == 0 {
		t.Fatalf("tool %s returned empty content", name)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(res.Content[0].Text), &out); err != nil {
		t.Fatalf("tool %s output is not JSON object: %v (%s)", name, err, res.Content[0].Text)
	}
	return out
}

func TestAllCoreToolsRegistered(t *testing.T) {
	srv, _ := newTestServer(t)
	tools := srv.ListTools()
	registered := make(map[string]bool, len(tools))
	for _, tl := range tools {
		registered[tl.Name] = true
	}

	coreTools := []string{
		"tab_list",
		"proxy_set",
		"capture_live_set_enabled",
		"capture_record_filter",
		"capture_record_get_by_id",
		"capture_record_generate_curl",
		"capture_record_compose",
		"capture_record_collection_add",
		"capture_breakpoint_get_config",
		"capture_breakpoint_set_enabled",
		"capture_breakpoint_get_by_id",
		"capture_breakpoint_create",
		"capture_breakpoint_update",
		"capture_breakpoint_delete",
		"capture_rewrite_get_config",
		"capture_rewrite_set_enabled",
		"capture_rewrite_get_by_id",
		"capture_rewrite_create",
		"capture_rewrite_update",
		"capture_rewrite_delete",
		"capture_script_get_config",
		"capture_script_set_enabled",
		"capture_script_get_by_id",
		"capture_script_create",
		"capture_script_update",
		"capture_script_delete",
		"script_framework",
		"script_template",
		"collection_list",
		"collection_structure",
		"collection_get",
		"collection_create",
		"collection_update",
		"collection_delete",
		"collection_folder_create",
		"collection_folder_get",
		"collection_api_add",
		"collection_api_create",
		"collection_api_get",
		"collection_api_update",
		"collection_api_delete",
		"collection_api_generate_curl",
		"rest_http_create_from_url",
		"rest_http_create_from_curl",
		"rest_http_update",
		"rest_websocket_create_from_url",
		"rest_websocket_update",
		"rest_grpc_update",
		"rest_raw_update",
	}
	for _, name := range coreTools {
		if !registered[name] {
			t.Errorf("missing core MCP tool: %s", name)
		}
	}
	if len(tools) <= len(coreTools) {
		t.Errorf("expected Askable extra tools in addition to 49 core tools, got %d total", len(tools))
	}
}

func TestStdioJSONRPCFlow(t *testing.T) {
	srv, _ := newTestServer(t)

	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"toolbox_hash","arguments":{"algorithm":"sha256","input":"askable"}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"tab_list","arguments":{}}}`,
	}, "\n") + "\n"

	var out bytes.Buffer
	if err := ServeStdio(context.Background(), strings.NewReader(input), &out, srv); err != nil {
		t.Fatalf("ServeStdio failed: %v", err)
	}

	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 5 {
		t.Fatalf("expected 5 JSON-RPC responses (notification has none), got %d:\n%s", len(lines), out.String())
	}

	var initResp Response
	if err := json.Unmarshal([]byte(lines[0]), &initResp); err != nil {
		t.Fatalf("unmarshal init response: %v", err)
	}
	if initResp.Error != nil {
		t.Fatalf("unexpected init error: %+v", initResp.Error)
	}

	var hashResp struct {
		Result ToolCallResult `json:"result"`
	}
	if err := json.Unmarshal([]byte(lines[3]), &hashResp); err != nil {
		t.Fatalf("unmarshal hash response: %v", err)
	}
	if hashResp.Result.IsError || len(hashResp.Result.Content) == 0 || !strings.Contains(hashResp.Result.Content[0].Text, "output") {
		t.Fatalf("unexpected toolbox_hash result: %+v", hashResp.Result)
	}
}

func TestBridgeDiscoveryAndForwarding(t *testing.T) {
	srv, c := newTestServer(t)
	bridge, err := StartBridge(c.Store.DataDir(), srv)
	if err != nil {
		t.Fatalf("StartBridge failed: %v", err)
	}
	defer bridge.Close()

	discovered, ok := DiscoverBridge(c.Store.DataDir())
	if !ok || discovered != bridge.URL() {
		t.Fatalf("DiscoverBridge = (%q, %v), want (%q, true)", discovered, ok, bridge.URL())
	}

	client := NewDiscoveringBridgeClient(c.Store.DataDir())
	tools := client.ListTools()
	if len(tools) < 49 {
		t.Fatalf("BridgeClient.ListTools returned %d tools", len(tools))
	}
	res := client.CallTool(context.Background(), "toolbox_uuid", json.RawMessage(`{}`))
	if res.IsError || len(res.Content) == 0 {
		t.Fatalf("BridgeClient.CallTool failed: %+v", res)
	}

	req, err := http.NewRequest(http.MethodGet, bridge.URL()+"/mcp/tools", nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("bridge tools without token status = %d", resp.StatusCode)
	}
}

func TestCaptureRecordLifecycleAndCollectionFlow(t *testing.T) {
	srv, c := newTestServer(t)

	c.Capture.ForceUpsert(&model.TrafficRecord{
		ID:         "101",
		Sequence:   101,
		Method:     "POST",
		Scheme:     "https",
		Host:       "api.example.com",
		Path:       "/v1/orders",
		URL:        "https://api.example.com/v1/orders",
		Protocol:   "HTTP/1.1",
		StatusCode: 201,
		State:      model.StateCompleted,
		ReqHeaders: []model.HeaderEntry{{Key: "Content-Type", Value: "application/json"}},
		ReqBody:    []byte(`{"item":"book"}`),
		CreatedAt:  time.Now(),
	})

	// Filter by method + code
	filtered := callToolJSON(t, srv, "capture_record_filter", map[string]any{
		"tabId": "capture-main",
		"filters": []map[string]any{
			{"type": "method", "methods": []string{"POST"}},
			{"type": "code", "codes": []int{201}},
			{"type": "host", "hosts": []string{"api.example.com"}},
		},
	})
	ids, _ := filtered["ids"].([]any)
	if len(ids) != 1 || int64(ids[0].(float64)) != 101 {
		t.Fatalf("unexpected filtered IDs: %+v", filtered)
	}

	// Get by ID
	rec := callToolJSON(t, srv, "capture_record_get_by_id", map[string]any{"tabId": "capture-main", "id": 101})
	if rec["url"] != "https://api.example.com/v1/orders" {
		t.Fatalf("unexpected record url: %v", rec["url"])
	}

	// Generate cURL
	curlRes := srv.CallTool(context.Background(), "capture_record_generate_curl", json.RawMessage(`{"tabId":"capture-main","id":101}`))
	if curlRes.IsError || !strings.Contains(curlRes.Content[0].Text, "https://api.example.com/v1/orders") {
		t.Fatalf("unexpected curl result: %+v", curlRes)
	}

	// Compose into REST tab
	composed := callToolJSON(t, srv, "capture_record_compose", map[string]any{"tabId": "capture-main", "id": 101})
	tabID, _ := composed["id"].(string)
	if tabID == "" {
		t.Fatalf("expected composed tab ID, got %+v", composed)
	}

	// Create collection & add record
	_ = callToolJSON(t, srv, "collection_create", map[string]any{"name": "Orders"})
	added := callToolJSON(t, srv, "capture_record_collection_add", map[string]any{
		"tabId":        "capture-main",
		"id":           101,
		"collectionId": "Orders",
		"name":         "Create Order",
	})
	apiID, _ := added["id"].(string)
	if apiID == "" {
		t.Fatalf("expected api ID, got %+v", added)
	}

	// Generate cURL from collection API
	apiCurl := srv.CallTool(context.Background(), "collection_api_generate_curl", json.RawMessage(`{"collectionId":"Orders","id":"`+apiID+`"}`))
	if apiCurl.IsError || !strings.Contains(apiCurl.Content[0].Text, "https://api.example.com/v1/orders") {
		t.Fatalf("unexpected collection_api_generate_curl: %+v", apiCurl)
	}
}

func TestRulesAndRestAndAskableExtras(t *testing.T) {
	srv, _ := newTestServer(t)

	// Breakpoint CRUD
	bp := callToolJSON(t, srv, "capture_breakpoint_create", map[string]any{
		"name": "Pause API",
		"url":  "https://api.example.com/*",
	})
	bpID := bp["id"].(string)
	_ = callToolJSON(t, srv, "capture_breakpoint_set_enabled", map[string]any{"enabled": true})
	_ = callToolJSON(t, srv, "capture_breakpoint_get_by_id", map[string]any{"id": bpID})
	_ = callToolJSON(t, srv, "capture_breakpoint_delete", map[string]any{"ids": []string{bpID}})

	// Rewrite CRUD
	rw := callToolJSON(t, srv, "capture_rewrite_create", map[string]any{
		"name":   "Redirect",
		"url":    "https://a.example.com/*",
		"action": map[string]any{"type": 0, "redirectUrl": "https://b.example.com/"},
	})
	rwID := rw["id"].(string)
	_ = callToolJSON(t, srv, "capture_rewrite_delete", map[string]any{"ids": []string{rwID}})

	// Script CRUD + docs
	fw := srv.CallTool(context.Background(), "script_framework", nil)
	tpl := srv.CallTool(context.Background(), "script_template", nil)
	if fw.IsError || tpl.IsError || !strings.Contains(fw.Content[0].Text, "handle(ctx)") {
		t.Fatalf("unexpected script docs: fw=%+v tpl=%+v", fw, tpl)
	}
	sc := callToolJSON(t, srv, "capture_script_create", map[string]any{
		"name": "TagHeader",
		"url":  "https://api.example.com/*",
		"code": tpl.Content[0].Text,
	})
	_ = callToolJSON(t, srv, "capture_script_delete", map[string]any{"ids": []string{sc["id"].(string)}})

	// REST from cURL
	tab := callToolJSON(t, srv, "rest_http_create_from_curl", map[string]any{
		"name": "Test POST",
		"curl": `curl -X POST 'https://httpbin.org/post' -H 'X-Test: 1' -d '{"hello":"world"}'`,
	})
	if tab["method"] != "POST" || tab["url"] != "https://httpbin.org/post" {
		t.Fatalf("unexpected parsed curl tab: %+v", tab)
	}

	// Askable-exclusive: rest_http_send against local httptest server
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer ts.Close()

	resp := callToolJSON(t, srv, "rest_http_send", map[string]any{
		"method":    "GET",
		"url":       ts.URL,
		"proxyMode": "none",
	})
	if int(resp["statusCode"].(float64)) != 200 || !strings.Contains(resp["bodyText"].(string), `"ok":true`) {
		t.Fatalf("unexpected rest_http_send response: %+v", resp)
	}

	// Askable-exclusive: gateway, mirror, throttling, env
	_ = callToolJSON(t, srv, "capture_throttling_set_config", map[string]any{"enabled": true, "latencyMs": 120})
	th := callToolJSON(t, srv, "capture_throttling_get_config", map[string]any{})
	if int(th["latencyMs"].(float64)) != 120 {
		t.Fatalf("unexpected throttling config: %+v", th)
	}
	env := callToolJSON(t, srv, "environment_save", map[string]any{
		"environment": map[string]any{
			"name":      "Staging",
			"variables": map[string]string{"BASE_URL": "https://staging.example.com"},
		},
	})
	_ = callToolJSON(t, srv, "environment_select", map[string]any{"id": env["id"]})
}

func TestBridgeRediscoveryAcrossPortChange(t *testing.T) {
	srv1, c1 := newTestServer(t)
	dataDir := c1.Store.DataDir()

	bridge1, err := StartBridge(dataDir, srv1)
	if err != nil {
		t.Fatalf("StartBridge 1 failed: %v", err)
	}
	client := NewDiscoveringBridgeClient(dataDir)
	if tools := client.ListTools(); len(tools) < 49 {
		t.Fatalf("initial ListTools returned %d tools", len(tools))
	}
	res1 := client.CallTool(context.Background(), "toolbox_uuid", json.RawMessage(`{}`))
	if res1.IsError {
		t.Fatalf("initial CallTool failed: %+v", res1)
	}

	// Simulate desktop restart on a new ephemeral port.
	_ = bridge1.Close()
	srv2, _ := newTestServer(t)
	bridge2, err := StartBridge(dataDir, srv2)
	if err != nil {
		t.Fatalf("StartBridge 2 failed: %v", err)
	}
	defer bridge2.Close()

	if bridge1.URL() == bridge2.URL() {
		t.Fatalf("expected bridge2 to bind a new port, got same %s", bridge2.URL())
	}

	res2 := client.CallTool(context.Background(), "toolbox_uuid", json.RawMessage(`{}`))
	if res2.IsError {
		t.Fatalf("CallTool after bridge port change failed: %+v", res2)
	}
	if tools := client.ListTools(); len(tools) < 49 {
		t.Fatalf("ListTools after bridge port change returned %d tools", len(tools))
	}
}

func TestAdaptiveExecutorLateBridgeAndFallback(t *testing.T) {
	// Late bridge startup: ListTools must not trigger initLocal, and CallTool attaches once bridge starts.
	dataDir := t.TempDir()
	localInitCount := 0
	exec := NewAdaptiveExecutor(dataDir, func() (Executor, func(), error) {
		localInitCount++
		srv, _ := newTestServer(t)
		return srv, nil, nil
	})
	defer exec.Close()

	if tools := exec.ListTools(); len(tools) < 49 {
		t.Fatalf("AdaptiveExecutor.ListTools without bridge returned %d tools", len(tools))
	}
	if localInitCount != 0 {
		t.Fatalf("expected ListTools not to trigger initLocal, got %d", localInitCount)
	}

	srv, _ := newTestServer(t)
	bridge, err := StartBridge(dataDir, srv)
	if err != nil {
		t.Fatalf("StartBridge failed: %v", err)
	}
	defer bridge.Close()

	res := exec.CallTool(context.Background(), "toolbox_uuid", json.RawMessage(`{}`))
	if res.IsError {
		t.Fatalf("CallTool after late bridge start failed: %+v", res)
	}
	if localInitCount != 0 {
		t.Fatalf("expected late bridge CallTool not to trigger initLocal, got %d", localInitCount)
	}

	// Headless fallback: when no bridge exists, initLocal is invoked lazily once and cleaned up on Close.
	fallbackDir := t.TempDir()
	fallbackInitCount := 0
	cleanedUp := false
	fallbackExec := NewAdaptiveExecutor(fallbackDir, func() (Executor, func(), error) {
		fallbackInitCount++
		localSrv, _ := newTestServer(t)
		return localSrv, func() { cleanedUp = true }, nil
	})
	resLocal := fallbackExec.CallTool(context.Background(), "toolbox_uuid", json.RawMessage(`{}`))
	if resLocal.IsError {
		t.Fatalf("headless CallTool failed: %+v", resLocal)
	}
	if fallbackInitCount != 1 {
		t.Fatalf("expected initLocal once, got %d", fallbackInitCount)
	}
	fallbackExec.Close()
	if !cleanedUp {
		t.Fatalf("expected Close() to invoke local cleanup")
	}
}

func TestMCPExportMasksSecretsWhenEnabled(t *testing.T) {
	srv, c := newTestServer(t)
	c.Capture.ForceUpsert(&model.TrafficRecord{
		ID:         "202",
		Sequence:   202,
		Method:     "GET",
		Scheme:     "https",
		Host:       "api.example.com",
		Path:       "/v1/me",
		URL:        "https://api.example.com/v1/me?access_token=live-token",
		Protocol:   "HTTP/1.1",
		StatusCode: 200,
		State:      model.StateCompleted,
		ReqHeaders: []model.HeaderEntry{
			{Key: "Cookie", Value: "sid=secret-cookie"},
			{Key: "Authorization", Value: "Bearer live-token"},
		},
		CreatedAt: time.Now(),
	})

	rec := callToolJSON(t, srv, "capture_record_get_by_id", map[string]any{"tabId": "capture-main", "id": 202})
	raw, _ := json.Marshal(rec)
	if strings.Contains(string(raw), "secret-cookie") || strings.Contains(string(raw), "live-token") {
		t.Fatalf("masked MCP record still contains secrets: %s", raw)
	}
	stored, err := c.CaptureService.GetRecordDetail("202")
	if err != nil {
		t.Fatal(err)
	}
	if stored.ReqHeaders[0].Value != "sid=secret-cookie" {
		t.Fatalf("stored record was mutated: %+v", stored.ReqHeaders)
	}

	curl := srv.CallTool(context.Background(), "capture_record_generate_curl", json.RawMessage(`{"tabId":"capture-main","id":202}`))
	if curl.IsError || strings.Contains(curl.Content[0].Text, "secret-cookie") || strings.Contains(curl.Content[0].Text, "live-token") {
		t.Fatalf("masked curl still contains secrets: %+v", curl)
	}

	off := false
	prefs := c.SettingsService.GetPrefs()
	prefs.DataMasking = &off
	if _, err := c.SettingsService.UpdatePrefs(prefs); err != nil {
		t.Fatalf("disable masking: %v", err)
	}
	plain := callToolJSON(t, srv, "capture_record_get_by_id", map[string]any{"tabId": "capture-main", "id": 202})
	plainRaw, _ := json.Marshal(plain)
	if !strings.Contains(string(plainRaw), "secret-cookie") {
		t.Fatalf("disabled masking should export the original cookie: %s", plainRaw)
	}
}

func TestMCPExportMasksCollectionAndRewriteSecrets(t *testing.T) {
	srv, c := newTestServer(t)
	_, err := c.WorkspaceService.SaveRequest(model.SavedRequest{
		ID:     "api_mask",
		Folder: "Orders",
		Name:   "me",
		Method: "GET",
		URL:    "https://api.example.com/v1/me?access_token=collection-secret",
	})
	if err != nil {
		t.Fatal(err)
	}
	structure := srv.CallTool(context.Background(), "collection_structure", json.RawMessage(`{}`))
	if structure.IsError || strings.Contains(structure.Content[0].Text, "collection-secret") {
		t.Fatalf("collection structure still contains secret: %+v", structure)
	}

	created := callToolJSON(t, srv, "capture_rewrite_create", map[string]any{
		"name": "mask-auth",
		"url":  "https://api.example.com/*",
		"action": map[string]any{
			"type": 3,
			"modifies": []map[string]any{
				{
					"id":        "m1",
					"type":      4,
					"isEnabled": true,
					"modify":    map[string]any{"name": "Authorization", "value": "Bearer rewrite-secret"},
				},
			},
		},
	})
	raw, _ := json.Marshal(created)
	if strings.Contains(string(raw), "rewrite-secret") {
		t.Fatalf("rewrite export still contains secret: %s", raw)
	}
	stored, ok := c.RewriteService.GetRuleByID(created["id"].(string))
	if !ok || len(stored.Action.Modifies) == 0 || stored.Action.Modifies[0].Modify.Value != "Bearer rewrite-secret" {
		t.Fatalf("stored rewrite was mutated: %+v", stored)
	}
}

func TestMCPExportKeepsSecretsOnFreePlan(t *testing.T) {
	c, err := service.NewContainer(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Shutdown)
	srv := NewServer(c)
	c.Capture.ForceUpsert(&model.TrafficRecord{
		ID:         "303",
		Sequence:   303,
		Method:     "GET",
		URL:        "https://api.example.com/v1/me",
		ReqHeaders: []model.HeaderEntry{{Key: "Cookie", Value: "sid=secret-cookie"}},
		CreatedAt:  time.Now(),
	})
	rec := callToolJSON(t, srv, "capture_record_get_by_id", map[string]any{"tabId": "capture-main", "id": 303})
	raw, _ := json.Marshal(rec)
	if !strings.Contains(string(raw), "secret-cookie") {
		t.Fatalf("free plan should not apply pro data masking: %s", raw)
	}
}

func TestMCPToolGuidanceAndStructuredSchemas(t *testing.T) {
	srv := NewServer(nil)
	resp := handleRPCRequest(context.Background(), Request{
		JSONRPC: "2.0",
		ID:      json.RawMessage("1"),
		Method:  "initialize",
		Params:  json.RawMessage(`{"protocolVersion":"2024-11-05"}`),
	}, srv)
	if resp == nil || resp.Error != nil {
		t.Fatalf("initialize failed: %+v", resp)
	}
	resMap, ok := resp.Result.(map[string]any)
	if !ok {
		t.Fatalf("unexpected initialize result: %T", resp.Result)
	}
	inst, _ := resMap["instructions"].(string)
	if !strings.Contains(inst, "capture_rewrite_create") || !strings.Contains(inst, "capture_mirror_save_rule") {
		t.Fatalf("expected tool-selection instructions in initialize response, got %q", inst)
	}

	tools := make(map[string]Tool)
	for _, tool := range srv.ListTools() {
		tools[tool.Name] = tool
	}
	assertNestedProps := func(toolName, path string, obj map[string]any) {
		t.Helper()
		props, _ := obj["properties"].(map[string]any)
		if len(props) == 0 {
			t.Fatalf("%s.%s must declare structured properties, got %+v", toolName, path, obj)
		}
	}
	for _, tc := range []struct {
		name  string
		field string
	}{
		{"capture_rewrite_create", "action"},
		{"capture_rewrite_update", "action"},
		{"capture_gateway_save_rule", "rule"},
		{"capture_mirror_save_rule", "rule"},
	} {
		tool, ok := tools[tc.name]
		if !ok {
			t.Fatalf("missing tool %s", tc.name)
		}
		props := tool.InputSchema["properties"].(map[string]any)
		assertNestedProps(tc.name, tc.field, props[tc.field].(map[string]any))
	}
	sslTool := tools["capture_ssl_proxy_set_config"]
	sslProps := sslTool.InputSchema["properties"].(map[string]any)
	profiles := sslProps["profiles"].(map[string]any)
	assertNestedProps("capture_ssl_proxy_set_config", "profiles.items", profiles["items"].(map[string]any))
}
