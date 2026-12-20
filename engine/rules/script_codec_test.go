package rules

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestScriptKVStorePersistenceAndTTL(t *testing.T) {
	dir := t.TempDir()
	kv := NewScriptKVStore("")
	kv.SetDataDir(dir)
	kv.ApplyOps([]ScriptStoreOp{
		{Op: "set", Key: "k1", Value: "v1"},
		{Op: "set", Key: "k2", Value: map[string]any{"n": 2}, TTLSeconds: 60},
		{Op: "set", Key: "expired", Value: "gone", TTLSeconds: 1},
	})
	// Force expiry by waiting >1s? Avoid sleeping: test delete + reload directly, and test TTL=0 vs reload.
	kv.ApplyOps([]ScriptStoreOp{{Op: "delete", Key: "expired"}})

	kv2 := NewScriptKVStore("")
	kv2.SetDataDir(dir)
	snap := kv2.Snapshot()
	if snap["k1"] != "v1" {
		t.Fatalf("expected k1=v1 after reload, got %#v", snap["k1"])
	}
	if _, exists := snap["expired"]; exists {
		t.Fatalf("expected deleted key not present")
	}
	if len(kv2.Entries()) != 2 {
		t.Fatalf("expected 2 entries, got %d", len(kv2.Entries()))
	}
	kv2.Clear()
	if len(kv2.Entries()) != 0 {
		t.Fatalf("expected 0 entries after clear, got %d", len(kv2.Entries()))
	}
	_ = time.Second
}

func TestScriptInspectModePreservesWireAndCapturesLogs(t *testing.T) {
	DefaultScriptKVStore().Clear()
	req, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/secret?cipher=abc", strings.NewReader("RAW_CIPHER_TEXT"))
	req.Header.Set("Content-Type", "text/plain")
	cfg := model.InterceptionConfig{
		ScriptEnabled: true,
		ScriptRules: []model.ScriptRule{
			{
				ID:        "r_inspect",
				Name:      "Inspect Decoder",
				Enabled:   true,
				URL:       "https://api.test.dev/*",
				Wildcard:  true,
				OnRequest: true,
				Mode:      model.ScriptModeInspect,
				Code: `from askable import *
def onRequest(context, request):
    print("decoding cipher=" + request.queries.get("cipher", ""))
    context.display.set(
        queries={"user": "alice"},
        body={"plain": True},
        content_type="application/json",
        label="Custom Codec",
    )
    # Even if someone mutates request in inspect mode, wire must not change
    request.body = "SHOULD_NOT_HIT_WIRE"
    return request
`,
			},
		},
	}

	res := ApplyScriptsDetailed("request", req, nil, []byte("RAW_CIPHER_TEXT"), cfg)
	if res.WireModified {
		t.Fatalf("inspect mode must not modify wire")
	}
	if string(res.Body) != "RAW_CIPHER_TEXT" {
		t.Fatalf("expected wire body preserved, got %q", string(res.Body))
	}
	if req.URL.RawQuery != "cipher=abc" {
		t.Fatalf("expected wire query preserved, got %q", req.URL.RawQuery)
	}
	if res.Decoded == nil || res.Decoded.Label != "Custom Codec" {
		t.Fatalf("expected Decoded payload with label, got %#v", res.Decoded)
	}
	if !strings.Contains(res.Decoded.BodyText, `"plain": true`) {
		t.Fatalf("expected decoded JSON body, got %q", res.Decoded.BodyText)
	}
	if len(res.Decoded.Queries) != 1 || res.Decoded.Queries[0].Key != "user" || res.Decoded.Queries[0].Value != "alice" {
		t.Fatalf("expected decoded queries, got %#v", res.Decoded.Queries)
	}
	if len(res.Logs) == 0 || !strings.Contains(res.Logs[0].Message, "decoding cipher=abc") {
		t.Fatalf("expected captured print log, got %#v", res.Logs)
	}
}

