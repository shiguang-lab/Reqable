package filter

import (
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestMatchRecordWorkbenchAndConditions(t *testing.T) {
	rec := &model.TrafficRecord{
		ID:            "1",
		Method:        "POST",
		Scheme:        "https",
		Host:          "api.example.com",
		Path:          "/api/v1/orders",
		URL:           "https://api.example.com/api/v1/orders",
		Protocol:      "h2",
		RemoteAddr:    "1.2.3.4:443",
		StatusCode:    201,
		AppName:       "Google Chrome",
		AppID:         "google chrome",
		MediaCategory: model.MediaJSON,
		ReqHeaders:    []model.HeaderEntry{{Key: "Authorization", Value: "Bearer secret"}},
		RespBodyText:  `{"orderId": 42}`,
		Bookmarked:    true,
		MatchedRules:  []model.MatchedRuleRef{{RuleID: "r1", RuleName: "Mock"}},
	}

	q := model.FilterQuery{
		SchemeFilter:    "https",
		ProtocolFilter:  "http2",
		MediaFilters:    []model.MediaCategory{model.MediaJSON},
		StatusGroups:    []string{"2xx"},
		OnlyBookmarked:  true,
		OnlyRewritten:   true,
		SelectedApps:    []string{"google chrome"},
		SelectedDomains: []string{"api.example.com/api/v1"},
		Conditions: []model.SearchCondition{
			{Enabled: true, Scope: model.ScopeBody, Pattern: `orderId":\s*\d+`, Regex: true},
			{Enabled: true, Scope: model.ScopeMethod, Values: []string{"GET", "POST"}},
		},
	}

	if !MatchRecord(rec, q) {
		t.Fatalf("expected record to match full query")
	}

	q.SelectedDomains = []string{"api.example.com/api/v2"}
	if MatchRecord(rec, q) {
		t.Fatalf("expected mismatched domain path prefix to fail")
	}

	// Verify operator semantics (not_contains / equals / starts_with)
	qOp := model.FilterQuery{
		Conditions: []model.SearchCondition{
			{Enabled: true, Scope: model.ScopeHost, Operator: "equals", Pattern: "api.example.com"},
			{Enabled: true, Scope: model.ScopeURL, Operator: "not_contains", Pattern: "forbidden"},
		},
	}
	if !MatchRecord(rec, qOp) {
		t.Fatalf("expected equals and not_contains operators to match")
	}
	qOp.Conditions[1].Pattern = "orders"
	if MatchRecord(rec, qOp) {
		t.Fatalf("expected not_contains 'orders' to exclude record")
	}
}

func TestMatchAllScopesAndOperators(t *testing.T) {
	rec := &model.TrafficRecord{
		ID:             "9",
		Method:         "PUT",
		Scheme:         "https",
		Host:           "pay.example.com",
		Path:           "/v2/checkout",
		URL:            "https://pay.example.com/v2/checkout",
		Protocol:       "h2",
		RemoteAddr:     "203.0.113.10:443",
		ClientAddr:     "127.0.0.1:51234",
		StatusCode:     202,
		ReqContentType: "application/x-www-form-urlencoded",
		ContentType:    "application/json",
		MediaCategory:  model.MediaJSON,
		ReqHeaders:     []model.HeaderEntry{{Key: "X-Req-Id", Value: "req-99"}},
		RespHeaders:    []model.HeaderEntry{{Key: "X-Trace", Value: "tr-88"}},
		ReqBodyText:    "amount=100",
		RespBodyText:   `{"status":"accepted"}`,
		Highlight:      "yellow",
		Note:           "retry case",
		ErrorMessage:   "warn: slow upstream",
		Favorited:      true,
		MatchedRules:   []model.MatchedRuleRef{{RuleID: "r1", RuleName: "HeaderRewrite", ActionType: model.RewriteModifyRequest}},
	}

	cases := []struct {
		name string
		q    model.FilterQuery
		want bool
	}{
		{"wildcard match", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeURL, Operator: "wildcard", Pattern: "https://*.example.com/v2/*"}}}, true},
		{"not_wildcard match", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeURL, Operator: "not_wildcard", Pattern: "*forbidden*"}}}, true},
		{"not_wildcard exclude", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeURL, Operator: "not_wildcard", Pattern: "*checkout"}}}, false},
		{"regex operator", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeCode, Operator: "regex", Pattern: "^20[0-4]$"}}}, true},
		{"not_regex operator", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeCode, Operator: "not_regex", Pattern: "^5\\d\\d$"}}}, true},
		{"req_headers isolation", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeReqHeaders, Operator: "contains", Pattern: "tr-88"}}}, false},
		{"resp_headers hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeRespHeaders, Operator: "contains", Pattern: "tr-88"}}}, true},
		{"req_type hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeReqType, Operator: "contains", Pattern: "form-urlencoded"}}}, true},
		{"resp_type hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeRespType, Operator: "equals", Pattern: "application/json"}}}, true},
		{"req_body hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeReqBody, Operator: "starts_with", Pattern: "amount="}}}, true},
		{"resp_body hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeRespBody, Operator: "ends_with", Pattern: `"accepted"}`}}}, true},
		{"server_addr hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeServerAddr, Operator: "starts_with", Pattern: "203.0.113"}}}, true},
		{"client_addr hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeClientAddr, Operator: "contains", Pattern: "51234"}}}, true},
		{"highlight hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeHighlight, Operator: "equals", Pattern: "yellow"}}}, true},
		{"interceptor hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeInterceptor, Operator: "contains", Pattern: "HeaderRewrite"}}}, true},
		{"note hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeNote, Operator: "contains", Pattern: "retry"}}}, true},
		{"console hit", model.FilterQuery{Conditions: []model.SearchCondition{{Enabled: true, Scope: model.ScopeConsole, Operator: "contains", Pattern: "slow upstream"}}}, true},
		{"only favorited", model.FilterQuery{OnlyFavorited: true}, true},
	}

	for _, tc := range cases {
		if got := MatchRecord(rec, tc.q); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}
