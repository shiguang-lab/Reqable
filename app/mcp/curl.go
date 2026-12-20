package mcp

import (
	"encoding/base64"
	"fmt"
	"net/url"
	"strings"
	"unicode"

	"github.com/askable/askable/engine/model"
)

// ParsedCURL represents an HTTP request parsed from a cURL command string.
type ParsedCURL struct {
	Method      string
	URL         string
	Headers     []model.HeaderEntry
	Body        string
	BodyType    string
	AuthType    string
	AuthUser    string
	AuthPass    string
	SSLVerify   *bool
}

// ParseCURL parses a cURL command into structured HTTP request fields.
func ParseCURL(raw string) (ParsedCURL, error) {
	tokens, err := splitShellArgs(raw)
	if err != nil {
		return ParsedCURL{}, err
	}
	if len(tokens) == 0 {
		return ParsedCURL{}, fmt.Errorf("empty cURL command")
	}
	idx := 0
	if strings.EqualFold(tokens[0], "curl") {
		idx = 1
	}

	var out ParsedCURL
	var methodExplicit bool
	var useGet bool
	var dataParts []string

	for i := idx; i < len(tokens); i++ {
		tok := tokens[i]
		next := func() (string, bool) {
			if i+1 < len(tokens) {
				i++
				return tokens[i], true
			}
			return "", false
		}

		switch {
		case tok == "-X" || tok == "--request":
			if v, ok := next(); ok {
				out.Method = strings.ToUpper(strings.TrimSpace(v))
				methodExplicit = true
			}
		case strings.HasPrefix(tok, "-X") && len(tok) > 2:
			out.Method = strings.ToUpper(strings.TrimSpace(tok[2:]))
			methodExplicit = true
		case strings.HasPrefix(tok, "--request="):
			out.Method = strings.ToUpper(strings.TrimSpace(strings.TrimPrefix(tok, "--request=")))
			methodExplicit = true
		case tok == "-H" || tok == "--header":
			if v, ok := next(); ok {
				addHeader(&out.Headers, v)
			}
		case strings.HasPrefix(tok, "--header="):
			addHeader(&out.Headers, strings.TrimPrefix(tok, "--header="))
		case tok == "-d" || tok == "--data" || tok == "--data-raw" || tok == "--data-binary" || tok == "--data-ascii" || tok == "--data-urlencode":
			if v, ok := next(); ok {
				dataParts = append(dataParts, v)
			}
		case strings.HasPrefix(tok, "--data="):
			dataParts = append(dataParts, strings.TrimPrefix(tok, "--data="))
		case strings.HasPrefix(tok, "--data-raw="):
			dataParts = append(dataParts, strings.TrimPrefix(tok, "--data-raw="))
		case strings.HasPrefix(tok, "--data-binary="):
			dataParts = append(dataParts, strings.TrimPrefix(tok, "--data-binary="))
		case tok == "--url":
			if v, ok := next(); ok {
				out.URL = strings.TrimSpace(v)
			}
		case strings.HasPrefix(tok, "--url="):
			out.URL = strings.TrimSpace(strings.TrimPrefix(tok, "--url="))
		case tok == "-A" || tok == "--user-agent":
			if v, ok := next(); ok {
				out.Headers = append(out.Headers, model.HeaderEntry{Key: "User-Agent", Value: v})
			}
		case tok == "-b" || tok == "--cookie":
			if v, ok := next(); ok {
				out.Headers = append(out.Headers, model.HeaderEntry{Key: "Cookie", Value: v})
			}
		case tok == "-u" || tok == "--user":
			if v, ok := next(); ok {
				user, pass, _ := strings.Cut(v, ":")
				out.AuthType = "basic"
				out.AuthUser = user
				out.AuthPass = pass
				encoded := base64.StdEncoding.EncodeToString([]byte(v))
				out.Headers = append(out.Headers, model.HeaderEntry{Key: "Authorization", Value: "Basic " + encoded})
			}
		case tok == "-G" || tok == "--get":
			useGet = true
		case tok == "-k" || tok == "--insecure":
			f := false
			out.SSLVerify = &f
		case tok == "--compressed" || tok == "-L" || tok == "--location" || tok == "-i" || tok == "--include" || tok == "-s" || tok == "--silent" || tok == "-v" || tok == "--verbose":
			// known no-arg flags
		case tok == "-o" || tok == "--output" || tok == "-x" || tok == "--proxy" || tok == "--connect-timeout" || tok == "-m" || tok == "--max-time":
			_, _ = next() // consume flag value
		case !strings.HasPrefix(tok, "-"):
			if out.URL == "" {
				out.URL = strings.TrimSpace(tok)
			}
		}
	}

	if out.URL == "" {
		return ParsedCURL{}, fmt.Errorf("no URL found in cURL command")
	}
	if !strings.Contains(out.URL, "://") {
		out.URL = "http://" + out.URL
	}

	if len(dataParts) > 0 {
		joined := strings.Join(dataParts, "&")
		if useGet {
			u, err := url.Parse(out.URL)
			if err == nil {
				if u.RawQuery != "" {
					u.RawQuery += "&" + joined
				} else {
					u.RawQuery = joined
				}
				out.URL = u.String()
			}
		} else {
			out.Body = joined
			out.BodyType = detectBodyType(out.Headers, joined)
		}
	}

	if !methodExplicit {
		if len(dataParts) > 0 && !useGet {
			out.Method = "POST"
		} else {
			out.Method = "GET"
		}
	}
	if out.Method == "" {
		out.Method = "GET"
	}
	if out.BodyType == "" && out.Body != "" {
		out.BodyType = "raw"
	}
	return out, nil
}

