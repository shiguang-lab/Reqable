package privacy

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMaskExportHidesHeadersAndLeavesInputUntouched(t *testing.T) {
	input := map[string]any{
		"url": "https://api.example.com/v1?access_token=secret-token&q=1",
		"reqHeaders": []map[string]any{
			{"key": "Cookie", "value": "sid=abc"},
			{"key": "Authorization", "value": "Bearer live-token"},
			{"key": "Accept", "value": "application/json"},
		},
		"reqBodyText": `{"password":"p@ss","name":"askable"}`,
		"reqBodyHex":  "7b7d",
		"reqRaw":      "POST /v1?access_token=secret-token HTTP/1.1\r\nCookie: sid=abc\r\nAuthorization: Bearer live-token\r\n\r\n{\"password\":\"p@ss\"}",
	}
	masked := MaskExport(input).(map[string]any)
	if strings.Contains(masked["url"].(string), "secret-token") {
		t.Fatalf("url still contains token: %v", masked["url"])
	}
	headers := masked["reqHeaders"].([]any)
	cookie := headers[0].(map[string]any)
	auth := headers[1].(map[string]any)
	accept := headers[2].(map[string]any)
	if cookie["value"] != Placeholder {
		t.Fatalf("cookie = %v", cookie["value"])
	}
	if auth["value"] != "Bearer "+Placeholder {
		t.Fatalf("authorization = %v", auth["value"])
	}
	if accept["value"] != "application/json" {
		t.Fatalf("accept changed: %v", accept["value"])
	}
	if strings.Contains(masked["reqBodyText"].(string), "p@ss") {
		t.Fatalf("body still contains password: %v", masked["reqBodyText"])
	}
	if strings.Contains(masked["reqRaw"].(string), "sid=abc") || strings.Contains(masked["reqRaw"].(string), "live-token") {
		t.Fatalf("raw still contains secrets: %v", masked["reqRaw"])
	}
	originalHeaders := input["reqHeaders"].([]map[string]any)
	if originalHeaders[0]["value"] != "sid=abc" {
		t.Fatal("MaskExport mutated the input record")
	}
}

func TestMaskExportHidesRewriteAndNamedSecrets(t *testing.T) {
	input := map[string]any{
		"redirectUrl": "https://api.example.com/cb?token=redirect-secret",
		"items": []map[string]any{
			{"key": "api_token", "value": "env-secret"},
		},
		"modifies": []map[string]any{
			{"name": "Authorization", "value": "Bearer rewrite-secret"},
		},
		"payload": `{"password":"body-secret","ok":true}`,
	}
	masked := MaskExport(input).(map[string]any)
	raw, _ := jsonMarshal(masked)
	if strings.Contains(raw, "redirect-secret") || strings.Contains(raw, "env-secret") || strings.Contains(raw, "rewrite-secret") || strings.Contains(raw, "body-secret") {
		t.Fatalf("masked export still contains secrets: %s", raw)
	}
	payload, _ := masked["payload"].(string)
	if !strings.Contains(payload, `"ok":true`) {
		t.Fatalf("non-secret body field was removed: %s", raw)
	}
}

func jsonMarshal(v any) (string, error) {
	raw, err := json.Marshal(v)
	return string(raw), err
}

func TestMaskCURL(t *testing.T) {
	command := "curl -X POST 'https://api.example.com/v1?token=abc' \\\n  -H 'Cookie: sid=abc' \\\n  -H 'Accept: application/json' \\\n  --data-raw '{\"token\":\"abc\"}'"
	masked := MaskCURL(command)
	if strings.Contains(masked, "sid=abc") || strings.Contains(masked, "token=abc") || strings.Contains(masked, `"token":"abc"`) {
		t.Fatalf("curl still contains secrets:\n%s", masked)
	}
	if !strings.Contains(masked, "Accept: application/json") {
		t.Fatalf("non-secret header was removed:\n%s", masked)
	}
}
