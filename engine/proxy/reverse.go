package proxy

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
)

type reverseRuntime struct {
	rule   model.ReverseProxyRule
	ln     net.Listener
	server *http.Server
}

// ReverseProxyStatus describes one reverse-proxy listener.
type ReverseProxyStatus struct {
	ID         string `json:"id"`
	ListenAddr string `json:"listenAddr"`
	Running    bool   `json:"running"`
	Error      string `json:"error,omitempty"`
}

// ApplyReverseProxies starts enabled reverse-proxy listeners and stops the rest.
// bindHost is typically 127.0.0.1 or 0.0.0.0.
func (s *Server) ApplyReverseProxies(enabled bool, bindHost string, rules []model.ReverseProxyRule) []ReverseProxyStatus {
	if strings.TrimSpace(bindHost) == "" {
		bindHost = "127.0.0.1"
	}
	want := map[string]model.ReverseProxyRule{}
	if enabled {
		for _, rule := range rules {
			if !rule.Enabled || rule.ListenPort <= 0 || strings.TrimSpace(rule.TargetURL) == "" {
				continue
			}
			want[rule.ID] = rule
		}
	}

	s.reverseMu.Lock()
	defer s.reverseMu.Unlock()
	if s.reverseListeners == nil {
		s.reverseListeners = map[string]*reverseRuntime{}
	}
	for id, rt := range s.reverseListeners {
		rule, ok := want[id]
		if !ok || !sameReverseRule(rt.rule, rule) || listenerHost(rt.ln) != bindHost {
			rt.close()
			delete(s.reverseListeners, id)
		}
	}

	out := make([]ReverseProxyStatus, 0, len(rules))
	for _, rule := range rules {
		st := ReverseProxyStatus{ID: rule.ID}
		if !enabled || !rule.Enabled {
			out = append(out, st)
			continue
		}
		if rt, ok := s.reverseListeners[rule.ID]; ok {
			st.Running = true
			st.ListenAddr = rt.ln.Addr().String()
			out = append(out, st)
			continue
		}
		rt, err := s.startReverseListener(bindHost, rule)
		if err != nil {
			st.Error = err.Error()
			out = append(out, st)
			continue
		}
		s.reverseListeners[rule.ID] = rt
		st.Running = true
		st.ListenAddr = rt.ln.Addr().String()
		out = append(out, st)
	}
	return out
}

// ReverseProxyStatuses returns the live reverse-proxy listeners.
func (s *Server) ReverseProxyStatuses() []ReverseProxyStatus {
	s.reverseMu.Lock()
	defer s.reverseMu.Unlock()
	out := make([]ReverseProxyStatus, 0, len(s.reverseListeners))
	for id, rt := range s.reverseListeners {
		out = append(out, ReverseProxyStatus{
			ID:         id,
			ListenAddr: rt.ln.Addr().String(),
			Running:    true,
		})
	}
	return out
}

func (s *Server) stopReverseListeners() {
	s.reverseMu.Lock()
	defer s.reverseMu.Unlock()
	for id, rt := range s.reverseListeners {
		rt.close()
		delete(s.reverseListeners, id)
	}
}

// StopReverseProxies closes every reverse-proxy listener.
func (s *Server) StopReverseProxies() {
	s.stopReverseListeners()
}

func (s *Server) startReverseListener(bindHost string, rule model.ReverseProxyRule) (*reverseRuntime, error) {
	target, err := url.Parse(strings.TrimSpace(rule.TargetURL))
	if err != nil {
		return nil, err
	}
	if (target.Scheme != "http" && target.Scheme != "https") || target.Host == "" {
		return nil, errors.New("反向代理目标必须是 http 或 https 地址")
	}
	addr := net.JoinHostPort(bindHost, fmt.Sprintf("%d", rule.ListenPort))
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	if rule.TLS {
		if s.certMgr == nil {
			_ = ln.Close()
			return nil, errors.New("CA manager unavailable")
		}
		targetHost := target.Hostname()
		ln = tls.NewListener(ln, &tls.Config{
			GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
				name := strings.TrimSpace(hello.ServerName)
				if name == "" {
					name = targetHost
				}
				return s.certMgr.GetCertificateForHost(name)
			},
			MinVersion: tls.VersionTLS12,
		})
	}
	ruleCopy := rule
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.serveReverse(ruleCopy, target, w, r)
	})
	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 30 * time.Second,
	}
	rt := &reverseRuntime{rule: rule, ln: ln, server: srv}
	go func() {
		_ = srv.Serve(ln)
	}()
	return rt, nil
}

func (s *Server) serveReverse(rule model.ReverseProxyRule, target *url.URL, w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		http.Error(w, "反向代理端口不接受 CONNECT", http.StatusBadRequest)
		return
	}
	rewritten := r.Clone(r.Context())
	u := &url.URL{}
	if r.URL != nil {
		*u = *r.URL
	}
	u.Scheme = target.Scheme
	u.Host = target.Host
	u.Path = joinReversePath(target.Path, r.URL.Path)
	u.RawPath = ""
	if r.URL != nil {
		u.RawQuery = r.URL.RawQuery
	}
	rewritten.URL = u
	rewritten.Host = target.Host
	rewritten.RequestURI = ""
	rewritten.Header = r.Header.Clone()
	rewritten.Header.Del("Proxy-Connection")
	scheme := target.Scheme
	if scheme == "" {
		scheme = "http"
	}
	s.handleRequest(w, rewritten, scheme)
	_ = rule
}

func joinReversePath(base, reqPath string) string {
	base = strings.TrimSuffix(base, "/")
	if reqPath == "" {
		reqPath = "/"
	}
	if !strings.HasPrefix(reqPath, "/") {
		reqPath = "/" + reqPath
	}
	if base == "" {
		return reqPath
	}
	if reqPath == "/" {
		return base + "/"
	}
	return base + reqPath
}

func sameReverseRule(a, b model.ReverseProxyRule) bool {
	return a.ListenPort == b.ListenPort && a.TargetURL == b.TargetURL && a.TLS == b.TLS && a.Enabled == b.Enabled
}

func listenerHost(ln net.Listener) string {
	if ln == nil {
		return ""
	}
	host, _, err := net.SplitHostPort(ln.Addr().String())
	if err != nil {
		return ""
	}
	return host
}

func (rt *reverseRuntime) close() {
	if rt == nil {
		return
	}
	if rt.server != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = rt.server.Shutdown(ctx)
		cancel()
	}
	if rt.ln != nil {
		_ = rt.ln.Close()
	}
}
