package proxy

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	utls "github.com/refraction-networking/utls"
	"golang.org/x/net/http2"
)

type preConnCtxKey struct{}

type preConnHolder struct {
	once sync.Once
	conn net.Conn
}

func (h *preConnHolder) take() net.Conn {
	var c net.Conn
	h.once.Do(func() {
		c = h.conn
		h.conn = nil
	})
	return c
}

type helloCtxKey struct{}

type mirrorSNICtxKey struct{}

func withMirrorSNI(ctx context.Context, sni string) context.Context {
	sni = strings.TrimSpace(sni)
	if sni == "" {
		return ctx
	}
	return context.WithValue(ctx, mirrorSNICtxKey{}, sni)
}

func mirrorSNIFromContext(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if v, ok := ctx.Value(mirrorSNICtxKey{}).(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

type tlsConnState struct {
	Version            uint16
	CipherSuite        uint16
	NegotiatedProtocol string
	ServerName         string
	PeerCertificates   []*x509.Certificate
}

func snapshotTLSState(conn net.Conn) tlsConnState {
	switch c := conn.(type) {
	case *utls.UConn:
		st := c.ConnectionState()
		return tlsConnState{
			Version:            st.Version,
			CipherSuite:        st.CipherSuite,
			NegotiatedProtocol: st.NegotiatedProtocol,
			ServerName:         st.ServerName,
			PeerCertificates:   st.PeerCertificates,
		}
	case *tls.Conn:
		st := c.ConnectionState()
		return tlsConnState{
			Version:            st.Version,
			CipherSuite:        st.CipherSuite,
			NegotiatedProtocol: st.NegotiatedProtocol,
			ServerName:         st.ServerName,
			PeerCertificates:   st.PeerCertificates,
		}
	default:
		return tlsConnState{}
	}
}

type h2ConnMeta struct {
	localAddr  string
	remoteAddr string
	tlsState   tlsConnState
}

// browserRoundTripper executes upstream HTTP/HTTPS requests using browser-compatible
// TLS ClientHello fingerprints (via uTLS) and HTTP/2 framing (via x/net/http2),
// preventing CDN/WAF 503/403 blocks caused by Go stdlib TLS/H2 fingerprints.
type browserRoundTripper struct {
	getConfig func(host string) (*url.URL, *tls.Config)

	plainTr *http.Transport
	h1Tr    *http.Transport
	h2Tr    *http2.Transport

	h2Mu                sync.Mutex
	h2Conns             map[string]*http2.ClientConn
	h2Meta              map[*http2.ClientConn]h2ConnMeta
	alpnCache           sync.Map // poolKey -> "h2" | "http/1.1"
	alpnCount           int64
	stdTLSFallbackCache sync.Map // poolKey -> time.Time
	fallbackCount       int64
	cacheMu             sync.Mutex
}

func newBrowserRoundTripper(getConfig func(host string) (*url.URL, *tls.Config)) *browserRoundTripper {
	rt := &browserRoundTripper{
		getConfig: getConfig,
		h2Conns:   make(map[string]*http2.ClientConn),
		h2Meta:    make(map[*http2.ClientConn]h2ConnMeta),
		h2Tr: &http2.Transport{
			DisableCompression:        true,
			MaxDecoderHeaderTableSize: 65536,
			MaxHeaderListSize:         262144,
			ReadIdleTimeout:           30 * time.Second,
			PingTimeout:               15 * time.Second,
		},
	}

	rt.plainTr = &http.Transport{
		DisableCompression:    true,
		MaxIdleConns:          256,
		IdleConnTimeout:       90 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
		Proxy: func(req *http.Request) (*url.URL, error) {
			host := ""
			if req != nil && req.URL != nil {
				host = req.URL.Hostname()
			}
			proxyURL, _ := rt.getConfig(host)
			if proxyURL != nil && strings.EqualFold(proxyURL.Scheme, "socks5h") {
				// DialContext handles socks5h remote DNS resolution directly.
				return nil, nil
			}
			return proxyURL, nil
		},
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, _, err := net.SplitHostPort(addr)
			if err != nil {
				host = addr
			}
			proxyURL, _ := rt.getConfig(host)
			if proxyURL != nil && strings.EqualFold(proxyURL.Scheme, "socks5h") {
				return dialTargetViaProxy(ctx, addr, proxyURL, false)
			}
			var d net.Dialer
			d.Timeout = 15 * time.Second
			d.KeepAlive = 30 * time.Second
			return d.DialContext(ctx, network, addr)
		},
	}

	rt.h1Tr = &http.Transport{
		DisableCompression:    true,
		MaxIdleConns:          256,
		IdleConnTimeout:       90 * time.Second,
		ExpectContinueTimeout: 2 * time.Second,
		// Non-nil empty TLSNextProto forces net/http.Transport to speak HTTP/1.1 over DialTLSContext.
		TLSNextProto: make(map[string]func(authority string, c *tls.Conn) http.RoundTripper),
		DialTLSContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if holder, ok := ctx.Value(preConnCtxKey{}).(*preConnHolder); ok && holder != nil {
				if c := holder.take(); c != nil {
					return c, nil
				}
			}
			helloID := utls.HelloChrome_Auto
			if id, ok := ctx.Value(helloCtxKey{}).(utls.ClientHelloID); ok && id.IsSet() {
				helloID = id
			}
			host, _, err := net.SplitHostPort(addr)
			if err != nil {
				host = addr
			}
			if override := mirrorSNIFromContext(ctx); override != "" {
				host = override
			}
			proxyURL, stdTLS := rt.getConfig(host)
			fallbackKey := fmt.Sprintf("%s|%s|%s|%t", strings.ToLower(addr), helloID.Str(), proxyKeyStr(proxyURL), stdTLS != nil && stdTLS.InsecureSkipVerify)
			conn, _, err := rt.dialTLSWithFallback(ctx, addr, host, proxyURL, stdTLS, helloID, true, fallbackKey)
			if err != nil {
				return nil, err
			}
			return conn, nil
		},
	}

	return rt
}

