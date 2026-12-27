package rules

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"

	"github.com/askable/askable/engine/model"
)

// RewriteEngine evaluates and applies Askable-compatible rewrite rules to HTTP requests and responses.
type RewriteEngine struct {
	mu             sync.RWMutex
	config         model.RewriteConfig
	maxActiveRules int
}

// NewRewriteEngine initializes a RewriteEngine with the provided initial configuration.
func NewRewriteEngine(cfg model.RewriteConfig) *RewriteEngine {
	return &RewriteEngine{config: cloneConfig(cfg), maxActiveRules: -1}
}

// SetMaxActiveRules caps the number of enabled rewrite rules evaluated at runtime (-1 = unlimited).
func (e *RewriteEngine) SetMaxActiveRules(limit int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.maxActiveRules = limit
}

// GetConfig returns a deep copy of the current rewrite configuration.
func (e *RewriteEngine) GetConfig() model.RewriteConfig {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return cloneConfig(e.config)
}

// SetConfig replaces the active rewrite configuration.
func (e *RewriteEngine) SetConfig(cfg model.RewriteConfig) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.config = cloneConfig(cfg)
}

// SetGlobalEnabled toggles the master rewrite switch.
func (e *RewriteEngine) SetGlobalEnabled(enabled bool) model.RewriteConfig {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.config.GlobalEnabled = enabled
	return cloneConfig(e.config)
}

func cloneConfig(cfg model.RewriteConfig) model.RewriteConfig {
	out := model.RewriteConfig{
		GlobalEnabled: cfg.GlobalEnabled,
		Folders:       append([]model.RewriteFolder{}, cfg.Folders...),
		Rules:         make([]model.RewriteRule, len(cfg.Rules)),
	}
	for i, r := range cfg.Rules {
		out.Rules[i] = r
		out.Rules[i].Action.Headers = append([]model.HeaderEntry(nil), r.Action.Headers...)
		out.Rules[i].Action.Modifies = append([]model.RewriteModifyItem(nil), r.Action.Modifies...)
	}
	return out
}

func (e *RewriteEngine) activeRules() []model.RewriteRule {
	e.mu.RLock()
	defer e.mu.RUnlock()

	if !e.config.GlobalEnabled {
		return nil
	}
	disabledFolders := make(map[string]bool, len(e.config.Folders))
	for _, f := range e.config.Folders {
		if !f.IsEnabled {
			disabledFolders[f.ID] = true
		}
	}

	var active []model.RewriteRule
	for _, r := range e.config.Rules {
		if !r.IsEnabled {
			continue
		}
		if r.FolderID != "" && disabledFolders[r.FolderID] {
			continue
		}
		active = append(active, r)
	}
	sort.SliceStable(active, func(i, j int) bool {
		return active[i].Order < active[j].Order
	})
	if e.maxActiveRules >= 0 && len(active) > e.maxActiveRules {
		active = active[:e.maxActiveRules]
	}
	return active
}

func matchesRule(rule model.RewriteRule, method, fullURL string) (bool, []string) {
	if rule.Method != "" && !strings.EqualFold(rule.Method, method) {
		return false, nil
	}
	ok, groups := MatchURLGroups(rule.URL, fullURL, rule.Wildcard)
	if !ok {
		return false, nil
	}
	if rule.Action.Type == model.RewriteRedirect && strings.TrimSpace(rule.Action.ExcludeURL) != "" {
		if MatchURL(rule.Action.ExcludeURL, fullURL, rule.Action.ExcludeWildcard) {
			return false, nil
		}
	}
	return true, groups
}

