package rules

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestRewriteRedirectAndPreserveHost(t *testing.T) {
	eng := NewRewriteEngine(model.RewriteConfig{
		GlobalEnabled: true,
		Rules: []model.RewriteRule{
			{
				ID:        "r1",
				Name:      "Prod to Staging",
				IsEnabled: true,
				URL:       "https://api.prod.local/*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type:            model.RewriteRedirect,
					RedirectURL:     "https://api.staging.local/*",
					ExcludeURL:      "https://api.prod.local/health*",
					ExcludeWildcard: true,
					PreserveHost:    true,
				},
			},
		},
	})

	req, _ := http.NewRequest(http.MethodGet, "https://api.prod.local/v1/users?page=2", nil)
	req.Host = "api.prod.local"
	outReq, _, mockResp, matches, err := eng.ApplyRequest(req, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if mockResp != nil {
		t.Fatalf("expected no mock response for redirect")
	}
	if len(matches) != 1 {
		t.Fatalf("expected 1 match, got %d", len(matches))
	}
	if got := outReq.URL.String(); got != "https://api.staging.local/v1/users?page=2" {
		t.Fatalf("unexpected redirect URL: %s", got)
	}
	if outReq.Host != "api.prod.local" {
		t.Fatalf("expected preserved host api.prod.local, got %s", outReq.Host)
	}

	// Excluded URL should not match
	reqHealth, _ := http.NewRequest(http.MethodGet, "https://api.prod.local/healthz", nil)
	outHealth, _, _, matchesHealth, _ := eng.ApplyRequest(reqHealth, nil)
	if len(matchesHealth) != 0 || outHealth.URL.String() != "https://api.prod.local/healthz" {
		t.Fatalf("expected excludeUrl to skip redirect, got %s", outHealth.URL.String())
	}
}

