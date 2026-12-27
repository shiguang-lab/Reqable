package filter

import (
	"fmt"
	"regexp"
	"strings"
	"sync"

	"github.com/askable/askable/engine/model"
)

var (
	filterRegexCacheMu sync.RWMutex
	filterRegexCache   = make(map[string]*regexp.Regexp)
)

func compileFilterRegexp(expr string) (*regexp.Regexp, error) {
	filterRegexCacheMu.RLock()
	re, ok := filterRegexCache[expr]
	filterRegexCacheMu.RUnlock()
	if ok {
		return re, nil
	}
	re, err := regexp.Compile(expr)
	if err != nil {
		return nil, err
	}
	filterRegexCacheMu.Lock()
	if existing, exists := filterRegexCache[expr]; exists {
		filterRegexCacheMu.Unlock()
		return existing, nil
	}
	if len(filterRegexCache) >= 2048 {
		filterRegexCache = make(map[string]*regexp.Regexp)
	}
	filterRegexCache[expr] = re
	filterRegexCacheMu.Unlock()
	return re, nil
}

// BodyLoader lazily loads offloaded (reqBodyText, respBodyText) for a record during deep/body search.
type BodyLoader func(rec *model.TrafficRecord) (reqBodyText string, respBodyText string)

// MatchRecord evaluates whether rec satisfies all active criteria in query (logical AND across groups).
func MatchRecord(rec *model.TrafficRecord, query model.FilterQuery) bool {
	return MatchRecordWithBody(rec, query, nil)
}