// ApplyRequest evaluates Redirect, ReplaceRequest, ModifyRequest, and short-circuit ReplaceResponse rules.
func (e *RewriteEngine) ApplyRequest(req *http.Request, body []byte) (*http.Request, []byte, *http.Response, []model.MatchedRuleRef, error) {
	rules := e.activeRules()
	if len(rules) == 0 {
		return req, body, nil, nil, nil
	}

	var matches []model.MatchedRuleRef
	var mockResp *http.Response
	curReq := req.Clone(req.Context())
	curBody := append([]byte(nil), body...)

	for _, rule := range rules {
		switch rule.Action.Type {
		case model.RewriteRedirect, model.RewriteReplaceRequest, model.RewriteModifyRequest, model.RewriteReplaceResponse:
		default:
			continue
		}

		ok, groups := matchesRule(rule, curReq.Method, curReq.URL.String())
		if !ok {
			continue
		}

		switch rule.Action.Type {
		case model.RewriteRedirect:
			if err := applyRedirect(curReq, rule.Action, groups); err == nil {
				matches = append(matches, model.MatchedRuleRef{
					RuleID:     rule.ID,
					RuleName:   rule.Name,
					ActionType: rule.Action.Type,
					Stage:      "request",
					Summary:    "Redirect -> " + curReq.URL.String(),
				})
			}
		case model.RewriteReplaceRequest:
			var err error
			curBody, err = applyReplaceRequest(curReq, curBody, rule.Action)
			if err != nil {
				return curReq, curBody, nil, matches, err
			}
			matches = append(matches, model.MatchedRuleRef{
				RuleID:     rule.ID,
				RuleName:   rule.Name,
				ActionType: rule.Action.Type,
				Stage:      "request",
				Summary:    "Replace Request",
			})
		case model.RewriteModifyRequest:
			curBody = applyModifyRequest(curReq, curBody, rule.Action.Modifies)
			matches = append(matches, model.MatchedRuleRef{
				RuleID:     rule.ID,
				RuleName:   rule.Name,
				ActionType: rule.Action.Type,
				Stage:      "request",
				Summary:    "Modify Request",
			})
		case model.RewriteReplaceResponse:
			if mockResp == nil {
				var err error
				mockResp, err = buildReplacedResponse(curReq, rule.Action)
				if err != nil {
					return curReq, curBody, nil, matches, err
				}
				matches = append(matches, model.MatchedRuleRef{
					RuleID:     rule.ID,
					RuleName:   rule.Name,
					ActionType: rule.Action.Type,
					Stage:      "response",
					Summary:    fmt.Sprintf("Mock Response %d", mockResp.StatusCode),
				})
			}
		}
	}

	if len(curBody) > 0 {
		bodyCopy := append([]byte(nil), curBody...)
		curReq.Body = io.NopCloser(bytes.NewReader(bodyCopy))
		curReq.GetBody = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(bodyCopy)), nil
		}
		curReq.ContentLength = int64(len(bodyCopy))
	} else if curReq.Method == http.MethodGet || curReq.Method == http.MethodHead {
		curReq.Body = nil
		curReq.GetBody = nil
		curReq.ContentLength = 0
	} else {
		curReq.Body = http.NoBody
		curReq.GetBody = func() (io.ReadCloser, error) { return http.NoBody, nil }
		curReq.ContentLength = 0
	}
	return curReq, curBody, mockResp, matches, nil
}

// ApplyResponse evaluates ModifyResponse rules on an upstream or mocked HTTP response.
func (e *RewriteEngine) ApplyResponse(req *http.Request, resp *http.Response, body []byte) (*http.Response, []byte, []model.MatchedRuleRef, error) {
	rules := e.activeRules()
	if len(rules) == 0 || resp == nil {
		return resp, body, nil, nil
	}

	var matches []model.MatchedRuleRef
	curBody := append([]byte(nil), body...)
	fullURL := ""
	method := ""
	if req != nil {
		method = req.Method
		if req.URL != nil {
			fullURL = req.URL.String()
		}
	}

	for _, rule := range rules {
		if rule.Action.Type != model.RewriteModifyResponse {
			continue
		}
		ok, _ := matchesRule(rule, method, fullURL)
		if !ok {
			continue
		}
		curBody = applyModifyResponse(resp, curBody, rule.Action.Modifies)
		matches = append(matches, model.MatchedRuleRef{
			RuleID:     rule.ID,
			RuleName:   rule.Name,
			ActionType: rule.Action.Type,
			Stage:      "response",
			Summary:    "Modify Response",
		})
	}

	resp.Body = io.NopCloser(bytes.NewReader(curBody))
	resp.ContentLength = int64(len(curBody))
	resp.Header.Set("Content-Length", fmt.Sprintf("%d", len(curBody)))
	return resp, curBody, matches, nil
}

func applyRedirect(req *http.Request, action model.RewriteAction, groups []string) error {
	target := strings.TrimSpace(action.RedirectURL)
	if target == "" {
		return fmt.Errorf("empty redirect url")
	}
	for _, g := range groups {
		if strings.Contains(target, "*") {
			target = strings.Replace(target, "*", g, 1)
		}
	}
	parsed, err := url.Parse(target)
	if err != nil {
		return err
	}
	origHost := req.Host
	if origHost == "" && req.URL != nil {
		origHost = req.URL.Host
	}
	req.URL = parsed
	if action.PreserveHost && origHost != "" {
		req.Host = origHost
		req.Header.Set("Host", origHost)
	} else if parsed.Host != "" {
		req.Host = parsed.Host
		req.Header.Set("Host", parsed.Host)
	}
	return nil
}

