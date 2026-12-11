package proxy

import (
	"bufio"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
)

func startTestProxy(t *testing.T) (*Server, *capture.Manager, *cert.Manager, *http.Client) {
	t.Helper()
	certMgr, err := cert.NewManager(t.TempDir())
	if err != nil {
		t.Fatalf("cert.NewManager: %v", err)
	}
	capMgr := capture.NewManager(200)
	rwEng := rules.NewRewriteEngine(model.RewriteConfig{GlobalEnabled: true})
	srv := NewServer(Config{
		CertManager:   certMgr,
		CaptureMgr:    capMgr,
		RewriteEngine: rwEng,
	})
	srv.transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}
	if err := srv.Start("127.0.0.1:0"); err != nil {
		t.Fatalf("proxy.Start: %v", err)
	}
	t.Cleanup(func() { _ = srv.Stop() })

	proxyURL, _ := url.Parse("http://" + srv.Addr())
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())
	client := &http.Client{
		Transport: &http.Transport{
			Proxy: http.ProxyURL(proxyURL),
			TLSClientConfig: &tls.Config{
				RootCAs: pool,
			},
		},
	}
	return srv, capMgr, certMgr, client
}

func socks5Dial(proxyAddr, targetHost string, targetPort int) (net.Conn, error) {
	conn, err := net.DialTimeout("tcp", proxyAddr, 3*time.Second)
	if err != nil {
		return nil, err
	}
	// Greeting: VER=5, NMETHODS=1, NOAUTH=0
	if _, err := conn.Write([]byte{0x05, 0x01, 0x00}); err != nil {
		_ = conn.Close()
		return nil, err
	}
	rep := make([]byte, 2)
	if _, err := io.ReadFull(conn, rep); err != nil {
		_ = conn.Close()
		return nil, err
	}
	// CONNECT domain
	req := make([]byte, 0, 7+len(targetHost))
	req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(targetHost)))
	req = append(req, targetHost...)
	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(targetPort))
	req = append(req, p[:]...)
	if _, err := conn.Write(req); err != nil {
		_ = conn.Close()
		return nil, err
	}
	ack := make([]byte, 10)
	if _, err := io.ReadFull(conn, ack); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if ack[1] != 0x00 {
		_ = conn.Close()
		return nil, io.EOF
	}
	return conn, nil
}

func TestSOCKS5HTTPAndHTTPSMITM(t *testing.T) {
	srv, capMgr, certMgr, _ := startTestProxy(t)

	upHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "socks-http-ok")
	}))
	defer upHTTP.Close()

	upTLS := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "socks-tls-mitm-ok")
	}))
	defer upTLS.Close()

	// 1. Plain HTTP over SOCKS5
	u1, _ := url.Parse(upHTTP.URL)
	h1, p1Str, _ := net.SplitHostPort(u1.Host)
	p1, _ := strconv.Atoi(p1Str)
	c1, err := socks5Dial(srv.Addr(), h1, p1)
	if err != nil {
		t.Fatalf("socks5Dial HTTP: %v", err)
	}
	_, _ = io.WriteString(c1, "GET /hello HTTP/1.1\r\nHost: "+u1.Host+"\r\nConnection: close\r\n\r\n")
	raw1, _ := io.ReadAll(c1)
	_ = c1.Close()
	if !strings.Contains(string(raw1), "socks-http-ok") {
		t.Fatalf("expected socks-http-ok, got %q", string(raw1))
	}

	// 2. HTTPS MITM over SOCKS5
	u2, _ := url.Parse(upTLS.URL)
	h2, p2Str, _ := net.SplitHostPort(u2.Host)
	p2, _ := strconv.Atoi(p2Str)
	c2, err := socks5Dial(srv.Addr(), h2, p2)
	if err != nil {
		t.Fatalf("socks5Dial TLS: %v", err)
	}
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())
	tlsConn := tls.Client(c2, &tls.Config{ServerName: h2, RootCAs: pool})
	if err := tlsConn.Handshake(); err != nil {
		t.Fatalf("TLS handshake over SOCKS5 failed: %v", err)
	}
	_, _ = io.WriteString(tlsConn, "GET /sec HTTP/1.1\r\nHost: "+u2.Host+"\r\nConnection: close\r\n\r\n")
	raw2, _ := io.ReadAll(tlsConn)
	_ = tlsConn.Close()
	if !strings.Contains(string(raw2), "socks-tls-mitm-ok") {
		t.Fatalf("expected socks-tls-mitm-ok, got %q", string(raw2))
	}

	// Poll briefly for deferred goroutine upsert
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		_, total := capMgr.FilterSummaries(model.FilterQuery{})
		if total >= 2 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	_, total := capMgr.FilterSummaries(model.FilterQuery{})
	if total < 2 {
		t.Fatalf("expected at least 2 captured records via SOCKS5, got %d", total)
	}
}