func TestRewriteModifyRequestAllOperations(t *testing.T) {
	eng := NewRewriteEngine(model.RewriteConfig{
		GlobalEnabled: true,
		Rules: []model.RewriteRule{
			{
				ID:        "r2",
				Name:      "Modify Req",
				IsEnabled: true,
				Method:    "POST",
				URL:       "https://example.com/api/*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type: model.RewriteModifyRequest,
					Modifies: []model.RewriteModifyItem{
						{ID: "m1", Type: model.ModifyAddQuery, IsEnabled: true, Modify: model.RewriteModifyPayload{Name: "debug", Value: "1"}},
						{ID: "m2", Type: model.ModifyQuery, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern: "env", Replacement: "staging"}},
						{ID: "m3", Type: model.ModifyRemoveQuery, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern1: "secret"}},
						{ID: "m4", Type: model.ModifyAddHeader, IsEnabled: true, Modify: model.RewriteModifyPayload{Name: "X-Injected", Value: "yes"}},
						{ID: "m5", Type: model.ModifyHeader, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern: "X-Mode", Replacement: "fast"}},
						{ID: "m6", Type: model.ModifyRemoveHeader, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern1: "X-Drop"}},
						{ID: "m7", Type: model.ModifyBody, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern: `"role":"user"`, Replacement: `"role":"admin"`}},
					},
				},
			},
		},
	})

	req, _ := http.NewRequest(http.MethodPost, "https://example.com/api/login?env=prod&secret=123", strings.NewReader(`{"role":"user"}`))
	req.Header.Set("X-Mode", "slow")
	req.Header.Set("X-Drop", "bye")

	outReq, outBody, _, matches, err := eng.ApplyRequest(req, []byte(`{"role":"user"}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected 1 match, got %d", len(matches))
	}
	q := outReq.URL.Query()
	if q.Get("debug") != "1" || q.Get("env") != "staging" || q.Has("secret") {
		t.Fatalf("unexpected query params: %v", q)
	}
	if outReq.Header.Get("X-Injected") != "yes" || outReq.Header.Get("X-Mode") != "fast" || outReq.Header.Get("X-Drop") != "" {
		t.Fatalf("unexpected headers: %v", outReq.Header)
	}
	if string(outBody) != `{"role":"admin"}` {
		t.Fatalf("unexpected body: %s", string(outBody))
	}
}

func TestRewriteReplaceResponseAndModifyResponse(t *testing.T) {
	eng := NewRewriteEngine(model.RewriteConfig{
		GlobalEnabled: true,
		Folders: []model.RewriteFolder{
			{ID: "f1", Name: "Mocks", IsEnabled: true},
			{ID: "f2", Name: "DisabledFolder", IsEnabled: false},
		},
		Rules: []model.RewriteRule{
			{
				ID:        "r_disabled_folder",
				FolderID:  "f2",
				Name:      "Should Not Run",
				IsEnabled: true,
				URL:       "*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type:              model.RewriteReplaceResponse,
					StatusLineEnabled: true,
					Code:              500,
				},
			},
			{
				ID:        "r_mock",
				FolderID:  "f1",
				Name:      "Mock User",
				IsEnabled: true,
				Order:     1,
				URL:       "https://api.test.dev/user*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type:              model.RewriteReplaceResponse,
					StatusLineEnabled: true,
					Code:              201,
					HeadersEnabled:    true,
					Headers:           []model.HeaderEntry{{Key: "X-Mocked", Value: "true"}},
					BodyEnabled:       true,
					Body:              model.RewriteReplaceBody{Type: model.RewriteBodyText, Payload: `{"name":"alice"}`},
				},
			},
			{
				ID:        "r_mod_resp",
				FolderID:  "f1",
				Name:      "Patch User",
				IsEnabled: true,
				Order:     2,
				URL:       "https://api.test.dev/user*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type: model.RewriteModifyResponse,
					Modifies: []model.RewriteModifyItem{
						{ID: "m1", Type: model.ModifyBody, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern: "alice", Replacement: "bob"}},
						{ID: "m2", Type: model.ModifyAddHeader, IsEnabled: true, Modify: model.RewriteModifyPayload{Name: "X-Patched", Value: "1"}},
					},
				},
			},
		},
	})

	req, _ := http.NewRequest(http.MethodGet, "https://api.test.dev/user/1", nil)
	outReq, _, mockResp, reqMatches, err := eng.ApplyRequest(req, nil)
	if err != nil {
		t.Fatalf("ApplyRequest error: %v", err)
	}
	if mockResp == nil || mockResp.StatusCode != 201 {
		t.Fatalf("expected 201 mockResp, got %#v", mockResp)
	}
	if len(reqMatches) != 1 || reqMatches[0].RuleID != "r_mock" {
		t.Fatalf("unexpected reqMatches: %#v", reqMatches)
	}

	rawBody, _ := io.ReadAll(mockResp.Body)
	finalResp, finalBody, respMatches, err := eng.ApplyResponse(outReq, mockResp, rawBody)
	if err != nil {
		t.Fatalf("ApplyResponse error: %v", err)
	}
	if len(respMatches) != 1 || respMatches[0].RuleID != "r_mod_resp" {
		t.Fatalf("unexpected respMatches: %#v", respMatches)
	}
	if string(finalBody) != `{"name":"bob"}` {
		t.Fatalf("expected patched body, got %s", string(finalBody))
	}
	if finalResp.Header.Get("X-Mocked") != "true" || finalResp.Header.Get("X-Patched") != "1" {
		t.Fatalf("unexpected response headers: %v", finalResp.Header)
	}
}

func TestRewriteConfigNeverExposesNilSlices(t *testing.T) {
	eng := NewRewriteEngine(model.RewriteConfig{GlobalEnabled: true})
	cfg := eng.GetConfig()
	if cfg.Folders == nil {
		t.Fatal("folders must not be nil")
	}
	if cfg.Rules == nil {
		t.Fatal("rules must not be nil")
	}

	eng.SetConfig(model.RewriteConfig{GlobalEnabled: false})
	next := eng.GetConfig()
	if next.Folders == nil || next.Rules == nil {
		t.Fatal("folders/rules must stay non-nil after SetConfig")
	}
}

func TestBuildStatusLine(t *testing.T) {
	cases := []struct {
		code   int
		custom string
		want   string
	}{
		{200, "", "200 OK"},
		{202, "Accepted", "202 Accepted"},
		{202, "202 Accepted", "202 Accepted"},
		{500, "  500 Custom Reason ", "500 Custom Reason"},
		{418, "418", "418 I'm a teapot"},
	}
	for _, tc := range cases {
		if got := buildStatusLine(tc.code, tc.custom); got != tc.want {
			t.Fatalf("buildStatusLine(%d, %q) = %q, want %q", tc.code, tc.custom, got, tc.want)
		}
	}
}

func TestApplyScriptsLoadsStdinContext(t *testing.T) {
	req, _ := http.NewRequest(http.MethodPost, "https://api.test.dev/script", strings.NewReader("hi"))
	cfg := model.InterceptionConfig{
		ScriptEnabled: true,
		ScriptRules: []model.ScriptRule{
			{
				ID:        "s1",
				Name:      "Inject Header",
				Enabled:   true,
				URL:       "https://api.test.dev/*",
				Wildcard:  true,
				OnRequest: true,
				Code:      "def handle(ctx):\n    ctx['headers']['X-Script'] = 'ok'\n    return ctx",
			},
		},
	}
	outBody, names := ApplyScripts("request", req, nil, []byte("hi"), cfg)
	if len(names) != 1 || names[0] != "Inject Header" {
		t.Fatalf("expected script applied, got names=%v body=%q", names, string(outBody))
	}
	if req.Header.Get("X-Script") != "ok" {
		t.Fatalf("expected X-Script header set by script, got %q", req.Header.Get("X-Script"))
	}
}