func (rt *browserRoundTripper) CloseIdleConnections() {
	rt.plainTr.CloseIdleConnections()
	rt.h1Tr.CloseIdleConnections()
	rt.h2Mu.Lock()
	for k, cc := range rt.h2Conns {
		_ = cc.Close()
		delete(rt.h2Conns, k)
	}
	clear(rt.h2Meta)
	rt.h2Mu.Unlock()
}

func (rt *browserRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	if req == nil || req.URL == nil {
		return nil, errors.New("nil request or URL")
	}
	if !strings.EqualFold(req.URL.Scheme, "https") {
		return rt.plainTr.RoundTrip(req)
	}

	addr := req.URL.Host
	if _, _, err := net.SplitHostPort(addr); err != nil {
		addr = net.JoinHostPort(addr, "443")
	}
	sniHost, _, err := net.SplitHostPort(addr)
	if err != nil {
		sniHost = addr
	}
	if override := mirrorSNIFromContext(req.Context()); override != "" {
		sniHost = override
	}

	helloID := selectClientHelloID(req.Header.Get("User-Agent"))
	proxyURL, stdTLS := rt.getConfig(sniHost)
	proxyKey := ""
	if proxyURL != nil {
		proxyKey = proxyURL.String()
	}
	insecure := stdTLS != nil && stdTLS.InsecureSkipVerify
	poolKey := fmt.Sprintf("%s|%s|%s|%t", strings.ToLower(addr), helloID.Str(), proxyKey, insecure)

	// 1. Reuse an existing pooled HTTP/2 connection if available.
	if cc := rt.getPooledH2(poolKey); cc != nil {
		if upTrace := upstreamTraceFromContext(req.Context()); upTrace != nil {
			if meta, ok := rt.getH2Meta(cc); ok {
				upTrace.setAddrs(meta.localAddr, meta.remoteAddr)
				upTrace.setTLSState(meta.tlsState.Version, meta.tlsState.CipherSuite, meta.tlsState.NegotiatedProtocol, meta.tlsState.ServerName, meta.tlsState.PeerCertificates)
			}
		}
		resp, err := cc.RoundTrip(req)
		if err == nil {
			return resp, nil
		}
		if isRetryableH2Error(req, err) {
			rt.dropPooledH2(poolKey, cc)
			rt.storeALPN(poolKey, "http/1.1")
			if refreshed, ok := refreshRequestBody(req); ok {
				return rt.retryIdempotentWithHTTP1(refreshed, addr, sniHost, proxyURL, stdTLS, helloID, poolKey)
			}
			return resp, err
		}
		if cc.CanTakeNewRequest() {
			return resp, err
		}
		rt.dropPooledH2(poolKey, cc)
		refreshed, ok := refreshRequestBody(req)
		if !ok {
			return resp, err
		}
		req = refreshed
	}

	// 2. If server previously negotiated HTTP/1.1, go straight to pooled h1Tr.
	if v, ok := rt.alpnCache.Load(poolKey); ok && v == "http/1.1" {
		h1Req := req.WithContext(context.WithValue(req.Context(), helloCtxKey{}, helloID))
		resp, err := rt.h1Tr.RoundTrip(h1Req)
		if err != nil && isRetryableEOF(req, err) {
			rt.alpnCache.Delete(poolKey)
			globalDNSCache.evict(sniHost)
			return rt.retryIdempotentWithStdTLS(req, addr, sniHost, proxyURL, stdTLS, helloID, poolKey)
		}
		return resp, err
	}

	// 3. Dial fresh TLS connection with fallback to Go stdlib TLS when uTLS fails with EOF/middlebox reset.
	ctx := req.Context()
	tconn, st, err := rt.dialTLSWithFallback(ctx, addr, sniHost, proxyURL, stdTLS, helloID, false, poolKey)
	if err != nil {
		return nil, err
	}
	resp, err := rt.executeOnTLSConn(req, poolKey, helloID, tconn, st)
	if err != nil {
		if isRetryableH2Error(req, err) {
			rt.storeALPN(poolKey, "http/1.1")
			if refreshed, ok := refreshRequestBody(req); ok {
				return rt.retryIdempotentWithHTTP1(refreshed, addr, sniHost, proxyURL, stdTLS, helloID, poolKey)
			}
		}
		if isRetryableEOF(req, err) {
			rt.alpnCache.Delete(poolKey)
			globalDNSCache.evict(sniHost)
			return rt.retryIdempotentWithStdTLS(req, addr, sniHost, proxyURL, stdTLS, helloID, poolKey)
		}
	}
	return resp, err
}

