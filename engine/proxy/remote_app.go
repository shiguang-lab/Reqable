package proxy

import (
	"net"
	"net/http"
	"strings"
	"unicode"

	"github.com/askable/askable/platform/procinfo"
)

const unknownRemoteAppName = "未知应用"

var ignoredUATokens = map[string]struct{}{
	"mozilla":            {},
	"applewebkit":        {},
	"khtml":              {},
	"gecko":              {},
	"webkit":             {},
	"blink":              {},
	"trident":            {},
	"presto":             {},
	"mobile":             {},
	"version":            {},
	"tablet":             {},
	"nettype":            {},
	"language":           {},
	"lang":               {},
	"os":                 {},
	"ios":                {},
	"android":            {},
	"iphone":             {},
	"ipad":               {},
	"ipod":               {},
	"linux":              {},
	"macintosh":          {},
	"windows":            {},
	"darwin":             {},
	"cfnetwork":          {},
	"dalvik":             {},
	"build":              {},
	"scale":              {},
	"dpi":                {},
	"pixel":              {},
	"screen":             {},
	"network":            {},
	"wifi":               {},
	"4g":                 {},
	"5g":                 {},
	"cpu":                {},
	"okhttp":             {},
	"dart":               {},
	"go-http-client":     {},
	"java":               {},
	"apache-httpclient":  {},
	"python-requests":    {},
	"python-urllib":      {},
	"aiohttp":            {},
	"httpx":              {},
	"axios":              {},
	"node-fetch":         {},
	"undici":             {},
	"got":                {},
	"superagent":         {},
	"libcurl":            {},
	"nsurlsession":       {},
	"urlsession":         {},
	"alamofire":          {},
	"afnetworking":       {},
	"retrofit":           {},
	"ktor":               {},
}

var browserUATokens = map[string]int{
	"safari":  1,
	"chrome":  2,
	"crios":   2,
	"firefox": 3,
	"fxios":   3,
	"opera":   3,
	"opr":     3,
	"edge":    4,
	"edg":     4,
	"edga":    4,
	"edgios":  4,
}

func isRemoteClientAddr(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	ip := net.ParseIP(strings.TrimSpace(host))
	return ip != nil && !ip.IsLoopback()
}

func getHeaderCaseInsensitive(headers http.Header, key string) string {
	if len(headers) == 0 {
		return ""
	}
	if v := strings.TrimSpace(headers.Get(key)); v != "" {
		return v
	}
	for k, vals := range headers {
		if strings.EqualFold(k, key) {
			for _, val := range vals {
				if trimmed := strings.TrimSpace(val); trimmed != "" {
					return trimmed
				}
			}
		}
	}
	return ""
}

// resolveProcWithHeaders resolves process/app attribution for a request.
// For non-local (remote/VPN) clients, it checks appSource header first, then
// User-Agent app name, falling back to "未知应用" when neither matches.
func (s *Server) resolveProcWithHeaders(remoteAddr string, headers http.Header) procinfo.Info {
	if !isRemoteClientAddr(remoteAddr) {
		return s.resolveProc(remoteAddr)
	}
	if appSource := getHeaderCaseInsensitive(headers, "appSource"); appSource != "" {
		return procinfo.Info{
			AppName: appSource,
			AppID:   "remote:" + strings.ToLower(appSource),
			AppIcon: "text:" + appSource,
		}
	}
	if ua := getHeaderCaseInsensitive(headers, "User-Agent"); ua != "" {
		if appName := extractAppNameFromUserAgent(ua); appName != "" {
			return procinfo.Info{
				AppName: appName,
				AppID:   "remote:" + strings.ToLower(appName),
				AppIcon: "text:" + appName,
			}
		}
	}
	return procinfo.Info{
		AppName: unknownRemoteAppName,
		AppID:   "unknown",
	}
}

// stripUAParentheses removes parenthesized metadata blocks like "(iPhone; ...)"
// while preserving token boundaries outside parentheses.
func stripUAParentheses(ua string) string {
	var b strings.Builder
	b.Grow(len(ua))
	depth := 0
	for _, r := range ua {
		switch r {
		case '(':
			if depth == 0 {
				b.WriteByte(' ')
			}
			depth++
		case ')':
			if depth > 0 {
				depth--
			}
			if depth == 0 {
				b.WriteByte(' ')
			}
		default:
			if depth == 0 {
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}

func isValidExtractedAppName(name string) bool {
	if name == "" || len(name) > 64 {
		return false
	}
	hasLetter := false
	for _, r := range name {
		if unicode.IsLetter(r) {
			hasLetter = true
			break
		}
	}
	return hasLetter
}

func extractAppNameFromUserAgent(ua string) string {
	ua = strings.TrimSpace(ua)
	if ua == "" {
		return ""
	}
	cleaned := stripUAParentheses(ua)
	fields := strings.Fields(cleaned)
	if len(fields) == 0 {
		return ""
	}

	isMozilla := strings.HasPrefix(strings.ToLower(fields[0]), "mozilla/") ||
		strings.EqualFold(fields[0], "mozilla")

	var appCandidates []string
	var browserCandidates []string

	for _, tok := range fields {
		name := tok
		if idx := strings.IndexByte(name, '/'); idx >= 0 {
			name = name[:idx]
		}
		name = strings.Trim(name, ",;")
		if !isValidExtractedAppName(name) {
			continue
		}
		lower := strings.ToLower(name)
		if _, skip := ignoredUATokens[lower]; skip {
			continue
		}
		if !isMozilla {
			return name
		}
		if _, isBrowser := browserUATokens[lower]; isBrowser {
			browserCandidates = append(browserCandidates, name)
		} else {
			appCandidates = append(appCandidates, name)
		}
	}

	if len(appCandidates) > 0 {
		return appCandidates[len(appCandidates)-1]
	}
	if len(browserCandidates) > 0 {
		best := browserCandidates[0]
		bestRank := browserUATokens[strings.ToLower(best)]
		for _, b := range browserCandidates[1:] {
			if rank := browserUATokens[strings.ToLower(b)]; rank >= bestRank {
				best = b
				bestRank = rank
			}
		}
		return best
	}
	return ""
}