// MatchRecordWithBody evaluates query against rec, using loadBody lazily only if a body-scope condition is checked.
func MatchRecordWithBody(rec *model.TrafficRecord, query model.FilterQuery, loadBody BodyLoader) bool {
	if rec == nil {
		return false
	}

	if query.OnlyBookmarked && !rec.Bookmarked {
		return false
	}

	// Workbench bookmark selection (OR): "host" or "host/path..." same as domain selection
	if len(query.SelectedBookmarks) > 0 {
		matched := false
		for _, key := range query.SelectedBookmarks {
			if matchDomainSelection(rec, key) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	if query.OnlyFavorited && !rec.Favorited {
		return false
	}
	if query.OnlyRewritten && len(rec.MatchedRules) == 0 {
		return false
	}

	if query.SchemeFilter != "" {
		sf := strings.ToLower(query.SchemeFilter)
		switch sf {
		case "http", "https":
			if !strings.EqualFold(rec.Scheme, sf) {
				return false
			}
		case "websocket":
			if rec.MediaCategory != model.MediaWebSocket && !strings.Contains(strings.ToLower(rec.Protocol), "websocket") {
				return false
			}
		case "sse":
			ct := strings.ToLower(rec.ContentType)
			if !strings.Contains(strings.ToLower(rec.Protocol), "sse") && !strings.Contains(ct, "text/event-stream") {
				return false
			}
		}
	}

	if query.ProtocolFilter != "" {
		pf := strings.ToLower(query.ProtocolFilter)
		lp := strings.ToLower(rec.Protocol)
		switch pf {
		case "http1":
			if !strings.Contains(lp, "1.1") && !strings.Contains(lp, "1.0") {
				return false
			}
		case "http2":
			if !strings.Contains(lp, "2") && lp != "h2" {
				return false
			}
		case "http3":
			if !strings.Contains(lp, "3") && lp != "h3" {
				return false
			}
		}
	}

	if len(query.MediaFilters) > 0 {
		matched := false
		for _, m := range query.MediaFilters {
			if rec.MediaCategory == m {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}

	if len(query.StatusGroups) > 0 {
		matched := false
		for _, g := range query.StatusGroups {
			if matchStatusGroup(rec.StatusCode, g) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}

	// Workbench Device selection (OR across selected devices)
	if len(query.SelectedDevices) > 0 {
		device := rec.DeviceLabel()
		matched := false
		for _, d := range query.SelectedDevices {
			if strings.EqualFold(d, device) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}

	// Workbench Application selection (OR across selected apps)
	if len(query.SelectedApps) > 0 {
		matched := false
		for _, app := range query.SelectedApps {
			if strings.EqualFold(app, rec.AppID) || strings.EqualFold(app, rec.AppName) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}

	// Workbench Domain selection (OR across selected domain/path keys)
	if len(query.SelectedDomains) > 0 {
		matched := false
		for _, dom := range query.SelectedDomains {
			if matchDomainSelection(rec, dom) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}

	if kw := strings.TrimSpace(query.QuickKeyword); kw != "" {
		if !matchScope(rec, model.ScopeAll, kw, false, false, "contains", false, loadBody) {
			return false
		}
	}

	for _, cond := range query.Conditions {
		if !cond.Enabled {
			continue
		}
		if !matchCondition(rec, cond, loadBody) {
			return false
		}
	}

	return true
}

func matchStatusGroup(code int, group string) bool {
	switch strings.ToLower(group) {
	case "1xx":
		return code >= 100 && code < 200
	case "2xx":
		return code >= 200 && code < 300
	case "3xx":
		return code >= 300 && code < 400
	case "4xx":
		return code >= 400 && code < 500
	case "5xx":
		return code >= 500 && code < 600
	default:
		return false
	}
}

func matchDomainSelection(rec *model.TrafficRecord, selection string) bool {
	selection = strings.TrimSpace(selection)
	if selection == "" {
		return true
	}
	if !strings.Contains(selection, "/") {
		return strings.EqualFold(rec.Host, selection)
	}
	parts := strings.SplitN(selection, "/", 2)
	host := parts[0]
	prefix := "/" + parts[1]
	if !strings.EqualFold(rec.Host, host) {
		return false
	}
	return prefix == "/" || rec.Path == prefix || strings.HasPrefix(rec.Path, prefix+"/")
}

func matchCondition(rec *model.TrafficRecord, cond model.SearchCondition, loadBody BodyLoader) bool {
	if len(cond.Values) > 0 {
		switch cond.Scope {
		case model.ScopeMethod:
			for _, v := range cond.Values {
				if strings.EqualFold(rec.Method, v) {
					return true
				}
			}
			return false
		case model.ScopeCode:
			codeStr := fmt.Sprintf("%d", rec.StatusCode)
			for _, v := range cond.Values {
				if v == codeStr || matchStatusGroup(rec.StatusCode, v) {
					return true
				}
			}
			return false
		}
	}
	if strings.TrimSpace(cond.Pattern) == "" {
		return true
	}
	matched := matchScope(rec, cond.Scope, cond.Pattern, cond.Regex, cond.CaseSensitive, cond.Operator, cond.DeepSearch, loadBody)
	if isNegatedOperator(cond.Operator) {
		return !matched
	}
	return matched
}

func isNegatedOperator(op string) bool {
	switch op {
	case "not_contains", "not_equals", "not_wildcard", "not_regex":
		return true
	default:
		return false
	}
}

func headerValue(headers []model.HeaderEntry, key string) string {
	for _, h := range headers {
		if strings.EqualFold(h.Key, key) {
			return h.Value
		}
	}
	return ""
}

func resolveBodyTexts(rec *model.TrafficRecord, loadBody BodyLoader) (string, string) {
	if rec.BlobLength > 0 && loadBody != nil && rec.ReqBodyText == "" && rec.RespBodyText == "" && (rec.ReqBodySize > 0 || rec.RespBodySize > 0) {
		return loadBody(rec)
	}
	return rec.ReqBodyText, rec.RespBodyText
}

func matchScope(rec *model.TrafficRecord, scope model.SearchScope, pattern string, isRegex, caseSensitive bool, operator string, deepSearch bool, loadBody BodyLoader) bool {
	switch scope {
	case model.ScopeURL:
		return evalPattern(rec.URL, pattern, isRegex, caseSensitive, operator)
	case model.ScopeHost:
		return evalPattern(rec.Host, pattern, isRegex, caseSensitive, operator)
	case model.ScopeIP, model.ScopeServerAddr:
		return evalPattern(rec.RemoteAddr, pattern, isRegex, caseSensitive, operator)
	case model.ScopeClientAddr:
		return evalPattern(rec.ClientAddr, pattern, isRegex, caseSensitive, operator)
	case model.ScopeMethod:
		return evalPattern(rec.Method, pattern, isRegex, caseSensitive, operator)
	case model.ScopeCode:
		return evalPattern(fmt.Sprintf("%d", rec.StatusCode), pattern, isRegex, caseSensitive, operator)
	case model.ScopeReqType:
		reqCT := rec.ReqContentType
		if reqCT == "" {
			reqCT = headerValue(rec.ReqHeaders, "Content-Type")
		}
		return evalPattern(reqCT, pattern, isRegex, caseSensitive, operator)
	case model.ScopeReqHeaders:
		return headersMatch(rec.ReqHeaders, pattern, isRegex, caseSensitive, operator)
	case model.ScopeReqBody:
		reqText, _ := resolveBodyTexts(rec, loadBody)
		return evalPattern(reqText, pattern, isRegex, caseSensitive, operator)
	case model.ScopeRespType:
		return evalPattern(rec.ContentType, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(string(rec.MediaCategory), pattern, isRegex, caseSensitive, operator)
	case model.ScopeRespHeaders:
		return headersMatch(rec.RespHeaders, pattern, isRegex, caseSensitive, operator)
	case model.ScopeRespBody:
		_, respText := resolveBodyTexts(rec, loadBody)
		return evalPattern(respText, pattern, isRegex, caseSensitive, operator)
	case model.ScopeHeaders:
		return headersMatch(rec.ReqHeaders, pattern, isRegex, caseSensitive, operator) ||
			headersMatch(rec.RespHeaders, pattern, isRegex, caseSensitive, operator)
	case model.ScopeBody:
		reqText, respText := resolveBodyTexts(rec, loadBody)
		return evalPattern(reqText, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(respText, pattern, isRegex, caseSensitive, operator)
	case model.ScopeHighlight:
		return evalPattern(rec.Highlight, pattern, isRegex, caseSensitive, operator)
	case model.ScopeInterceptor:
		for _, mr := range rec.MatchedRules {
			if evalPattern(mr.RuleName, pattern, isRegex, caseSensitive, operator) ||
				evalPattern(mr.Summary, pattern, isRegex, caseSensitive, operator) {
				return true
			}
		}
		return false
	case model.ScopeNote:
		return evalPattern(rec.Note, pattern, isRegex, caseSensitive, operator)
	case model.ScopeConsole:
		return evalPattern(rec.ErrorMessage, pattern, isRegex, caseSensitive, operator)
	case model.ScopeAll:
		fallthrough
	default:
		if evalPattern(rec.URL, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(rec.Method, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(rec.AppName, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(rec.RemoteAddr, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(rec.ClientAddr, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(rec.Note, pattern, isRegex, caseSensitive, operator) ||
			evalPattern(fmt.Sprintf("%d", rec.StatusCode), pattern, isRegex, caseSensitive, operator) {
			return true
		}
		if deepSearch || operator != "" {
			if headersMatch(rec.ReqHeaders, pattern, isRegex, caseSensitive, operator) ||
				headersMatch(rec.RespHeaders, pattern, isRegex, caseSensitive, operator) {
				return true
			}
			reqText, respText := resolveBodyTexts(rec, loadBody)
			if evalPattern(reqText, pattern, isRegex, caseSensitive, operator) ||
				evalPattern(respText, pattern, isRegex, caseSensitive, operator) {
				return true
			}
		}
		return false
	}
}

func headersMatch(headers []model.HeaderEntry, pattern string, isRegex, caseSensitive bool, operator string) bool {
	for _, h := range headers {
		if evalPattern(h.Key+": "+h.Value, pattern, isRegex, caseSensitive, operator) {
			return true
		}
	}
	return false
}

func wildcardToRegexp(pattern string) string {
	var b strings.Builder
	b.WriteByte('^')
	for i := 0; i < len(pattern); i++ {
		switch pattern[i] {
		case '*':
			b.WriteString(".*")
		case '?':
			b.WriteByte('.')
		default:
			b.WriteString(regexp.QuoteMeta(string(pattern[i])))
		}
	}
	b.WriteByte('$')
	return b.String()
}

func evalPattern(haystack, pattern string, isRegex, caseSensitive bool, operator string) bool {
	if haystack == "" {
		return false
	}
	if isRegex || operator == "regex" || operator == "not_regex" {
		expr := pattern
		if !caseSensitive {
			expr = "(?i)" + expr
		}
		re, err := compileFilterRegexp(expr)
		if err != nil {
			return false
		}
		return re.MatchString(haystack)
	}
	if operator == "wildcard" || operator == "not_wildcard" {
		expr := wildcardToRegexp(pattern)
		if !caseSensitive {
			expr = "(?i)" + expr
		}
		re, err := compileFilterRegexp(expr)
		if err != nil {
			return false
		}
		return re.MatchString(haystack)
	}
	h, p := haystack, pattern
	if !caseSensitive {
		h = strings.ToLower(h)
		p = strings.ToLower(p)
	}
	switch operator {
	case "equals", "not_equals":
		return h == p
	case "starts_with":
		return strings.HasPrefix(h, p)
	case "ends_with":
		return strings.HasSuffix(h, p)
	default:
		return strings.Contains(h, p)
	}
}
