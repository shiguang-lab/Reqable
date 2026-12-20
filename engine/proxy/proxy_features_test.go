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
			{
				ID: "m1", Name: "Prod to Local", Enabled: true,
				Domain: "prod.example.com", Target: strings.TrimPrefix(strings.TrimPrefix(upstream.URL, "https://"), "http://"),
				HostHeader: model.MirrorRewriteMirror, SNI: model.MirrorRewriteMirror, CertCN: model.MirrorRewritePreserve,
			},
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

func TestSOCKS4aHTTPSMITM(t *testing.T) {
	srv, capMgr, certMgr, _ := startTestProxy(t)

	upTLS := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "socks4a-mitm-ok")
	}))
	defer upTLS.Close()

	u, _ := url.Parse(upTLS.URL)
	host, portStr, _ := net.SplitHostPort(u.Host)
	port, _ := strconv.Atoi(portStr)

	conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	defer conn.Close()

	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(port))
	req := []byte{0x04, 0x01, p[0], p[1], 0x00, 0x00, 0x00, 0x01, 0x00}
	req = append(req, host...)
	req = append(req, 0x00)
	if _, err := conn.Write(req); err != nil {
		t.Fatalf("write socks4a: %v", err)
	}
	rep := make([]byte, 8)
	if _, err := io.ReadFull(conn, rep); err != nil {
		t.Fatalf("read socks4a reply: %v", err)
	}
	if rep[1] != 0x5A {
		t.Fatalf("expected SOCKS4a granted 0x5A, got 0x%02x", rep[1])
	}

	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())
	tlsConn := tls.Client(conn, &tls.Config{ServerName: host, RootCAs: pool})
	if err := tlsConn.Handshake(); err != nil {
		t.Fatalf("TLS handshake over SOCKS4a failed: %v", err)
	}
	_, _ = io.WriteString(tlsConn, "GET /s4 HTTP/1.1\r\nHost: "+u.Host+"\r\nConnection: close\r\n\r\n")
	raw, _ := io.ReadAll(tlsConn)
	_ = tlsConn.Close()
	if !strings.Contains(string(raw), "socks4a-mitm-ok") {
		t.Fatalf("expected socks4a-mitm-ok, got %q", string(raw))
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		items, _ := capMgr.FilterSummaries(model.FilterQuery{})
		if len(items) >= 1 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("expected captured record via SOCKS4a")
}