func (rt *browserRoundTripper) storeALPN(key, val string) {
	if _, exists := rt.alpnCache.Load(key); exists {
		rt.alpnCache.Store(key, val)
		return
	}
	rt.cacheMu.Lock()
	if rt.alpnCount >= 4096 {
		rt.alpnCache.Range(func(k, _ any) bool {
			rt.alpnCache.Delete(k)
			return true
		})
		rt.alpnCount = 0
	}
	rt.alpnCount++
	rt.cacheMu.Unlock()
	rt.alpnCache.Store(key, val)
}

func (rt *browserRoundTripper) storeStdTLSFallback(key string, exp time.Time) {
	if _, exists := rt.stdTLSFallbackCache.Load(key); exists {
		rt.stdTLSFallbackCache.Store(key, exp)
		return
	}
	rt.cacheMu.Lock()
	if rt.fallbackCount >= 4096 {
		now := time.Now()
		var remaining int64
		rt.stdTLSFallbackCache.Range(func(k, v any) bool {
			if t, ok := v.(time.Time); !ok || now.After(t) {
				rt.stdTLSFallbackCache.Delete(k)
			} else {
				remaining++
			}
			return true
		})
		if remaining >= 4096 {
			rt.stdTLSFallbackCache.Range(func(k, _ any) bool {
				rt.stdTLSFallbackCache.Delete(k)
				return true
			})
			remaining = 0
		}
		rt.fallbackCount = remaining
	}
	rt.fallbackCount++
	rt.cacheMu.Unlock()
	rt.stdTLSFallbackCache.Store(key, exp)
}

func (rt *browserRoundTripper) executeOnTLSConn(
	req *http.Request,
	poolKey string,
	helloID utls.ClientHelloID,
	tconn net.Conn,
	st tlsConnState,
) (*http.Response, error) {
	ctx := req.Context()
	if st.NegotiatedProtocol == "h2" {
		rt.storeALPN(poolKey, "h2")
		cc, err := rt.h2Tr.NewClientConn(tconn)
		if err != nil {
			_ = tconn.Close()
			return nil, err
		}
		var laddr, raddr string
		if tconn.LocalAddr() != nil {
			laddr = tconn.LocalAddr().String()
		}
		if tconn.RemoteAddr() != nil {
			raddr = tconn.RemoteAddr().String()
		}
		rt.setPooledH2(poolKey, cc, h2ConnMeta{localAddr: laddr, remoteAddr: raddr, tlsState: st})
		if upTrace := upstreamTraceFromContext(ctx); upTrace != nil {
			upTrace.setAddrs(laddr, raddr)
			upTrace.setTLSState(st.Version, st.CipherSuite, st.NegotiatedProtocol, st.ServerName, st.PeerCertificates)
		}
		resp, err := cc.RoundTrip(req)
		if err != nil && !cc.CanTakeNewRequest() {
			rt.dropPooledH2(poolKey, cc)
		}
		return resp, err
	}

	rt.storeALPN(poolKey, "http/1.1")
	holder := &preConnHolder{conn: tconn}
	h1Ctx := context.WithValue(ctx, preConnCtxKey{}, holder)
	h1Ctx = context.WithValue(h1Ctx, helloCtxKey{}, helloID)
	resp, err := rt.h1Tr.RoundTrip(req.WithContext(h1Ctx))
	if leftover := holder.take(); leftover != nil {
		_ = leftover.Close()
	}
	return resp, err
}

