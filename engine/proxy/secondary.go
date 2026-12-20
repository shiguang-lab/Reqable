package proxy

import (
	"net"
	"net/url"
	"strings"

	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
)

type compiledSecondaryRule struct {
	pattern string
	url     *url.URL
}

func parseSecondaryURL(rawURL string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return nil, err
	}
	if parsed.Scheme == "" || parsed.Host == "" {
		return nil, errInvalidSecondaryURL
	}
	return parsed, nil
}

var errInvalidSecondaryURL = errString("secondary proxy URL must include a scheme and host")

type errString string

func (e errString) Error() string { return string(e) }

func cloneProxyURL(in *url.URL) *url.URL {
	if in == nil {
		return nil
	}
	cloned := *in
	return &cloned
}

// SetSecondaryProxyRules replaces host-specific upstream proxy rules.
// Disabled rules and rules with an empty URL are ignored.
func (s *Server) SetSecondaryProxyRules(rulesIn []model.SecondaryProxyRule) error {
	compiled := make([]compiledSecondaryRule, 0, len(rulesIn))
	for _, rule := range rulesIn {
		if !rule.Enabled || strings.TrimSpace(rule.URL) == "" {
			continue
		}
		parsed, err := parseSecondaryURL(rule.URL)
		if err != nil {
			return err
		}
		compiled = append(compiled, compiledSecondaryRule{
			pattern: strings.TrimSpace(rule.Pattern),
			url:     parsed,
		})
	}
	s.mu.Lock()
	s.secondaryRules = compiled
	rt := s.roundTripper
	tr := s.transport
	s.mu.Unlock()
	closeSecondaryIdle(rt, tr)
	return nil
}

// SelectSecondaryProxy returns the upstream proxy URL for host, or nil for a direct connection.
func (s *Server) SelectSecondaryProxy(host string) *url.URL {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneProxyURL(s.pickSecondaryLocked(host))
}

func (s *Server) pickSecondaryLocked(host string) *url.URL {
	host = secondaryHost(host)
	for _, rule := range s.secondaryRules {
		if matchSecondaryHost(rule.pattern, host) {
			return rule.url
		}
	}
	return s.secondaryURL
}

func secondaryHost(host string) string {
	host = strings.TrimSpace(host)
	if host == "" {
		return ""
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return strings.ToLower(strings.Trim(host, "[]"))
}

func matchSecondaryHost(pattern, host string) bool {
	pattern = strings.ToLower(strings.TrimSpace(pattern))
	if pattern == "" || pattern == "*" {
		return true
	}
	if host == "" {
		return false
	}
	return rules.MatchURL(pattern, host, true)
}