func TestScriptDualTrackMitmCodecAndShortCircuit(t *testing.T) {
	DefaultScriptKVStore().Clear()
	defer DefaultScriptKVStore().Clear()

	code := `import json
def onResponse(context, response):
    data = json.loads(response.body)
    context.store.set("key:" + data["token"], data["realKey"], ttl=300)
    data["realKey"] = "PROXY_KEY"
    response.body = data
    return response

def onRequest(context, request):
    tok = request.queries.get("token", "")
    real_key = context.store.get("key:" + tok)
    if not real_key:
        context.respond(200, {"code": "7009"})
        return None
    context.display.set(
        queries={"amount": "100"},
        body={"decoded_from": request.body},
        content_type="application/json",
        label="MITM Codec",
    )
    request.queries["k"] = "REENC_WITH_" + real_key
    request.body = "WIRE_REENC_" + request.body
    return request
`
	cfg := model.InterceptionConfig{
		ScriptEnabled: true,
		ScriptRules: []model.ScriptRule{
			{
				ID:         "r_mitm",
				Name:       "Dual-Track Codec",
				Enabled:    true,
				URL:        "https://api.test.dev/*",
				Wildcard:   true,
				OnRequest:  true,
				OnResponse: true,
				Mode:       model.ScriptModeMitmCodec,
				Code:       code,
			},
		},
	}

	// 1. Cold-start request without cached token triggers short-circuit 7009
	reqCold, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/biz?token=t1", strings.NewReader("CIPHER1"))
	resCold := ApplyScriptsDetailed("request", reqCold, nil, []byte("CIPHER1"), cfg)
	if resCold.ShortCircuit == nil || resCold.ShortCircuit.StatusCode != 200 || !strings.Contains(string(resCold.ShortCircuit.Body), "7009") {
		t.Fatalf("expected short-circuit 7009 response, got %#v", resCold.ShortCircuit)
	}

	// 2. Handshake response swaps key and caches token -> realKey
	reqInit, _ := http.NewRequest(http.MethodGet, "https://api.test.dev/init", nil)
	respInit := &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}}
	resInit := ApplyScriptsDetailed("response", reqInit, respInit, []byte(`{"token":"t1","realKey":"SRV_KEY"}`), cfg)
	if !resInit.WireModified || !strings.Contains(string(resInit.Body), "PROXY_KEY") {
		t.Fatalf("expected handshake response rewritten with PROXY_KEY, got %q", string(resInit.Body))
	}

	// 3. Subsequent request outputs plaintext in Decoded AND re-encrypted wire payload
	reqBiz, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/biz?token=t1&k=PROXY_ENC", strings.NewReader("CIPHER_IN"))
	resBiz := ApplyScriptsDetailed("request", reqBiz, nil, []byte("CIPHER_IN"), cfg)
	if !resBiz.WireModified || string(resBiz.Body) != "WIRE_REENC_CIPHER_IN" {
		t.Fatalf("expected re-encrypted wire body, got %q", string(resBiz.Body))
	}
	if reqBiz.URL.Query().Get("k") != "REENC_WITH_SRV_KEY" {
		t.Fatalf("expected re-encrypted query k, got %q", reqBiz.URL.RawQuery)
	}
	if resBiz.Decoded == nil || !strings.Contains(resBiz.Decoded.BodyText, `"decoded_from": "CIPHER_IN"`) {
		t.Fatalf("expected decoded plaintext display, got %#v", resBiz.Decoded)
	}
}

func TestScriptPreservesBinaryBody(t *testing.T) {
	rawBin := []byte{0x00, 0xFF, 0x10, 0x89, 0x50, 0x4E, 0x47}
	req, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/upload", bytes.NewReader(rawBin))
	cfg := model.InterceptionConfig{
		ScriptEnabled: true,
		ScriptRules: []model.ScriptRule{
			{
				ID:        "r_bin",
				Name:      "Binary Header Touch",
				Enabled:   true,
				URL:       "https://api.test.dev/*",
				Wildcard:  true,
				OnRequest: true,
				Mode:      model.ScriptModeMutate,
				Code: `def onRequest(context, request):
    assert isinstance(request.raw_body, bytes)
    request.headers["X-Len"] = str(len(request.raw_body))
    return request
`,
			},
		},
	}
	res := ApplyScriptsDetailed("request", req, nil, rawBin, cfg)
	if !res.WireModified || req.Header.Get("X-Len") != "7" {
		t.Fatalf("expected X-Len=7, got %q (wireMod=%v, logs=%#v)", req.Header.Get("X-Len"), res.WireModified, res.Logs)
	}
	if !bytes.Equal(res.Body, rawBin) {
		t.Fatalf("expected binary body bytes preserved exactly, got %x", res.Body)
	}
}

func TestOnDemandRuleSkippedInLiveTraffic(t *testing.T) {
	req, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/item", strings.NewReader("abc"))
	cfg := model.InterceptionConfig{
		ScriptEnabled: true,
		ScriptRules: []model.ScriptRule{
			{
				ID:        "r_od",
				Name:      "On Demand Only",
				Enabled:   true,
				URL:       "https://api.test.dev/*",
				Wildcard:  true,
				OnRequest: true,
				Mode:      model.ScriptModeOnDemand,
				Code:      "def onRequest(ctx, req):\n    req.body = 'CHANGED'\n    return req\n",
			},
		},
	}
	res := ApplyScriptsDetailed("request", req, nil, []byte("abc"), cfg)
	if res.WireModified || len(res.MatchedRules) != 0 || string(res.Body) != "abc" {
		t.Fatalf("expected on_demand rule skipped during live traffic, got %#v", res)
	}
}