func addHeader(headers *[]model.HeaderEntry, raw string) {
	k, v, ok := strings.Cut(raw, ":")
	if !ok {
		return
	}
	k = strings.TrimSpace(k)
	v = strings.TrimSpace(v)
	if k == "" {
		return
	}
	*headers = append(*headers, model.HeaderEntry{Key: k, Value: v})
}

func detectBodyType(headers []model.HeaderEntry, body string) string {
	for _, h := range headers {
		if strings.EqualFold(h.Key, "Content-Type") {
			ct := strings.ToLower(h.Value)
			switch {
			case strings.Contains(ct, "json"):
				return "json"
			case strings.Contains(ct, "x-www-form-urlencoded"):
				return "x-www-form-urlencoded"
			case strings.Contains(ct, "xml"):
				return "xml"
			}
		}
	}
	trimmed := strings.TrimSpace(body)
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		return "json"
	}
	return "raw"
}

// GenerateCURLFromSaved generates a cURL command from a SavedRequest.
func GenerateCURLFromSaved(req model.SavedRequest) string {
	var b strings.Builder
	b.WriteString("curl")
	method := strings.ToUpper(strings.TrimSpace(req.Method))
	if method == "" {
		method = "GET"
	}
	if method != "GET" {
		b.WriteString(" -X ")
		b.WriteString(method)
	}
	targetURL := req.URL
	if len(req.Params) > 0 {
		if u, err := url.Parse(targetURL); err == nil {
			q := u.Query()
			for _, p := range req.Params {
				if !p.Disabled && p.Key != "" {
					q.Add(p.Key, p.Value)
				}
			}
			u.RawQuery = q.Encode()
			targetURL = u.String()
		}
	}
	b.WriteString(" '")
	b.WriteString(escapeShellSingleQuotes(targetURL))
	b.WriteString("'")
	for _, h := range req.Headers {
		if h.Disabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		b.WriteString(" \\\n  -H '")
		b.WriteString(escapeShellSingleQuotes(h.Key + ": " + h.Value))
		b.WriteString("'")
	}
	if req.Body != "" {
		b.WriteString(" \\\n  --data-raw '")
		b.WriteString(escapeShellSingleQuotes(req.Body))
		b.WriteString("'")
	}
	return b.String()
}

func escapeShellSingleQuotes(s string) string {
	return strings.ReplaceAll(s, "'", `'\''`)
}

func splitShellArgs(input string) ([]string, error) {
	// Normalize line continuations (`\` followed by newline).
	input = strings.ReplaceAll(input, "\\\r\n", " ")
	input = strings.ReplaceAll(input, "\\\n", " ")

	var args []string
	var cur strings.Builder
	inSingle := false
	inDouble := false
	hasToken := false

	runes := []rune(input)
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		switch {
		case inSingle:
			if r == '\'' {
				inSingle = false
			} else {
				cur.WriteRune(r)
			}
		case inDouble:
			if r == '"' {
				inDouble = false
			} else if r == '\\' && i+1 < len(runes) {
				i++
				cur.WriteRune(runes[i])
			} else {
				cur.WriteRune(r)
			}
		default:
			if unicode.IsSpace(r) {
				if hasToken {
					args = append(args, cur.String())
					cur.Reset()
					hasToken = false
				}
			} else if r == '\'' {
				inSingle = true
				hasToken = true
			} else if r == '"' {
				inDouble = true
				hasToken = true
			} else if r == '\\' && i+1 < len(runes) {
				i++
				cur.WriteRune(runes[i])
				hasToken = true
			} else {
				cur.WriteRune(r)
				hasToken = true
			}
		}
	}
	if inSingle || inDouble {
		return nil, fmt.Errorf("unterminated quote in cURL command")
	}
	if hasToken {
		args = append(args, cur.String())
	}
	return args, nil
}