func applyReplaceRequest(req *http.Request, curBody []byte, action model.RewriteAction) ([]byte, error) {
	if action.RequestLineEnabled {
		if m := strings.TrimSpace(action.Method); m != "" {
			req.Method = strings.ToUpper(m)
		}
		if p := strings.TrimSpace(action.Path); p != "" {
			if parsed, err := url.Parse(p); err == nil {
				req.URL.Path = parsed.Path
				req.URL.RawQuery = parsed.RawQuery
			} else {
				req.URL.Path = p
			}
		}
	}
	if action.HeadersEnabled {
		replaceHeaders(req.Header, action.Headers)
		if h := req.Header.Get("Host"); h != "" {
			req.Host = h
		}
	}
	if action.BodyEnabled {
		b, err := resolveReplaceBody(action.Body)
		if err != nil {
			return curBody, err
		}
		curBody = b
	}
	return curBody, nil
}

func buildReplacedResponse(req *http.Request, action model.RewriteAction) (*http.Response, error) {
	code := http.StatusOK
	if action.StatusLineEnabled && action.Code > 0 {
		code = action.Code
	}
	headers := make(http.Header)
	if action.HeadersEnabled {
		replaceHeaders(headers, action.Headers)
	}
	if headers.Get("Content-Type") == "" {
		headers.Set("Content-Type", "application/json; charset=utf-8")
	}
	var bodyBytes []byte
	if action.BodyEnabled {
		var err error
		bodyBytes, err = resolveReplaceBody(action.Body)
		if err != nil {
			return nil, err
		}
	}
	headers.Set("Content-Length", fmt.Sprintf("%d", len(bodyBytes)))
	return &http.Response{
		StatusCode:    code,
		Status:        buildStatusLine(code, action.StatusText),
		Proto:         "HTTP/1.1",
		ProtoMajor:    1,
		ProtoMinor:    1,
		Header:        headers,
		Body:          io.NopCloser(bytes.NewReader(bodyBytes)),
		ContentLength: int64(len(bodyBytes)),
		Request:       req,
	}, nil
}

// buildStatusLine 组装状态行，优先使用自定义原因短语，并兼容其中重复携带状态码的写法。
func buildStatusLine(code int, custom string) string {
	text := strings.TrimSpace(custom)
	if text == "" {
		return fmt.Sprintf("%d %s", code, http.StatusText(code))
	}
	if len(text) >= 3 && strings.HasPrefix(text, fmt.Sprintf("%d", code)) {
		text = strings.TrimSpace(text[3:])
	}
	if text == "" {
		text = http.StatusText(code)
	}
	return fmt.Sprintf("%d %s", code, text)
}

const maxRewriteBinaryBytes = 32 << 20

func resolveReplaceBody(body model.RewriteReplaceBody) ([]byte, error) {
	switch body.Type {
	case model.RewriteBodyNone:
		return nil, nil
	case model.RewriteBodyText:
		return []byte(body.Payload), nil
	case model.RewriteBodyBinary:
		p := strings.TrimSpace(body.Payload)
		if p == "" {
			return nil, nil
		}
		info, err := os.Lstat(p)
		if err != nil {
			return nil, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("rewrite body file must not be a symlink")
		}
		if !info.Mode().IsRegular() {
			return nil, fmt.Errorf("rewrite body file must be a regular file")
		}
		if info.Size() > maxRewriteBinaryBytes {
			return nil, fmt.Errorf("rewrite body file exceeds %d bytes", maxRewriteBinaryBytes)
		}
		f, err := os.Open(p)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, maxRewriteBinaryBytes+1))
		if err != nil {
			return nil, err
		}
		if int64(len(data)) > maxRewriteBinaryBytes {
			return nil, fmt.Errorf("rewrite body file exceeds %d bytes", maxRewriteBinaryBytes)
		}
		return data, nil
	default:
		return []byte(body.Payload), nil
	}
}

func replaceHeaders(target http.Header, entries []model.HeaderEntry) {
	for k := range target {
		delete(target, k)
	}
	for _, h := range entries {
		if h.Disabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		target.Add(h.Key, h.Value)
	}
}

