package proxy

import (
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"golang.org/x/net/http2"
)

func TestIsSyntheticOrTunnelIPStr(t *testing.T) {
	tests := []struct {
		ip   string
		want bool
	}{
		{ip: "198.18.0.241", want: true},
		{ip: "198.19.255.1", want: true},
		{ip: "2001:2::b1", want: true},
		{ip: "fc00::1", want: true},
		{ip: "fd12:3456::1", want: true},
		{ip: "127.0.0.1", want: true},
		{ip: "::1", want: true},
		{ip: "142.250.190.78", want: false},
		{ip: "2606:4700::1", want: false},
		{ip: "not-an-ip", want: false},
	}
	for _, tc := range tests {
		if got := isSyntheticOrTunnelIPStr(tc.ip); got != tc.want {
			t.Fatalf("isSyntheticOrTunnelIPStr(%q) = %v, want %v", tc.ip, got, tc.want)
		}
	}
}

func TestOrderDialAddrsPrefersIPv4OverSyntheticIPv6(t *testing.T) {
	gotFake := orderDialAddrs([]string{"2001:2::b1", "198.18.0.241"})
	if len(gotFake) != 2 || gotFake[0] != "198.18.0.241" || gotFake[1] != "2001:2::b1" {
		t.Fatalf("orderDialAddrs fake dual-stack = %v, want [198.18.0.241 2001:2::b1]", gotFake)
	}
	gotULA := orderDialAddrs([]string{"fd00::10", "198.18.0.43"})
	if len(gotULA) != 2 || gotULA[0] != "198.18.0.43" || gotULA[1] != "fd00::10" {
		t.Fatalf("orderDialAddrs ULA dual-stack = %v, want [198.18.0.43 fd00::10]", gotULA)
	}
	gotPublic := orderDialAddrs([]string{"2606:4700::1", "104.16.1.1"})
	if len(gotPublic) != 2 || gotPublic[0] != "2606:4700::1" || gotPublic[1] != "104.16.1.1" {
		t.Fatalf("orderDialAddrs public dual-stack order changed: %v", gotPublic)
	}
}

func TestDNSCacheMarkBadRemoteDemotesUnhealthyIP(t *testing.T) {
	c := newDNSCache()
	c.markBadRemote(&net.TCPAddr{IP: net.ParseIP("2606:4700::1"), Port: 443})
	got := c.orderForDial([]string{"2606:4700::1", "104.16.1.1"})
	if len(got) != 2 || got[0] != "104.16.1.1" || got[1] != "2606:4700::1" {
		t.Fatalf("expected bad IPv6 demoted after healthy IPv4, got %v", got)
	}

	// Loopback addresses must never be penalized (localhost / unit tests).
	c.markBadRemote(&net.TCPAddr{IP: net.ParseIP("127.0.0.1"), Port: 443})
	if c.isBadIP("127.0.0.1") {
		t.Fatalf("loopback IP should not be marked bad")
	}
}

func TestBrowserRoundTripperFallbacksToStdTLSOnUTLSEOF(t *testing.T) {
	// Generate a self-signed TLS server cert from an httptest.TLSServer.
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "stdtls-fallback-ok")
	}))
	srv.StartTLS()
	defer srv.Close()

	// Wrap a listener that drops oversized uTLS Chrome_133 ClientHellos (>900 bytes) with EOF,
	// while forwarding standard Go crypto/tls ClientHellos to an in-process TLS server.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()

	var attempts atomic.Int32
	go func() {
		for {
			c, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				buf := make([]byte, 4096)
				n, readErr := conn.Read(buf)
				if readErr != nil || n == 0 {
					return
				}
				attempts.Add(1)
				// uTLS HelloChrome_133 with X25519MLKEM768 is >1500 bytes; drop it to simulate middlebox EOF.
				if n > 900 {
					return
				}
				pc := &prefixConn{Conn: conn, prefix: buf[:n]}
				tconn := tls.Server(pc, srv.TLS)
				if hsErr := tconn.Handshake(); hsErr != nil {
					return
				}
				_ = (&http.Server{Handler: srv.Config.Handler}).Serve(&singleConnListener{conn: tconn, addr: tconn.LocalAddr(), done: make(chan struct{})})
			}(c)
		}
	}()

	rt := newBrowserRoundTripper(func(string) (*url.URL, *tls.Config) {
		return nil, &tls.Config{InsecureSkipVerify: true}
	})
	defer rt.CloseIdleConnections()

	req, _ := http.NewRequest(http.MethodGet, "https://"+ln.Addr().String()+"/auth-success", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36")
	resp, err := rt.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip failed despite stdTLS fallback: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(body), "stdtls-fallback-ok") {
		t.Fatalf("unexpected response body: %q", string(body))
	}
	if attempts.Load() < 2 {
		t.Fatalf("expected initial uTLS attempt + stdTLS fallback attempt, got %d", attempts.Load())
	}
}

type prefixConn struct {
	net.Conn
	prefix []byte
}

func (p *prefixConn) Read(b []byte) (int, error) {
	if len(p.prefix) > 0 {
		n := copy(b, p.prefix)
		p.prefix = p.prefix[n:]
		return n, nil
	}
	return p.Conn.Read(b)
}

func TestIsRetryableH2Error(t *testing.T) {
	getReq, _ := http.NewRequest(http.MethodGet, "https://example.com/test", nil)
	postReq, _ := http.NewRequest(http.MethodPost, "https://example.com/test", strings.NewReader("payload"))

	streamErr := http2.StreamError{StreamID: 1, Code: http2.ErrCodeProtocol}
	goAwayErr := http2.GoAwayError{LastStreamID: 0, ErrCode: http2.ErrCodeProtocol}

	if !isRetryableH2Error(getReq, streamErr) {
		t.Fatal("expected GET with http2.StreamError to be retryable")
	}
	if !isRetryableH2Error(getReq, goAwayErr) {
		t.Fatal("expected GET with http2.GoAwayError to be retryable")
	}
	if isRetryableH2Error(postReq, streamErr) {
		t.Fatal("expected non-idempotent POST without GetBody not to be retryable")
	}
}

func TestBrowserRoundTripperH2ProtocolErrorDowngradesToH1(t *testing.T) {
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.ProtoMajor == 2 {
			// Panic with http2.ErrCodeProtocol triggers RST_STREAM(PROTOCOL_ERROR) in net/http2 server.
			panic(http2.StreamError{StreamID: 1, Code: http2.ErrCodeProtocol})
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("h1-downgrade-ok"))
	}))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	defer srv.Close()

	rt := newBrowserRoundTripper(func(string) (*url.URL, *tls.Config) {
		return nil, &tls.Config{InsecureSkipVerify: true}
	})
	defer rt.CloseIdleConnections()

	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/jsmonitor", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 Chrome/144.0.0.0 Safari/537.36")
	resp, err := rt.RoundTrip(req)
	if err != nil {
		t.Fatalf("expected H2 PROTOCOL_ERROR to downgrade to HTTP/1.1, got err: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || string(body) != "h1-downgrade-ok" {
		t.Fatalf("unexpected response: status=%d body=%q", resp.StatusCode, string(body))
	}
	if resp.ProtoMajor != 1 {
		t.Fatalf("expected downgraded HTTP/1.1 response, got Proto=%s", resp.Proto)
	}
}
