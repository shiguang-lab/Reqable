package service

import (
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/storage"
	"golang.org/x/net/publicsuffix"
)

// persistentCookieJar is a CookieJar that snapshots to storage.Store.
type persistentCookieJar struct {
	mu    sync.Mutex
	items []storage.StoredCookie
	store *storage.Store
}

func newPersistentCookieJar(store *storage.Store) *persistentCookieJar {
	j := &persistentCookieJar{store: store, items: []storage.StoredCookie{}}
	if store != nil {
		if loaded, err := store.LoadCookies(); err == nil && loaded != nil {
			j.items = loaded
		}
	}
	return j
}

func (j *persistentCookieJar) Cookies(u *url.URL) []*http.Cookie {
	if u == nil {
		return nil
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	now := time.Now()
	host := strings.ToLower(u.Hostname())
	path := u.Path
	if path == "" {
		path = "/"
	}
	secure := strings.EqualFold(u.Scheme, "https")
	out := make([]*http.Cookie, 0)
	alive := j.items[:0]
	for _, c := range j.items {
		if c.Expires > 0 && time.Unix(c.Expires, 0).Before(now) {
			continue
		}
		alive = append(alive, c)
		if c.Secure && !secure {
			continue
		}
		if !cookieDomainMatch(host, c.Domain, c.HostOnly) {
			continue
		}
		if !cookiePathMatch(path, c.Path) {
			continue
		}
		out = append(out, &http.Cookie{
			Name:     c.Name,
			Value:    c.Value,
			Path:     c.Path,
			Domain:   c.Domain,
			Secure:   c.Secure,
			HttpOnly: c.HTTPOnly,
		})
	}
	j.items = alive
	return out
}

func (j *persistentCookieJar) SetCookies(u *url.URL, cookies []*http.Cookie) {
	if u == nil || len(cookies) == 0 {
		return
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	host := strings.ToLower(u.Hostname())
	for _, raw := range cookies {
		if raw == nil || strings.TrimSpace(raw.Name) == "" {
			continue
		}
		domain := strings.ToLower(strings.TrimSpace(raw.Domain))
		hostOnly := false
		if domain == "" {
			domain = host
			hostOnly = true
		} else {
			domain = strings.TrimPrefix(domain, ".")
			if !cookieDomainAllowedForHost(host, domain) {
				continue
			}
		}
		path := raw.Path
		if path == "" {
			path = "/"
		}
		var expires int64
		if !raw.Expires.IsZero() {
			expires = raw.Expires.Unix()
		} else if raw.MaxAge > 0 {
			expires = time.Now().Add(time.Duration(raw.MaxAge) * time.Second).Unix()
		} else if raw.MaxAge < 0 {
			// delete
			j.items = removeCookie(j.items, raw.Name, domain, path)
			continue
		}
		entry := storage.StoredCookie{
			Name:     raw.Name,
			Value:    raw.Value,
			Domain:   domain,
			Path:     path,
			Expires:  expires,
			Secure:   raw.Secure,
			HTTPOnly: raw.HttpOnly,
			HostOnly: hostOnly,
		}
		switch raw.SameSite {
		case http.SameSiteStrictMode:
			entry.SameSite = "strict"
		case http.SameSiteLaxMode:
			entry.SameSite = "lax"
		case http.SameSiteNoneMode:
			entry.SameSite = "none"
		}
		j.items = removeCookie(j.items, entry.Name, entry.Domain, entry.Path)
		j.items = append(j.items, entry)
	}
	j.persistLocked()
}

func (j *persistentCookieJar) persistLocked() {
	if j.store == nil {
		return
	}
	_ = j.store.SaveCookies(append([]storage.StoredCookie(nil), j.items...))
}

func removeCookie(items []storage.StoredCookie, name, domain, path string) []storage.StoredCookie {
	out := items[:0]
	for _, c := range items {
		if strings.EqualFold(c.Name, name) && strings.EqualFold(c.Domain, domain) && c.Path == path {
			continue
		}
		out = append(out, c)
	}
	return out
}

func cookieDomainAllowedForHost(host, domain string) bool {
	host = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	domain = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(domain)), ".")
	if host == "" || domain == "" {
		return false
	}
	if host == domain {
		return true
	}
	// IP literals may only set host-matching cookies.
	if net.ParseIP(host) != nil || net.ParseIP(domain) != nil {
		return false
	}
	// Reject bare TLDs and public suffixes (e.g. "com", "co.uk", "ne.jp").
	if !strings.Contains(domain, ".") {
		return false
	}
	if etld, err := publicsuffix.EffectiveTLDPlusOne(domain); err != nil || etld == "" {
		return false
	}
	return strings.HasSuffix(host, "."+domain)
}

func cookieDomainMatch(host, domain string, hostOnly bool) bool {
	host = strings.ToLower(host)
	domain = strings.ToLower(strings.TrimPrefix(domain, "."))
	if hostOnly {
		return host == domain
	}
	if host == domain {
		return true
	}
	return strings.HasSuffix(host, "."+domain)
}

func cookiePathMatch(reqPath, cookiePath string) bool {
	if cookiePath == "" {
		cookiePath = "/"
	}
	if !strings.HasPrefix(reqPath, cookiePath) {
		return false
	}
	if len(reqPath) == len(cookiePath) {
		return true
	}
	return strings.HasSuffix(cookiePath, "/") || reqPath[len(cookiePath)] == '/'
}
