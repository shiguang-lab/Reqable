package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
)

func TestProxyDualTrackCodecWireVsDisplayAndShortCircuit(t *testing.T) {
	rules.DefaultScriptKVStore().Clear()
	defer rules.DefaultScriptKVStore().Clear()

	var upstreamReceivedBody string
	var upstreamReceivedK string
	upstreamHits := 0

	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits++
		if r.URL.Path == "/init" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"token":"tok_1","pubKey":"SERVER_REAL_PUB"}`)
			return
		}
		b, _ := io.ReadAll(r.Body)
		upstreamReceivedBody = string(b)
		upstreamReceivedK = r.URL.Query().Get("k")
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)
	}))
	defer up.Close()

	srv, capMgr, _, client := startTestProxy(t)
	cfg := srv.Interception().GetConfig()
	cfg.ScriptEnabled = true
	cfg.ScriptRules = []model.ScriptRule{
		{
			ID:         "codec_1",
			Name:       "Envelope Codec",
			Enabled:    true,
			URL:        up.URL + "/*",
			Wildcard:   true,
			OnRequest:  true,
			OnResponse: true,
			Mode:       model.ScriptModeMitmCodec,
			Code: `import json
def onResponse(context, response):
    if '/init' in response.url or '"pubKey"' in response.body:
        data = json.loads(response.body)
        context.store.set('pub:' + data['token'], data['pubKey'], ttl=300)
        data['pubKey'] = 'PROXY_PUB'
        response.body = data
    return response

def onRequest(context, request):
    if '/init' in request.url:
        return request
    tok = request.queries.get('token', '')
    real_pub = context.store.get('pub:' + tok)
    if not real_pub:
        context.respond(200, {'code': '7009'})
        return None
    print('decoded request for ' + tok)
    context.display.set(
        queries={'plainParam': 'hello'},
        body={'decrypted': request.body.replace('PROXY_CIPHER:', '')},
        content_type='application/json',
        label='Envelope Plain',
    )
    request.queries['k'] = 'REENC_' + real_pub
    request.body = 'SERVER_CIPHER:' + request.body.replace('PROXY_CIPHER:', '')
    return request
`,
		},
	}
	srv.Interception().SetConfig(cfg)

	// 1. Request before handshake -> short-circuits with 7009 without hitting upstream
	respShort, err := client.Post(up.URL+"/submit?token=tok_1&k=OLD", "text/plain", strings.NewReader("PROXY_CIPHER:secret"))
	if err != nil {
		t.Fatalf("short-circuit request failed: %v", err)
	}
	shortBody, _ := io.ReadAll(respShort.Body)
	_ = respShort.Body.Close()
	if !strings.Contains(string(shortBody), "7009") || upstreamHits != 0 {
		t.Fatalf("expected 7009 short-circuit without upstream hit, body=%q hits=%d", string(shortBody), upstreamHits)
	}

	// 2. Handshake swaps pubKey -> PROXY_PUB and stores SERVER_REAL_PUB
	respInit, err := client.Get(up.URL + "/init")
	if err != nil {
		t.Fatalf("init request failed: %v", err)
	}
	initBody, _ := io.ReadAll(respInit.Body)
	_ = respInit.Body.Close()
	if !strings.Contains(string(initBody), "PROXY_PUB") {
		t.Fatalf("expected PROXY_PUB returned to client, got %q", string(initBody))
	}

	// 3. Encrypted business request -> upstream gets re-encrypted wire, TrafficRecord holds wire + ReqDecoded plaintext
	respBiz, err := client.Post(up.URL+"/submit?token=tok_1&k=PROXY_ENC", "text/plain", strings.NewReader("PROXY_CIPHER:secret_payload"))
	if err != nil {
		t.Fatalf("biz request failed: %v", err)
	}
	_, _ = io.ReadAll(respBiz.Body)
	_ = respBiz.Body.Close()

	if upstreamReceivedBody != "SERVER_CIPHER:secret_payload" || upstreamReceivedK != "REENC_SERVER_REAL_PUB" {
		t.Fatalf("expected upstream to receive re-encrypted wire, got body=%q k=%q", upstreamReceivedBody, upstreamReceivedK)
	}

	// Verify captured record has BOTH true outbound wire and ReqDecoded plaintext + ScriptLogs
	var bizRec *model.TrafficRecord
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		summaries, _ := capMgr.FilterSummaries(model.FilterQuery{})
		for _, s := range summaries {
			if strings.Contains(s.Path, "/submit") && s.HasDecoded {
				if rec, ok := capMgr.GetByID(s.ID); ok && rec.ReqDecoded != nil {
					bizRec = rec
				}
			}
		}
		if bizRec != nil {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if bizRec == nil {
		t.Fatalf("expected TrafficRecord with ReqDecoded populated")
	}
	if bizRec.ReqBodyText != "SERVER_CIPHER:secret_payload" {
		t.Fatalf("expected wire ReqBodyText to equal outbound ciphertext, got %q", bizRec.ReqBodyText)
	}
	if !strings.Contains(bizRec.URL, "k=REENC_SERVER_REAL_PUB") {
		t.Fatalf("expected wire URL to contain server-bound k, got %q", bizRec.URL)
	}
	if !strings.Contains(bizRec.ReqDecoded.BodyText, `"decrypted": "secret_payload"`) {
		t.Fatalf("expected ReqDecoded plaintext body, got %q", bizRec.ReqDecoded.BodyText)
	}
	if len(bizRec.ScriptLogs) == 0 || !strings.Contains(bizRec.ScriptLogs[0].Message, "decoded request for tok_1") {
		t.Fatalf("expected ScriptLogs captured, got %#v", bizRec.ScriptLogs)
	}
}