func proxyKeyStr(u *url.URL) string {
	if u == nil {
		return ""
	}
	return u.String()
}

func isIdempotentReplayable(req *http.Request) bool {
	if req == nil || req.Context().Err() != nil {
		return false
	}
	if req.Method != http.MethodGet && req.Method != http.MethodHead && req.Method != http.MethodOptions {
		return false
	}
	if req.Body != nil && req.Body != http.NoBody && req.GetBody == nil {
		return false
	}
	return true
}

func refreshRequestBody(req *http.Request) (*http.Request, bool) {
	if req == nil {
		return nil, false
	}
	if req.Body == nil || req.Body == http.NoBody {
		return req, true
	}
	if req.GetBody == nil {
		return nil, false
	}
	newBody, err := req.GetBody()
	if err != nil {
		return nil, false
	}
	cloned := req.Clone(req.Context())
	cloned.Body = newBody
	return cloned, true
}

func isRetryableH2Error(req *http.Request, err error) bool {
	if !isIdempotentReplayable(req) || err == nil {
		return false
	}
	var streamErr http2.StreamError
	if errors.As(err, &streamErr) {
		return true
	}
	var goAwayErr http2.GoAwayError
	return errors.As(err, &goAwayErr)
}

func isRetryableEOF(req *http.Request, err error) bool {
	if !isIdempotentReplayable(req) || err == nil {
		return false
	}
	return errors.Is(err, io.EOF) ||
		errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, net.ErrClosed) ||
		errors.Is(err, syscall.ECONNRESET) ||
		errors.Is(err, syscall.ECONNABORTED) ||
		errors.Is(err, syscall.EPIPE)
}

func shouldFallbackToStdTLS(ctx context.Context, err error) bool {
	if err == nil || (ctx != nil && ctx.Err() != nil) {
		return false
	}
	var ua x509.UnknownAuthorityError
	var ci x509.CertificateInvalidError
	var hn x509.HostnameError
	if errors.As(err, &ua) || errors.As(err, &ci) || errors.As(err, &hn) {
		return false
	}
	return true
}

func (rt *browserRoundTripper) useStdTLSFallback(key string) bool {
	if key == "" {
		return false
	}
	v, ok := rt.stdTLSFallbackCache.Load(key)
	if !ok {
		return false
	}
	exp, ok := v.(time.Time)
	if !ok || time.Now().After(exp) {
		rt.stdTLSFallbackCache.Delete(key)
		return false
	}
	return true
}

func (rt *browserRoundTripper) dialTLSWithFallback(
	ctx context.Context,
	addr string,
	sniHost string,
	proxyURL *url.URL,
	stdTLS *tls.Config,
	helloID utls.ClientHelloID,
	forceHTTP1 bool,
	fallbackKey string,
) (net.Conn, tlsConnState, error) {
	if rt.useStdTLSFallback(fallbackKey) {
		conn, err := rt.dialStdTLS(ctx, addr, sniHost, proxyURL, stdTLS, forceHTTP1)
		if err != nil {
			return nil, tlsConnState{}, err
		}
		return conn, snapshotTLSState(conn), nil
	}

	uconn, err := rt.dialUTLS(ctx, addr, sniHost, proxyURL, stdTLS, helloID, forceHTTP1)
	if err == nil {
		return uconn, snapshotTLSState(uconn), nil
	}
	if !shouldFallbackToStdTLS(ctx, err) {
		return nil, tlsConnState{}, err
	}

	globalDNSCache.evict(sniHost)
	globalDNSCache.evict(addr)
	stdConn, stdErr := rt.dialStdTLS(ctx, addr, sniHost, proxyURL, stdTLS, forceHTTP1)
	if stdErr != nil {
		return nil, tlsConnState{}, err
	}
	if fallbackKey != "" {
		rt.storeStdTLSFallback(fallbackKey, time.Now().Add(10*time.Minute))
	}
	return stdConn, snapshotTLSState(stdConn), nil
}

