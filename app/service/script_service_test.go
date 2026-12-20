package service

import (
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestScriptServiceDecodeRecordAndDryRun(t *testing.T) {
	c, err := NewContainer(t.TempDir())
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	defer c.Shutdown()

	id, seq := c.Capture.NextID()
	rec := &model.TrafficRecord{
		ID:          id,
		Sequence:    seq,
		Method:      "POST",
		Scheme:      "https",
		Host:        "api.demo.local",
		Port:        "443",
		Path:        "/order",
		URL:         "https://api.demo.local/order?enc=1",
		Protocol:    "HTTP/1.1",
		State:       model.StateCompleted,
		ReqHeaders:  []model.HeaderEntry{{Key: "Content-Type", Value: "text/plain"}},
		ReqBody:     []byte("CIPHER_ORDER"),
		ReqBodyText: "CIPHER_ORDER",
		ReqBodySize: 12,
		StatusCode:  200,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}
	c.Capture.ForceUpsert(rec)

	onDemandRule := model.ScriptRule{
		ID:        "od_1",
		Name:      "Order Decoder",
		Method:    "POST",
		URL:       "https://api.demo.local/*",
		Wildcard:  true,
		Enabled:   true,
		OnRequest: true,
		Mode:      model.ScriptModeOnDemand,
		Code: `def onRequest(context, request):
    context.display.set(
        queries={"orderId": "ORD-99"},
        body={"decoded": request.body},
        content_type="application/json",
        label="Order Plain",
    )
    return request
`,
	}
	mitmRule := model.ScriptRule{
		ID:        "mitm_1",
		Name:      "Stateful MITM",
		URL:       "*",
		Wildcard:  true,
		Enabled:   true,
		OnRequest: true,
		Mode:      model.ScriptModeMitmCodec,
		Code:      "def onRequest(ctx, req): return req",
	}
	if _, err := c.ScriptService.SaveRule(onDemandRule); err != nil {
		t.Fatalf("SaveRule onDemandRule: %v", err)
	}
	if _, err := c.ScriptService.SaveRule(mitmRule); err != nil {
		t.Fatalf("SaveRule mitmRule: %v", err)
	}

	// 1. MitmCodec rules cannot be run post-hoc on historical unrewritten records
	if _, err := c.ScriptService.DecodeRecord(id, mitmRule.ID); err == nil {
		t.Fatalf("expected error when running mitm_codec on historical record")
	}

	// 2. On-demand decode updates ReqDecoded without touching wire fields
	updated, err := c.ScriptService.DecodeRecord(id, onDemandRule.ID)
	if err != nil {
		t.Fatalf("DecodeRecord: %v", err)
	}
	if updated.ReqBodyText != "CIPHER_ORDER" {
		t.Fatalf("wire ReqBodyText must remain unchanged, got %q", updated.ReqBodyText)
	}
	if updated.ReqDecoded == nil || !strings.Contains(updated.ReqDecoded.BodyText, `"decoded": "CIPHER_ORDER"`) {
		t.Fatalf("expected ReqDecoded populated, got %#v", updated.ReqDecoded)
	}

	// 3. DryRun executes cleanly without mutating the record
	dry := c.ScriptService.DryRun(`def onRequest(context, request):
    print("dry run ok")
    context.display.set(body={"ok": True}, content_type="application/json")
    return request
`, "request", "inspect", id)
	if !dry.OK || dry.Decoded == nil || !strings.Contains(dry.Decoded.BodyText, `"ok": true`) {
		t.Fatalf("expected DryRun OK with decoded body, got %#v", dry)
	}
	if len(dry.Logs) == 0 || !strings.Contains(dry.Logs[0].Message, "dry run ok") {
		t.Fatalf("expected DryRun logs, got %#v", dry.Logs)
	}
}