func TestSOCKS5UDPAssociateRelayAndCapture(t *testing.T) {
	srv, capMgr, _, _ := startTestProxy(t)

	udpEcho, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		t.Fatalf("listen udp echo: %v", err)
	}
	defer udpEcho.Close()

	go func() {
		buf := make([]byte, 2048)
		for {
			n, addr, err := udpEcho.ReadFromUDP(buf)
			if err != nil {
				return
			}
			_, _ = udpEcho.WriteToUDP([]byte("echo:"+string(buf[:n])), addr)
		}
	}()

	ctrl, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	defer ctrl.Close()

	_, _ = ctrl.Write([]byte{0x05, 0x01, 0x00})
	greet := make([]byte, 2)
	if _, err := io.ReadFull(ctrl, greet); err != nil || greet[1] != 0x00 {
		t.Fatalf("socks5 greeting failed: %v %v", greet, err)
	}

	// UDP ASSOCIATE: VER=5, CMD=3, RSV=0, ATYP=1, 0.0.0.0:0
	_, _ = ctrl.Write([]byte{0x05, 0x03, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
	ack := make([]byte, 10)
	if _, err := io.ReadFull(ctrl, ack); err != nil || ack[1] != 0x00 {
		t.Fatalf("socks5 UDP ASSOCIATE failed: %v %v", ack, err)
	}
	relayPort := int(binary.BigEndian.Uint16(ack[8:10]))
	relayAddr := &net.UDPAddr{IP: net.IP(ack[4:8]), Port: relayPort}

	clientUDP, err := net.DialUDP("udp4", nil, relayAddr)
	if err != nil {
		t.Fatalf("dial udp relay: %v", err)
	}
	defer clientUDP.Close()

	echoAddr := udpEcho.LocalAddr().(*net.UDPAddr)
	pkt := make([]byte, 0, 16)
	pkt = append(pkt, 0x00, 0x00, 0x00, 0x01)
	pkt = append(pkt, echoAddr.IP.To4()...)
	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(echoAddr.Port))
	pkt = append(pkt, p[:]...)
	pkt = append(pkt, []byte("quic-ping")...)

	if _, err := clientUDP.Write(pkt); err != nil {
		t.Fatalf("write udp pkt: %v", err)
	}
	_ = clientUDP.SetReadDeadline(time.Now().Add(2 * time.Second))
	respBuf := make([]byte, 2048)
	rn, err := clientUDP.Read(respBuf)
	if err != nil {
		t.Fatalf("read udp reply: %v", err)
	}
	if rn <= 10 || string(respBuf[10:rn]) != "echo:quic-ping" {
		t.Fatalf("unexpected udp reply: %q", string(respBuf[:rn]))
	}
	_ = ctrl.Close()

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		items, _ := capMgr.FilterSummaries(model.FilterQuery{})
		if len(items) >= 1 && items[0].Method == "UDP" && items[0].State == model.StateCompleted {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("expected completed UDP record in captureMgr")
}

func TestOriginFormHTTPForwarding(t *testing.T) {
	srv, capMgr, _, _ := startTestProxy(t)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "origin-form-ok:"+r.URL.Path)
	}))
	defer upstream.Close()
	u, _ := url.Parse(upstream.URL)

	conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	defer conn.Close()

	_, _ = io.WriteString(conn, "GET /transparent/ping HTTP/1.1\r\nHost: "+u.Host+"\r\nConnection: close\r\n\r\n")
	raw, err := io.ReadAll(conn)
	if err != nil {
		t.Fatalf("read origin-form response: %v", err)
	}
	if !strings.Contains(string(raw), "200 OK") || !strings.Contains(string(raw), "origin-form-ok:/transparent/ping") {
		t.Fatalf("expected forwarded origin-form response, got %q", string(raw))
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 1 || items[0].Path != "/transparent/ping" {
		t.Fatalf("expected 1 captured origin-form record, got %#v", items)
	}
}