func (rt *browserRoundTripper) retryIdempotentWithHTTP1(
	req *http.Request,
	addr string,
	sniHost string,
	proxyURL *url.URL,
	stdTLS *tls.Config,
	helloID utls.ClientHelloID,
	poolKey string,
) (*http.Response, error) {
	tconn, st, err := rt.dialTLSWithFallback(req.Context(), addr, sniHost, proxyURL, stdTLS, helloID, true, poolKey)
	if err != nil {
		return nil, err
	}
	return rt.executeOnTLSConn(req, poolKey, helloID, tconn, st)
}

func (rt *browserRoundTripper) retryIdempotentWithStdTLS(
	req *http.Request,
	addr string,
	sniHost string,
	proxyURL *url.URL,
	stdTLS *tls.Config,
	helloID utls.ClientHelloID,
	poolKey string,
) (*http.Response, error) {
	stdConn, err := rt.dialStdTLS(req.Context(), addr, sniHost, proxyURL, stdTLS, false)
	if err != nil {
		return nil, err
	}
	if poolKey != "" {
		rt.storeStdTLSFallback(poolKey, time.Now().Add(10*time.Minute))
	}
	return rt.executeOnTLSConn(req, poolKey, helloID, stdConn, snapshotTLSState(stdConn))
}

func (rt *browserRoundTripper) dialStdTLS(
	ctx context.Context,
	addr string,
	sniHost string,
	proxyURL *url.URL,
	stdTLS *tls.Config,
	forceHTTP1 bool,
) (*tls.Conn, error) {
	trace := httptrace.ContextClientTrace(ctx)
	if trace != nil && trace.ConnectStart != nil {
		trace.ConnectStart("tcp", addr)
	}
	rawConn, err := dialTargetViaProxy(ctx, addr, proxyURL, stdTLS != nil && stdTLS.InsecureSkipVerify)
	if trace != nil && trace.ConnectDone != nil {
		remote := addr
		if err == nil && rawConn != nil && rawConn.RemoteAddr() != nil {
			remote = rawConn.RemoteAddr().String()
		}
		trace.ConnectDone("tcp", remote, err)
	}
	if err != nil {
		return nil, err
	}

	var rootCAs *x509.CertPool
	var insecure bool
	if stdTLS != nil {
		rootCAs = stdTLS.RootCAs
		insecure = stdTLS.InsecureSkipVerify
	}
	nextProtos := []string{"h2", "http/1.1"}
	if forceHTTP1 {
		nextProtos = []string{"http/1.1"}
	}
	tconn := tls.Client(rawConn, &tls.Config{
		ServerName:         strings.TrimSuffix(strings.TrimPrefix(sniHost, "["), "]"),
		RootCAs:            rootCAs,
		InsecureSkipVerify: insecure,
		NextProtos:         nextProtos,
		// Omit post-quantum X25519MLKEM768 on fallback so ClientHello stays compact (<1 TCP MSS).
		CurvePreferences: []tls.CurveID{tls.X25519, tls.CurveP256, tls.CurveP384},
	})
	if trace != nil && trace.TLSHandshakeStart != nil {
		trace.TLSHandshakeStart()
	}
	hsCtx, hsCancel := context.WithTimeout(ctx, 15*time.Second)
	err = tconn.HandshakeContext(hsCtx)
	hsCancel()
	if trace != nil && trace.TLSHandshakeDone != nil {
		trace.TLSHandshakeDone(tconn.ConnectionState(), err)
	}
	if err != nil {
		if shouldFallbackToStdTLS(ctx, err) {
			globalDNSCache.markBadRemote(rawConn.RemoteAddr())
		}
		_ = rawConn.Close()
		return nil, err
	}
	if upTrace := upstreamTraceFromContext(ctx); upTrace != nil {
		var laddr, raddr string
		if rawConn.LocalAddr() != nil {
			laddr = rawConn.LocalAddr().String()
		}
		if rawConn.RemoteAddr() != nil {
			raddr = rawConn.RemoteAddr().String()
		}
		st := tconn.ConnectionState()
		upTrace.setAddrs(laddr, raddr)
		upTrace.setTLSState(st.Version, st.CipherSuite, st.NegotiatedProtocol, st.ServerName, st.PeerCertificates)
	}
	return tconn, nil
}

func (rt *browserRoundTripper) getPooledH2(key string) *http2.ClientConn {
	rt.h2Mu.Lock()
	defer rt.h2Mu.Unlock()
	cc := rt.h2Conns[key]
	if cc == nil {
		return nil
	}
	if !cc.CanTakeNewRequest() {
		delete(rt.h2Conns, key)
		return nil
	}
	return cc
}