func applyModifyRequest(req *http.Request, body []byte, items []model.RewriteModifyItem) []byte {
	curBody := body
	for _, item := range items {
		if !item.IsEnabled {
			continue
		}
		p := item.Modify
		switch item.Type {
		case model.ModifyBody:
			curBody = []byte(ReplaceText(string(curBody), p.Pattern, p.Replacement, p.Regex, p.CaseSensitive))
		case model.ModifyAddQuery:
			if strings.TrimSpace(p.Name) != "" {
				q := req.URL.Query()
				q.Add(p.Name, p.Value)
				req.URL.RawQuery = q.Encode()
			}
		case model.ModifyQuery:
			q := req.URL.Query()
			for k, vals := range q {
				if MatchText(k, p.Pattern, p.Regex, p.CaseSensitive) {
					q[k] = []string{p.Replacement}
					continue
				}
				for idx, v := range vals {
					if MatchText(v, p.Pattern, p.Regex, p.CaseSensitive) {
						vals[idx] = ReplaceText(v, p.Pattern, p.Replacement, p.Regex, p.CaseSensitive)
					}
				}
			}
			req.URL.RawQuery = q.Encode()
		case model.ModifyRemoveQuery:
			q := req.URL.Query()
			for k, vals := range q {
				nameMatch := p.Pattern1 == "" || MatchText(k, p.Pattern1, p.Regex1, p.CaseSensitive1)
				if !nameMatch {
					continue
				}
				if p.Pattern2 == "" {
					delete(q, k)
					continue
				}
				kept := vals[:0]
				for _, v := range vals {
					if !MatchText(v, p.Pattern2, p.Regex2, p.CaseSensitive2) {
						kept = append(kept, v)
					}
				}
				if len(kept) == 0 {
					delete(q, k)
				} else {
					q[k] = kept
				}
			}
			req.URL.RawQuery = q.Encode()
		case model.ModifyAddHeader:
			if strings.TrimSpace(p.Name) != "" {
				req.Header.Set(p.Name, p.Value)
				if strings.EqualFold(p.Name, "Host") {
					req.Host = p.Value
				}
			}
		case model.ModifyHeader:
			applyModifyHeader(req.Header, p)
			if h := req.Header.Get("Host"); h != "" {
				req.Host = h
			}
		case model.ModifyRemoveHeader:
			applyRemoveHeader(req.Header, p)
		}
	}
	return curBody
}

func applyModifyResponse(resp *http.Response, body []byte, items []model.RewriteModifyItem) []byte {
	curBody := body
	for _, item := range items {
		if !item.IsEnabled {
			continue
		}
		p := item.Modify
		switch item.Type {
		case model.ModifyBody:
			curBody = []byte(ReplaceText(string(curBody), p.Pattern, p.Replacement, p.Regex, p.CaseSensitive))
		case model.ModifyAddHeader:
			if strings.TrimSpace(p.Name) != "" {
				resp.Header.Set(p.Name, p.Value)
			}
		case model.ModifyHeader:
			applyModifyHeader(resp.Header, p)
		case model.ModifyRemoveHeader:
			applyRemoveHeader(resp.Header, p)
		}
	}
	return curBody
}

func applyModifyHeader(headers http.Header, p model.RewriteModifyPayload) {
	for k, vals := range headers {
		if MatchText(k, p.Pattern, p.Regex, p.CaseSensitive) {
			headers[k] = []string{p.Replacement}
			continue
		}
		for idx, v := range vals {
			if MatchText(v, p.Pattern, p.Regex, p.CaseSensitive) {
				vals[idx] = ReplaceText(v, p.Pattern, p.Replacement, p.Regex, p.CaseSensitive)
			}
		}
	}
}

func applyRemoveHeader(headers http.Header, p model.RewriteModifyPayload) {
	for k, vals := range headers {
		nameMatch := p.Pattern1 == "" || MatchText(k, p.Pattern1, p.Regex1, p.CaseSensitive1)
		if !nameMatch {
			continue
		}
		if p.Pattern2 == "" {
			delete(headers, k)
			continue
		}
		kept := vals[:0]
		for _, v := range vals {
			if !MatchText(v, p.Pattern2, p.Regex2, p.CaseSensitive2) {
				kept = append(kept, v)
			}
		}
		if len(kept) == 0 {
			delete(headers, k)
		} else {
			headers[k] = kept
		}
	}
}