func TestWSSWebSocketOverMITM(t *testing.T) {
	srv, capMgr, certMgr, _ := startTestProxy(t)

	wsUpstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, _ := w.(http.Hijacker)
		conn, rw, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = io.WriteString(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: dummy\r\n\r\n")
		_ = rw.Flush()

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
		reply := append([]byte{0x81, byte(len("wss:" + string(payload)))}, []byte("wss:"+string(payload))...)
		_, _ = conn.Write(reply)
	}))
	defer wsUpstream.Close()

	u, _ := url.Parse(wsUpstream.URL)
	host, _, _ := net.SplitHostPort(u.Host)

	conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	defer conn.Close()

	_, _ = io.WriteString(conn, "CONNECT "+u.Host+" HTTP/1.1\r\nHost: "+u.Host+"\r\n\r\n")
	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil || !strings.Contains(statusLine, "200") {
		t.Fatalf("CONNECT failed: %q err=%v", statusLine, err)
	}
	for {
		line, _ := br.ReadString('\n')
		if line == "\r\n" || line == "" {
			break
		}
	}

	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())
	tlsConn := tls.Client(conn, &tls.Config{ServerName: host, RootCAs: pool})
	if err := tlsConn.Handshake(); err != nil {
		t.Fatalf("TLS handshake failed: %v", err)
	}
	defer tlsConn.Close()

	_, _ = io.WriteString(tlsConn, "GET /wss HTTP/1.1\r\nHost: "+u.Host+"\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
	tbr := bufio.NewReader(tlsConn)
	wsLine, err := tbr.ReadString('\n')
	if err != nil || !strings.Contains(wsLine, "101") {
		t.Fatalf("expected 101 wss upgrade, got %q err=%v", wsLine, err)
	}
	for {
		line, _ := tbr.ReadString('\n')
		if line == "\r\n" || line == "" {
			break
		}
	}

	msg := []byte("hello")
	mask := [4]byte{1, 2, 3, 4}
	frame := []byte{0x81, 0x80 | byte(len(msg)), mask[0], mask[1], mask[2], mask[3]}
	for i, b := range msg {
		frame = append(frame, b^mask[i%4])
	}
	_, _ = tlsConn.Write(frame)

	var shdr [2]byte
	if _, err := io.ReadFull(tbr, shdr[:]); err != nil {
		t.Fatalf("read wss reply header failed (premature close?): %v", err)
	}
	sbody := make([]byte, int(shdr[1]&0x7F))
	if _, err := io.ReadFull(tbr, sbody); err != nil {
		t.Fatalf("read wss reply body: %v", err)
	}
	if string(sbody) != "wss:hello" {
		t.Fatalf("expected wss:hello, got %q", string(sbody))
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		items, _ := capMgr.FilterSummaries(model.FilterQuery{})
		if len(items) == 1 {
			rec, _ := capMgr.GetByID(items[0].ID)
			if rec != nil && len(rec.WSFrames) >= 2 {
				return
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for wss frames")
}

func TestHeadAndNoContentPreservesHeaders(t *testing.T) {
	_, _, _, client := startTestProxy(t)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/head" {
			w.Header().Set("Content-Length", "12345")
			w.WriteHeader(http.StatusOK)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	respHead, err := client.Head(upstream.URL + "/head")
	if err != nil {
		t.Fatalf("HEAD failed: %v", err)
	}
	respHead.Body.Close()
	if respHead.Header.Get("Content-Length") != "12345" {
		t.Fatalf("expected HEAD Content-Length 12345 preserved, got %q", respHead.Header.Get("Content-Length"))
	}

	resp204, err := client.Get(upstream.URL + "/empty")
	if err != nil {
		t.Fatalf("GET 204 failed: %v", err)
	}
	resp204.Body.Close()
	if resp204.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", resp204.StatusCode)
	}
}

func TestUTLSUpstreamHTTP2AndBrowserProfile(t *testing.T) {
	_, capMgr, _, client := startTestProxy(t)

	// Enable HTTP/2 on upstream TLS test server to verify uTLS + x/net/http2 ALPN & pooling.
	upH2 := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "proto="+r.Proto)
	}))
	upH2.EnableHTTP2 = true
	upH2.StartTLS()
	defer upH2.Close()

	for i, ua := range []string{
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
		"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36",
		"okhttp/4.12.0",
	} {
		req, _ := http.NewRequest(http.MethodGet, upH2.URL+"/h2check?i="+strconv.Itoa(i), nil)
		req.Header.Set("User-Agent", ua)
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("uTLS H2 request %d failed: %v", i, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if string(body) != "proto=HTTP/2.0" {
			t.Fatalf("expected upstream HTTP/2.0 via uTLS, got %q", string(body))
		}
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 3 {
		t.Fatalf("expected 3 captured H2 items, got %d", len(items))
	}
	for _, it := range items {
		if it.Protocol != "HTTP/2" {
			t.Fatalf("expected recorded Protocol=HTTP/2, got %q", it.Protocol)
		}
	}
}

func TestIPv6DualStackProxyListener(t *testing.T) {
	probe, err := net.Listen("tcp6", "[::1]:0")
	if err != nil {
		t.Skipf("IPv6 loopback unavailable: %v", err)
	}
	_ = probe.Close()

	srv, capMgr, certMgr, _ := startTestProxy(t)
	_, portStr, err := net.SplitHostPort(srv.Addr())
	if err != nil {
		t.Fatalf("split proxy addr: %v", err)
	}

	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "ipv6-proxy-ok")
	}))
	defer upstream.Close()

	proxy6URL, _ := url.Parse("http://[::1]:" + portStr)
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())
	c6 := &http.Client{
		Transport: &http.Transport{
			Proxy:           http.ProxyURL(proxy6URL),
			TLSClientConfig: &tls.Config{RootCAs: pool},
		},
	}

	resp, err := c6.Get(upstream.URL + "/v6")
	if err != nil {
		t.Fatalf("HTTPS request over IPv6 proxy failed: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if string(body) != "ipv6-proxy-ok" {
		t.Fatalf("expected ipv6-proxy-ok, got %q", string(body))
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 1 || items[0].Path != "/v6" {
		t.Fatalf("expected 1 captured record over IPv6 proxy, got %#v", items)
	}
}

func TestWebSocketViaSecondaryHTTPAndSOCKS5Proxy(t *testing.T) {
	wsUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, _ := w.(http.Hijacker)
		conn, rw, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = io.WriteString(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: dummy\r\n\r\n")
		_ = rw.Flush()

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
		reply := append([]byte{0x81, byte(len("hop:" + string(payload)))}, []byte("hop:"+string(payload))...)
		_, _ = conn.Write(reply)
	}))
	defer wsUpstream.Close()

	// Spin up a minimal secondary HTTP CONNECT + SOCKS5 proxy server
	secLn, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen secondary proxy: %v", err)
	}
	defer secLn.Close()

	secServ := NewServer(Config{})
	secServ.listener = secLn
	secServ.httpServer = &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodConnect {
				http.Error(w, "only connect", http.StatusMethodNotAllowed)
				return
			}
			hj, _ := w.(http.Hijacker)
			cc, _, err := hj.Hijack()
			if err != nil {
				return
			}
			up, err := net.DialTimeout("tcp", r.Host, 3*time.Second)
			if err != nil {
				_ = cc.Close()
				return
			}
			_, _ = io.WriteString(cc, "HTTP/1.1 200 Connection Established\r\n\r\n")
			go func() {
				defer up.Close()
				_, _ = io.Copy(up, cc)
			}()
			go func() {
				defer cc.Close()
				_, _ = io.Copy(cc, up)
			}()
		}),
	}
	dl := newDispatchListener(secLn, func(c net.Conn) {
		pc := c.(*peekConn)
		var h [2]byte
		_, _ = io.ReadFull(pc, h[:])
		m := make([]byte, int(h[1]))
		_, _ = io.ReadFull(pc, m)
		_, _ = pc.Write([]byte{0x05, 0x00})
		var rh [4]byte
		_, _ = io.ReadFull(pc, rh[:])
		host, port, _ := readSOCKS5Address(pc, rh[3])
		up, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), 3*time.Second)
		if err != nil {
			_ = pc.Close()
			return
		}
		_, _ = pc.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		go func() {
			defer up.Close()
			_, _ = io.Copy(up, pc)
		}()
		go func() {
			defer pc.Close()
			_, _ = io.Copy(pc, up)
		}()
	})
	go func() { _ = secServ.httpServer.Serve(dl) }()
	defer dl.Close()

	srv, capMgr, _, _ := startTestProxy(t)
	upURL, _ := url.Parse(wsUpstream.URL)

	for _, secScheme := range []string{"http://", "socks5://"} {
		if err := srv.SetSecondaryProxy(secScheme + secLn.Addr().String()); err != nil {
			t.Fatalf("SetSecondaryProxy(%s): %v", secScheme, err)
		}
		conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
		if err != nil {
			t.Fatalf("dial proxy: %v", err)
		}
		_, _ = io.WriteString(conn, "GET http://"+upURL.Host+"/ws2 HTTP/1.1\r\nHost: "+upURL.Host+"\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
		br := bufio.NewReader(conn)
		statusLine, err := br.ReadString('\n')
		if err != nil || !strings.Contains(statusLine, "101") {
			_ = conn.Close()
			t.Fatalf("expected 101 via %s secondary proxy, got %q err=%v", secScheme, statusLine, err)
		}
		for {
			line, _ := br.ReadString('\n')
			if line == "\r\n" || line == "" {
				break
			}
		}
		msg := []byte("ping")
		mask := [4]byte{1, 2, 3, 4}
		frame := []byte{0x81, 0x80 | byte(len(msg)), mask[0], mask[1], mask[2], mask[3]}
		for i, b := range msg {
			frame = append(frame, b^mask[i%4])
		}
		_, _ = conn.Write(frame)

		var shdr [2]byte
		if _, err := io.ReadFull(br, shdr[:]); err != nil {
			_ = conn.Close()
			t.Fatalf("read ws frame via %s secondary proxy: %v", secScheme, err)
		}
		sbody := make([]byte, int(shdr[1]&0x7F))
		_, _ = io.ReadFull(br, sbody)
		_ = conn.Close()
		if string(sbody) != "hop:ping" {
			t.Fatalf("expected hop:ping via %s, got %q", secScheme, string(sbody))
		}
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) < 2 {
		t.Fatalf("expected 2 captured WS records via secondary proxies, got %d", len(items))
	}
	for _, it := range items {
		if it.Proxy != secLn.Addr().String() {
			t.Fatalf("expected recorded Proxy=%q, got %q", secLn.Addr().String(), it.Proxy)
		}
	}
}