func (rt *browserRoundTripper) getH2Meta(cc *http2.ClientConn) (h2ConnMeta, bool) {
	rt.h2Mu.Lock()
	defer rt.h2Mu.Unlock()
	m, ok := rt.h2Meta[cc]
	return m, ok
}

func (rt *browserRoundTripper) setPooledH2(key string, cc *http2.ClientConn, meta h2ConnMeta) {
	rt.h2Mu.Lock()
	if old := rt.h2Conns[key]; old != nil && old != cc {
		delete(rt.h2Meta, old)
		go func(c *http2.ClientConn) { _ = c.Shutdown(context.Background()) }(old)
	}
	rt.h2Conns[key] = cc
	rt.h2Meta[cc] = meta
	rt.h2Mu.Unlock()
}

func (rt *browserRoundTripper) dropPooledH2(key string, cc *http2.ClientConn) {
	rt.h2Mu.Lock()
	if rt.h2Conns[key] == cc {
		delete(rt.h2Conns, key)
	}
	delete(rt.h2Meta, cc)
	rt.h2Mu.Unlock()
	go func(c *http2.ClientConn) { _ = c.Shutdown(context.Background()) }(cc)
}

func (rt *browserRoundTripper) dialUTLS(
	ctx context.Context,
	addr string,
	sniHost string,
	proxyURL *url.URL,
	stdTLS *tls.Config,
	helloID utls.ClientHelloID,
	forceHTTP1 bool,
) (*utls.UConn, error) {
	trace := httptrace.ContextClientTrace(ctx)

	if trace != nil && trace.ConnectStart != nil {
		trace.ConnectStart("tcp", addr)
	}
	rawConn, err := dialTargetViaProxy(ctx, addr, proxyURL, stdTLS != nil && stdTLS.InsecureSkipVerify)
	if trace != nil && trace.ConnectDone != nil {
		remote := addr
		if err == nil && rawConn != nil && rawConn.RemoteAddr() != nil {
			remote = rawConn.RemoteAddr().String()
		}
		trace.ConnectDone("tcp", remote, err)
	}
	if err != nil {
		return nil, err
	}

	var rootCAs *x509.CertPool
	var insecure bool
	if stdTLS != nil {
		rootCAs = stdTLS.RootCAs
		insecure = stdTLS.InsecureSkipVerify
	}
	utlsCfg := &utls.Config{
		ServerName:         strings.TrimSuffix(strings.TrimPrefix(sniHost, "["), "]"),
		RootCAs:            rootCAs,
		InsecureSkipVerify: insecure,
	}

	var uconn *utls.UConn
	if forceHTTP1 {
		if spec, specErr := buildHTTP1ClientHelloSpec(helloID); specErr == nil {
			uconn = utls.UClient(rawConn, utlsCfg, utls.HelloCustom)
			if applyErr := uconn.ApplyPreset(&spec); applyErr != nil {
				uconn = utls.UClient(rawConn, utlsCfg, helloID)
			}
		} else {
			uconn = utls.UClient(rawConn, utlsCfg, helloID)
		}
	} else {
		uconn = utls.UClient(rawConn, utlsCfg, helloID)
	}

	if trace != nil && trace.TLSHandshakeStart != nil {
		trace.TLSHandshakeStart()
	}
	hsCtx, hsCancel := context.WithTimeout(ctx, 15*time.Second)
	err = uconn.HandshakeContext(hsCtx)
	hsCancel()
	if trace != nil && trace.TLSHandshakeDone != nil {
		st := uconn.ConnectionState()
		trace.TLSHandshakeDone(tls.ConnectionState{
			Version:            st.Version,
			HandshakeComplete:  st.HandshakeComplete,
			CipherSuite:        st.CipherSuite,
			NegotiatedProtocol: st.NegotiatedProtocol,
			ServerName:         st.ServerName,
			PeerCertificates:   st.PeerCertificates,
		}, err)
	}
	if err != nil {
		if shouldFallbackToStdTLS(ctx, err) {
			globalDNSCache.markBadRemote(rawConn.RemoteAddr())
		}
		_ = rawConn.Close()
		return nil, err
	}
	if upTrace := upstreamTraceFromContext(ctx); upTrace != nil {
		var laddr, raddr string
		if rawConn.LocalAddr() != nil {
			laddr = rawConn.LocalAddr().String()
		}
		if rawConn.RemoteAddr() != nil {
			raddr = rawConn.RemoteAddr().String()
		}
		st := uconn.ConnectionState()
		upTrace.setAddrs(laddr, raddr)
		upTrace.setTLSState(st.Version, st.CipherSuite, st.NegotiatedProtocol, st.ServerName, st.PeerCertificates)
	}
	return uconn, nil
}

