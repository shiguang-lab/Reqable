package service

import (
	"crypto/md5"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"hash"
	"io"
	"net/http"
	"strings"
)

type digestChallenge struct {
	Realm     string
	Nonce     string
	Opaque    string
	Algorithm string
	QOP       string
	Stale     bool
}

func parseDigestChallenge(header string) (digestChallenge, bool) {
	h := strings.TrimSpace(header)
	if h == "" || !strings.HasPrefix(strings.ToLower(h), "digest") {
		return digestChallenge{}, false
	}
	rest := strings.TrimSpace(h[len("digest"):])
	out := digestChallenge{Algorithm: "MD5"}
	for _, part := range splitAuthParams(rest) {
		k, v, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		k = strings.ToLower(strings.TrimSpace(k))
		v = strings.Trim(strings.TrimSpace(v), `"`)
		switch k {
		case "realm":
			out.Realm = v
		case "nonce":
			out.Nonce = v
		case "opaque":
			out.Opaque = v
		case "algorithm":
			out.Algorithm = v
		case "qop":
			// Prefer auth over auth-int when multiple offered.
			for _, q := range strings.Split(v, ",") {
				q = strings.TrimSpace(q)
				if q == "auth" || (out.QOP == "" && q == "auth-int") {
					out.QOP = q
					if q == "auth" {
						break
					}
				}
			}
		case "stale":
			out.Stale = strings.EqualFold(v, "true")
		}
	}
	if out.Realm == "" || out.Nonce == "" {
		return digestChallenge{}, false
	}
	return out, true
}

func splitAuthParams(s string) []string {
	var parts []string
	var b strings.Builder
	inQuote := false
	for i := 0; i < len(s); i++ {
		ch := s[i]
		switch ch {
		case '"':
			inQuote = !inQuote
			b.WriteByte(ch)
		case ',':
			if inQuote {
				b.WriteByte(ch)
			} else {
				if t := strings.TrimSpace(b.String()); t != "" {
					parts = append(parts, t)
				}
				b.Reset()
			}
		default:
			b.WriteByte(ch)
		}
	}
	if t := strings.TrimSpace(b.String()); t != "" {
		parts = append(parts, t)
	}
	return parts
}

func newCnonce() string {
	buf := make([]byte, 8)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}

func digestHash(algo string) func(string) string {
	upper := strings.ToUpper(algo)
	var neo func() hash.Hash
	switch {
	case strings.HasPrefix(upper, "SHA-256"):
		neo = sha256.New
	default:
		neo = md5.New
	}
	return func(s string) string {
		h := neo()
		_, _ = io.WriteString(h, s)
		return hex.EncodeToString(h.Sum(nil))
	}
}

func buildDigestAuthorization(
	user, pass, method, requestURI string,
	body []byte,
	ch digestChallenge,
	nc int,
	cnonce string,
) string {
	h := digestHash(ch.Algorithm)
	ha1 := h(fmt.Sprintf("%s:%s:%s", user, ch.Realm, pass))
	if strings.HasSuffix(strings.ToUpper(ch.Algorithm), "-SESS") {
		ha1 = h(fmt.Sprintf("%s:%s:%s", ha1, ch.Nonce, cnonce))
	}

	var ha2 string
	qop := ch.QOP
	if qop == "auth-int" {
		ha2 = h(fmt.Sprintf("%s:%s:%s", method, requestURI, h(string(body))))
	} else {
		ha2 = h(fmt.Sprintf("%s:%s", method, requestURI))
		if qop != "" && qop != "auth" {
			qop = "auth"
		}
	}

	ncStr := fmt.Sprintf("%08x", nc)
	var response string
	if qop == "" {
		response = h(fmt.Sprintf("%s:%s:%s", ha1, ch.Nonce, ha2))
	} else {
		response = h(fmt.Sprintf("%s:%s:%s:%s:%s:%s", ha1, ch.Nonce, ncStr, cnonce, qop, ha2))
	}

	var b strings.Builder
	b.WriteString(`Digest username="` + escapeDigestQuoted(user) + `"`)
	b.WriteString(`, realm="` + escapeDigestQuoted(ch.Realm) + `"`)
	b.WriteString(`, nonce="` + escapeDigestQuoted(ch.Nonce) + `"`)
	b.WriteString(`, uri="` + escapeDigestQuoted(requestURI) + `"`)
	b.WriteString(`, response="` + response + `"`)
	if ch.Algorithm != "" {
		b.WriteString(`, algorithm=` + ch.Algorithm)
	}
	if qop != "" {
		b.WriteString(`, qop=` + qop)
		b.WriteString(`, nc=` + ncStr)
		b.WriteString(`, cnonce="` + cnonce + `"`)
	}
	if ch.Opaque != "" {
		b.WriteString(`, opaque="` + escapeDigestQuoted(ch.Opaque) + `"`)
	}
	return b.String()
}

func escapeDigestQuoted(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `"`, `\"`)
	return s
}

func digestRequestURI(req *http.Request) string {
	if req == nil || req.URL == nil {
		return "/"
	}
	uri := req.URL.RequestURI()
	if uri == "" {
		uri = req.URL.Path
	}
	if uri == "" {
		uri = "/"
	}
	return uri
}

func findDigestChallenge(resp *http.Response) (digestChallenge, bool) {
	if resp == nil {
		return digestChallenge{}, false
	}
	for _, v := range resp.Header.Values("WWW-Authenticate") {
		if ch, ok := parseDigestChallenge(v); ok {
			return ch, true
		}
	}
	return digestChallenge{}, false
}