func TestSSEStreamingIncrementalDelivery(t *testing.T) {
	srv, capMgr, _, client := startTestProxy(t)
	_ = srv

	chunk2Gate := make(chan struct{})
	sseServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)
		fl, _ := w.(http.Flusher)
		_, _ = io.WriteString(w, "data: first\n\n")
		if fl != nil {
			fl.Flush()
		}
		<-chunk2Gate
		_, _ = io.WriteString(w, "data: second\n\n")
		if fl != nil {
			fl.Flush()
		}
	}))
	defer sseServer.Close()

	resp, err := client.Get(sseServer.URL + "/events")
	if err != nil {
		t.Fatalf("SSE GET failed: %v", err)
	}
	defer resp.Body.Close()

	reader := bufio.NewReader(resp.Body)
	line1, err := reader.ReadString('\n')
	if err != nil || !strings.Contains(line1, "data: first") {
		t.Fatalf("expected immediate first SSE event before stream closes, got %q err=%v", line1, err)
	}
	midItems, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(midItems) != 1 || midItems[0].DurationMs <= 0 || midItems[0].RespSize <= 0 {
		t.Fatalf("expected live streaming DurationMs > 0 and RespSize > 0 while SSE open, got %#v", midItems)
	}
	// Release second chunk and finish stream
	close(chunk2Gate)
	rest, _ := io.ReadAll(reader)
	if !strings.Contains(string(rest), "data: second") {
		t.Fatalf("expected second SSE event, got %q", string(rest))
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 1 || items[0].Protocol != "SSE" {
		t.Fatalf("expected 1 SSE captured item, got %#v", items)
	}
}