func buildHTTP1ClientHelloSpec(id utls.ClientHelloID) (utls.ClientHelloSpec, error) {
	spec, err := utls.UTLSIdToSpec(id)
	if err != nil {
		return spec, err
	}
	filtered := make([]utls.TLSExtension, 0, len(spec.Extensions))
	for _, ext := range spec.Extensions {
		switch ext.(type) {
		case *utls.ALPNExtension:
			filtered = append(filtered, &utls.ALPNExtension{AlpnProtocols: []string{"http/1.1"}})
		case *utls.ApplicationSettingsExtension, *utls.ApplicationSettingsExtensionNew:
			// Omit ALPS h2 negotiation when forcing HTTP/1.1.
			continue
		default:
			filtered = append(filtered, ext)
		}
	}
	spec.Extensions = filtered
	return spec, nil
}

func selectClientHelloID(userAgent string) utls.ClientHelloID {
	ua := strings.ToLower(userAgent)
	switch {
	case strings.Contains(ua, "iphone") || strings.Contains(ua, "ipad") || strings.Contains(ua, "cfnetwork") || strings.Contains(ua, "darwin"):
		return utls.HelloIOS_Auto
	case strings.Contains(ua, "firefox"):
		return utls.HelloFirefox_Auto
	case strings.Contains(ua, "safari") && !strings.Contains(ua, "chrome") && !strings.Contains(ua, "crios") && !strings.Contains(ua, "android"):
		return utls.HelloSafari_Auto
	default:
		// Modern Android Conscrypt/WebView/OkHttp and Chrome all use BoringSSL TLS 1.3 + ALPN ["h2", "http/1.1"].
		return utls.HelloChrome_Auto
	}
}

// DialThroughProxy connects to targetAddr directly, or via proxyURL when it is set.
// proxyURL may be http, https, socks5, or socks5h.
func DialThroughProxy(ctx context.Context, targetAddr string, proxyURL *url.URL) (net.Conn, error) {
	return dialTargetViaProxy(ctx, targetAddr, proxyURL, false)
}

// dialTargetViaProxy connects to targetAddr directly or through an optional HTTP/HTTPS/SOCKS5 secondary proxy.
func dialTargetViaProxy(ctx context.Context, targetAddr string, proxyURL *url.URL, tlsInsecure bool) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	if proxyURL == nil {
		return dialWithDNSCache(ctx, dialer, targetAddr)
	}

	scheme := strings.ToLower(strings.TrimSpace(proxyURL.Scheme))
	proxyHost := proxyURL.Host
	if proxyHost == "" {
		return dialWithDNSCache(ctx, dialer, targetAddr)
	}
	if _, _, err := net.SplitHostPort(proxyHost); err != nil {
		switch scheme {
		case "https":
			proxyHost = net.JoinHostPort(proxyHost, "443")
		case "socks5", "socks5h":
			proxyHost = net.JoinHostPort(proxyHost, "1080")
		default:
			proxyHost = net.JoinHostPort(proxyHost, "80")
		}
	}

	conn, err := dialer.DialContext(ctx, "tcp", proxyHost)
	if err != nil {
		return nil, err
	}

	if scheme == "https" {
		sni := proxyURL.Hostname()
		tconn := tls.Client(conn, &tls.Config{
			ServerName:         sni,
			InsecureSkipVerify: tlsInsecure,
		})
		if hsErr := tconn.HandshakeContext(ctx); hsErr != nil {
			_ = conn.Close()
			return nil, hsErr
		}
		conn = tconn
	}

	switch scheme {
	case "http", "https":
		tunConn, tErr := tunnelHTTPConnect(ctx, conn, targetAddr, proxyURL.User)
		if tErr != nil {
			_ = conn.Close()
			return nil, tErr
		}
		return tunConn, nil
	case "socks5", "socks5h":
		if err := tunnelSOCKS5Connect(ctx, conn, targetAddr, proxyURL.User); err != nil {
			_ = conn.Close()
			return nil, err
		}
		return conn, nil
	default:
		_ = conn.Close()
		return nil, fmt.Errorf("unsupported secondary proxy scheme: %s", proxyURL.Scheme)
	}
}