func TestConnectPlainHTTPInsideTunnel(t *testing.T) {
	srv, capMgr, _, _ := startTestProxy(t)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true,"path":"`+r.URL.Path+`"}`)
	}))
	defer upstream.Close()
	u, _ := url.Parse(upstream.URL)

	// Mobile VPNs often tunnel port-80 / plain HTTP traffic inside HTTP CONNECT.
	conn, err := net.DialTimeout("tcp", srv.Addr(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial proxy: %v", err)
	}
	defer conn.Close()

	_, _ = io.WriteString(conn, "CONNECT "+u.Host+" HTTP/1.1\r\nHost: "+u.Host+"\r\n\r\n")
	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil || !strings.Contains(statusLine, "200") {
		t.Fatalf("CONNECT failed: %q err=%v", statusLine, err)
	}
	for {
		line, _ := br.ReadString('\n')
		if line == "\r\n" || line == "" {
			break
		}
	}

	_, _ = io.WriteString(conn, "GET /native/api/v1/info HTTP/1.1\r\nHost: "+u.Host+"\r\nConnection: close\r\n\r\n")
	raw, err := io.ReadAll(br)
	if err != nil {
		t.Fatalf("read plain HTTP inside CONNECT: %v", err)
	}
	if !strings.Contains(string(raw), "200 OK") || !strings.Contains(string(raw), `"path":"/native/api/v1/info"`) {
		t.Fatalf("expected 200 JSON response from plain HTTP inside CONNECT, got %q", string(raw))
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		items, _ := capMgr.FilterSummaries(model.FilterQuery{})
		if len(items) == 1 {
			if items[0].Method != http.MethodGet || items[0].Scheme != "http" || items[0].Path != "/native/api/v1/info" || items[0].StatusCode != http.StatusOK {
				t.Fatalf("unexpected captured record: %#v", items[0])
			}
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("expected captured plain HTTP GET record from CONNECT tunnel")
}

func TestProxyStreamsLargeResponseWithoutBuffering(t *testing.T) {
	const totalSize = 3 * 1024 * 1024
	const firstChunkSize = 16 * 1024
	releaseTail := make(chan struct{})

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.Itoa(totalSize))
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, strings.Repeat("A", firstChunkSize))
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		<-releaseTail
		_, _ = io.WriteString(w, strings.Repeat("B", totalSize-firstChunkSize))
	}))
	defer upstream.Close()

	_, _, _, client := startTestProxy(t)
	client.Timeout = 5 * time.Second

	resp, err := client.Get(upstream.URL + "/diffgen-puffin/test.bin")
	if err != nil {
		close(releaseTail)
		t.Fatalf("proxy GET failed: %v", err)
	}
	defer resp.Body.Close()

	first := make([]byte, firstChunkSize)
	if _, err := io.ReadFull(resp.Body, first); err != nil {
		close(releaseTail)
		t.Fatalf("expected first chunk before upstream finishes, got err: %v", err)
	}
	close(releaseTail)

	rest, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read remaining body: %v", err)
	}
	if len(first)+len(rest) != totalSize {
		t.Fatalf("expected %d bytes total, got %d", totalSize, len(first)+len(rest))
	}
}