func TestWebSocketFrameCapture(t *testing.T) {
	srv, capMgr, _, _ := startTestProxy(t)

	// Minimal raw RFC 6455 WebSocket echo server
	wsUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, _ := w.(http.Hijacker)
		conn, rw, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = io.WriteString(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: dummy\r\n\r\n")
		_ = rw.Flush()

		// Read 1 masked client text frame and reply with unmasked server text frame
		var hdr [2]byte
		if _, err := io.ReadFull(rw, hdr[:]); err != nil {
			return
		}
		plen := int(hdr[1] & 0x7F)
		var mask [4]byte
		_, _ = io.ReadFull(rw, mask[:])
		payload := make([]byte, plen)
		_, _ = io.ReadFull(rw, payload)
		for i := range payload {
			payload[i] ^= mask[i%4]
		}
		reply := append([]byte{0x81, byte(len("pong:" + string(payload)))}, []byte("pong:"+string(payload))...)
		_, _ = conn.Write(reply)
	}))
	defer wsUpstream.Close()

	conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	u, _ := url.Parse(wsUpstream.URL)
	_, _ = io.WriteString(conn, "GET http://"+u.Host+"/ws HTTP/1.1\r\nHost: "+u.Host+"\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil || !strings.Contains(statusLine, "101") {
		t.Fatalf("expected 101 upgrade, got %q err=%v", statusLine, err)
	}
	for {
		line, _ := br.ReadString('\n')
		if line == "\r\n" || line == "" {
			break
		}
	}

	// Send masked text frame "hi"
	msg := []byte("hi")
	mask := [4]byte{1, 2, 3, 4}
	frame := []byte{0x81, 0x80 | byte(len(msg)), mask[0], mask[1], mask[2], mask[3], msg[0] ^ mask[0], msg[1] ^ mask[1]}
	_, _ = conn.Write(frame)

	// Read unmasked server reply "pong:hi"
	var shdr [2]byte
	if _, err := io.ReadFull(br, shdr[:]); err != nil {
		t.Fatalf("read server frame: %v", err)
	}
	sbody := make([]byte, int(shdr[1]&0x7F))
	_, _ = io.ReadFull(br, sbody)
	_ = conn.Close()
	if string(sbody) != "pong:hi" {
		t.Fatalf("expected pong:hi, got %q", string(sbody))
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		items, _ := capMgr.FilterSummaries(model.FilterQuery{})
		if len(items) == 1 {
			rec, _ := capMgr.GetByID(items[0].ID)
			if rec != nil && len(rec.WSFrames) >= 2 {
				if rec.WSFrames[0].Direction != "send" || rec.WSFrames[0].PayloadText != "hi" {
					t.Fatalf("unexpected frame 0: %#v", rec.WSFrames[0])
				}
				if rec.WSFrames[1].Direction != "recv" || rec.WSFrames[1].PayloadText != "pong:hi" {
					t.Fatalf("unexpected frame 1: %#v", rec.WSFrames[1])
				}
				return
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for captured WebSocket frames")
}

func TestGatewayMirrorThrottleAndBreakpoint(t *testing.T) {
	srv, capMgr, _, client := startTestProxy(t)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		_, _ = io.WriteString(w, r.URL.Path+"|"+string(b))
	}))
	defer upstream.Close()

	// 1. Gateway Block
	srv.Interception().SetConfig(model.InterceptionConfig{
		SSLProxyingEnabled: true,
		GatewayEnabled:     true,
		GatewayRules: []model.GatewayRule{
			{ID: "g1", Name: "Block Ads", Enabled: true, URL: "*blocked.local*", Wildcard: true, Action: "block"},
		},
	})
	respBlock, err := client.Get("http://blocked.local/ad.js")
	if err != nil {
		t.Fatalf("gateway request failed: %v", err)
	}
	respBlock.Body.Close()
	if respBlock.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 from Gateway, got %d", respBlock.StatusCode)
	}

	// 2. Mirror Mapping + Latency Throttle
	srv.Interception().SetConfig(model.InterceptionConfig{
		SSLProxyingEnabled: true,
		MirrorEnabled:      true,
		MirrorRules: []model.MirrorRule{
			{ID: "m1", Name: "Prod to Local", Enabled: true, SourceURL: "http://prod.example.com/*", Wildcard: true, TargetURL: upstream.URL},
		},
		Throttling: model.ThrottlingConfig{
			Enabled:   true,
			LatencyMs: 60,
		},
	})
	t0 := time.Now()
	respMir, err := client.Post("http://prod.example.com/v1/ping", "text/plain", strings.NewReader("hello"))
	if err != nil {
		t.Fatalf("mirror request failed: %v", err)
	}
	bMir, _ := io.ReadAll(respMir.Body)
	respMir.Body.Close()
	if string(bMir) != "/v1/ping|hello" {
		t.Fatalf("expected mirrored upstream response, got %q", string(bMir))
	}
	if time.Since(t0) < 50*time.Millisecond {
		t.Fatalf("expected throttling latency >=50ms, took %v", time.Since(t0))
	}

	// 3. Breakpoint Pause -> Live Edit -> Continue
	pausedCh := make(chan model.BreakpointHit, 1)
	srv.Interception().SetCallbacks(func(hit model.BreakpointHit) {
		pausedCh <- hit
	}, nil)
	srv.Interception().SetConfig(model.InterceptionConfig{
		SSLProxyingEnabled: true,
		BreakpointEnabled:  true,
		BreakpointRules: []model.BreakpointRule{
			{ID: "b1", Name: "Pause Echo", Enabled: true, URL: upstream.URL + "/*", Wildcard: true, OnRequest: true},
		},
	})

	go func() {
		hit := <-pausedCh
		srv.Interception().Resolve(model.BreakpointResolution{
			HitID:  hit.HitID,
			Action: "continue",
			Method: "POST",
			URL:    upstream.URL + "/edited",
			Body:   "bp-modified",
		})
	}()

	respBP, err := client.Post(upstream.URL+"/orig", "text/plain", strings.NewReader("orig-body"))
	if err != nil {
		t.Fatalf("breakpoint request failed: %v", err)
	}
	bBP, _ := io.ReadAll(respBP.Body)
	respBP.Body.Close()
	if string(bBP) != "/edited|bp-modified" {
		t.Fatalf("expected edited breakpoint payload, got %q", string(bBP))
	}

	// 4. SSL Proxying disabled -> CONNECT raw tunnel bypass
	upTLS := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "raw-tunnel")
	}))
	defer upTLS.Close()
	srv.Interception().SetConfig(model.InterceptionConfig{
		SSLProxyingEnabled: false,
	})
	rawClient := &http.Client{
		Transport: &http.Transport{
			Proxy: func(r *http.Request) (*url.URL, error) { return url.Parse("http://" + srv.Addr()) },
			// Trust upstream self-signed cert directly (proves proxy did NOT MITM with Askable CA)
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
		},
	}
	respRaw, err := rawClient.Get(upTLS.URL + "/bypass")
	if err != nil {
		t.Fatalf("raw SSL bypass failed: %v", err)
	}
	bRaw, _ := io.ReadAll(respRaw.Body)
	respRaw.Body.Close()
	if string(bRaw) != "raw-tunnel" {
		t.Fatalf("expected raw-tunnel response, got %q", string(bRaw))
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) < 4 {
		t.Fatalf("expected at least 4 records, got %d", len(items))
	}
}