func tunnelHTTPConnect(ctx context.Context, conn net.Conn, targetAddr string, user *url.Userinfo) (net.Conn, error) {
	if strings.ContainsAny(targetAddr, "\r\n \t") {
		return nil, fmt.Errorf("invalid CONNECT target %q", targetAddr)
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
		defer func() { _ = conn.SetDeadline(time.Time{}) }()
	}
	var req strings.Builder
	req.WriteString("CONNECT ")
	req.WriteString(targetAddr)
	req.WriteString(" HTTP/1.1\r\nHost: ")
	req.WriteString(targetAddr)
	req.WriteString("\r\n")
	if user != nil {
		pw, _ := user.Password()
		cred := base64.StdEncoding.EncodeToString([]byte(user.Username() + ":" + pw))
		req.WriteString("Proxy-Authorization: Basic ")
		req.WriteString(cred)
		req.WriteString("\r\n")
	}
	req.WriteString("\r\n")
	if _, err := io.WriteString(conn, req.String()); err != nil {
		return nil, err
	}
	br := bufio.NewReader(conn)
	resp, err := http.ReadResponse(br, &http.Request{Method: http.MethodConnect})
	if err != nil {
		return nil, err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("secondary proxy CONNECT %s failed: %s", targetAddr, resp.Status)
	}
	if br.Buffered() > 0 {
		return &peekConn{Conn: conn, r: br}, nil
	}
	return conn, nil
}

func tunnelSOCKS5Connect(ctx context.Context, conn net.Conn, targetAddr string, user *url.Userinfo) error {
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
		defer func() { _ = conn.SetDeadline(time.Time{}) }()
	}
	host, portStr, err := net.SplitHostPort(targetAddr)
	if err != nil {
		return err
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port < 1 || port > 65535 {
		return fmt.Errorf("invalid target port in %s", targetAddr)
	}

	var methods []byte
	if user != nil {
		methods = []byte{0x05, 0x02, 0x00, 0x02}
	} else {
		methods = []byte{0x05, 0x01, 0x00}
	}
	if _, err := conn.Write(methods); err != nil {
		return err
	}
	var sel [2]byte
	if _, err := io.ReadFull(conn, sel[:]); err != nil {
		return err
	}
	if sel[0] != 0x05 || sel[1] == 0xFF {
		return errors.New("secondary socks5 auth rejected")
	}
	if sel[1] == 0x02 {
		if user == nil {
			return errors.New("secondary socks5 requires credentials")
		}
		u := user.Username()
		p, _ := user.Password()
		if len(u) > 255 || len(p) > 255 {
			return errors.New("secondary socks5 credentials too long")
		}
		authReq := make([]byte, 0, 3+len(u)+len(p))
		authReq = append(authReq, 0x01, byte(len(u)))
		authReq = append(authReq, u...)
		authReq = append(authReq, byte(len(p)))
		authReq = append(authReq, p...)
		if _, err := conn.Write(authReq); err != nil {
			return err
		}
		var authAck [2]byte
		if _, err := io.ReadFull(conn, authAck[:]); err != nil {
			return err
		}
		if authAck[1] != 0x00 {
			return errors.New("secondary socks5 username/password rejected")
		}
	}

	req := make([]byte, 0, 7+len(host))
	req = append(req, 0x05, 0x01, 0x00)
	if ip := net.ParseIP(host); ip != nil {
		if ip4 := ip.To4(); ip4 != nil {
			req = append(req, 0x01)
			req = append(req, ip4...)
		} else {
			req = append(req, 0x04)
			req = append(req, ip.To16()...)
		}
	} else {
		if len(host) > 255 {
			return errors.New("socks5 domain too long")
		}
		req = append(req, 0x03, byte(len(host)))
		req = append(req, host...)
	}
	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(port))
	req = append(req, p[:]...)
	if _, err := conn.Write(req); err != nil {
		return err
	}

	var hdr [4]byte
	if _, err := io.ReadFull(conn, hdr[:]); err != nil {
		return err
	}
	if hdr[1] != 0x00 {
		return fmt.Errorf("secondary socks5 CONNECT failed with code 0x%02x", hdr[1])
	}
	switch hdr[3] {
	case 0x01:
		var discard [6]byte
		_, err = io.ReadFull(conn, discard[:])
	case 0x03:
		var l [1]byte
		if _, err = io.ReadFull(conn, l[:]); err == nil {
			discard := make([]byte, int(l[0])+2)
			_, err = io.ReadFull(conn, discard)
		}
	case 0x04:
		var discard [18]byte
		_, err = io.ReadFull(conn, discard[:])
	default:
		return fmt.Errorf("unexpected socks5 reply atyp 0x%02x", hdr[3])
	}
	return err
}