func TestDirectLocalRequestsDoNotSelfLoopOrPolluteCapture(t *testing.T) {
	srv, capMgr, _, _ := startTestProxy(t)

	// 1. Direct WebSocket upgrade to /mcp/command on the proxy port (as sent by Askable.app mcp-server)
	reqMCP, _ := http.NewRequest(http.MethodGet, "http://"+srv.Addr()+"/mcp/command", nil)
	reqMCP.RequestURI = "/mcp/command"
	reqMCP.Header.Set("Connection", "Upgrade")
	reqMCP.Header.Set("Upgrade", "websocket")
	// Send raw TCP request directly to srv.Addr() to ensure origin-form path without proxy wrapping
	conn, err := net.DialTimeout("tcp", srv.Addr(), 2*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	_, _ = io.WriteString(conn, "GET /mcp/command HTTP/1.1\r\nHost: "+srv.Addr()+"\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
	respMCP, err := http.ReadResponse(bufio.NewReader(conn), reqMCP)
	_ = conn.Close()
	if err != nil {
		t.Fatalf("read direct /mcp/command response: %v", err)
	}
	respMCP.Body.Close()
	if respMCP.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for /mcp/command, got %d", respMCP.StatusCode)
	}

	// 2. Direct /ca.crt download on proxy port returns PEM without logging to captureMgr
	directClient := &http.Client{Timeout: 2 * time.Second}
	respCA, err := directClient.Get("http://" + srv.Addr() + "/ca.crt")
	if err != nil {
		t.Fatalf("GET /ca.crt: %v", err)
	}
	caBody, _ := io.ReadAll(respCA.Body)
	respCA.Body.Close()
	if respCA.StatusCode != http.StatusOK || !strings.Contains(string(caBody), "BEGIN CERTIFICATE") {
		t.Fatalf("expected PEM cert on /ca.crt, got status=%d len=%d", respCA.StatusCode, len(caBody))
	}

	// 3. Self-loop CONNECT 127.0.0.1:<proxyPort> rejected cleanly
	conn2, err := net.DialTimeout("tcp", srv.Addr(), 2*time.Second)
	if err != nil {
		t.Fatalf("dial proxy 2: %v", err)
	}
	_, _ = io.WriteString(conn2, "CONNECT "+srv.Addr()+" HTTP/1.1\r\nHost: "+srv.Addr()+"\r\n\r\n")
	respConn, err := http.ReadResponse(bufio.NewReader(conn2), &http.Request{Method: http.MethodConnect})
	_ = conn2.Close()
	if err != nil {
		t.Fatalf("read self CONNECT response: %v", err)
	}
	respConn.Body.Close()
	if respConn.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 on self-loop CONNECT, got %d", respConn.StatusCode)
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 0 {
		t.Fatalf("expected 0 captured items for internal/self-loop requests, got %d (%#v)", len(items), items)
	}
}

func TestKeepAliveReusedConnPreservesRemoteAddr(t *testing.T) {
	_, capMgr, _, client := startTestProxy(t)

	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "ok")
	}))
	defer upstream.Close()

	for i := 0; i < 3; i++ {
		resp, err := client.Get(upstream.URL + "/ping?n=" + strconv.Itoa(i))
		if err != nil {
			t.Fatalf("request %d failed: %v", i, err)
		}
		_, _ = io.ReadAll(resp.Body)
		resp.Body.Close()
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 3 {
		t.Fatalf("expected 3 captured items, got %d", len(items))
	}
	for i, item := range items {
		if item.RemoteAddr == "" {
			t.Fatalf("expected non-empty RemoteAddr on request %d (keep-alive reuse), got empty", i)
		}
	}
}
