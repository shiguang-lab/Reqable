package proxy

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/engine/model"
)

// peekConn wraps a net.Conn with a buffered Reader so initial protocol bytes can be inspected without consumption.
type peekConn struct {
	net.Conn
	r *bufio.Reader
}

func newPeekConn(c net.Conn) *peekConn {
	return &peekConn{Conn: c, r: bufio.NewReaderSize(c, 4096)}
}

func (p *peekConn) Read(b []byte) (int, error) {
	return p.r.Read(b)
}

func (p *peekConn) Peek(n int) ([]byte, error) {
	return p.r.Peek(n)
}

func (p *peekConn) CloseWrite() error {
	if cw, ok := p.Conn.(interface{ CloseWrite() error }); ok {
		return cw.CloseWrite()
	}
	return nil
}

// dispatchListener accepts TCP connections on one or more listeners and routes SOCKS4/4a/5 connections
// away from net/http while feeding HTTP/CONNECT connections into http.Server.
type dispatchListener struct {
	inner   net.Listener
	mu      sync.Mutex
	extras  []net.Listener
	httpCh  chan net.Conn
	done    chan struct{}
	once    sync.Once
	onSocks func(net.Conn)
}

func newDispatchListener(inner net.Listener, onSocks func(net.Conn)) *dispatchListener {
	dl := &dispatchListener{
		inner:   inner,
		httpCh:  make(chan net.Conn, 128),
		done:    make(chan struct{}),
		onSocks: onSocks,
	}
	go dl.acceptLoop(inner, true)
	return dl
}

func (dl *dispatchListener) addListener(ln net.Listener) {
	if ln == nil {
		return
	}
	dl.mu.Lock()
	select {
	case <-dl.done:
		dl.mu.Unlock()
		_ = ln.Close()
		return
	default:
	}
	dl.extras = append(dl.extras, ln)
	dl.mu.Unlock()
	go dl.acceptLoop(ln, false)
}

func (dl *dispatchListener) acceptLoop(ln net.Listener, primary bool) {
	for {
		conn, err := ln.Accept()
		if err != nil {
			if primary {
				dl.Close()
			}
			return
		}
		go dl.dispatch(conn)
	}
}

func (dl *dispatchListener) dispatch(conn net.Conn) {
	pc := newPeekConn(conn)
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	head, err := pc.Peek(1)
	_ = conn.SetReadDeadline(time.Time{})
	if err != nil {
		_ = conn.Close()
		return
	}
	if (head[0] == 0x05 || head[0] == 0x04) && dl.onSocks != nil {
		dl.onSocks(pc)
		return
	}
	select {
	case dl.httpCh <- pc:
	case <-dl.done:
		_ = pc.Close()
	}
}

func (dl *dispatchListener) Accept() (net.Conn, error) {
	select {
	case c := <-dl.httpCh:
		return c, nil
	case <-dl.done:
		return nil, net.ErrClosed
	}
}

func (dl *dispatchListener) Close() error {
	var err error
	dl.once.Do(func() {
		close(dl.done)
		err = dl.inner.Close()
		dl.mu.Lock()
		for _, ln := range dl.extras {
			_ = ln.Close()
		}
		dl.extras = nil
		dl.mu.Unlock()
	})
	return err
}

func (dl *dispatchListener) Addr() net.Addr {
	return dl.inner.Addr()
}

// handleSOCKS dispatches SOCKS4/4a (0x04) and SOCKS5 (0x05) connections on the shared proxy port.
func (s *Server) handleSOCKS(conn net.Conn) {
	pc, ok := conn.(*peekConn)
	if !ok {
		pc = newPeekConn(conn)
	}
	head, err := pc.Peek(1)
	if err != nil {
		_ = pc.Close()
		return
	}
	switch head[0] {
	case 0x04:
		s.handleSOCKS4(pc)
	case 0x05:
		s.handleSOCKS5(pc)
	default:
		_ = pc.Close()
	}
}

func readNullTerminatedString(r *bufio.Reader, maxLen int) (string, error) {
	var buf []byte
	for len(buf) < maxLen {
		b, err := r.ReadByte()
		if err != nil {
			return "", err
		}
		if b == 0x00 {
			return string(buf), nil
		}
		buf = append(buf, b)
	}
	return "", errors.New("socks string too long")
}

// handleSOCKS4 processes SOCKS4 and SOCKS4a CONNECT requests and routes the inner stream.
func (s *Server) handleSOCKS4(pc *peekConn) {
	defer func() {
		if r := recover(); r != nil {
			_ = pc.Close()
		}
	}()

	var hdr [8]byte
	if _, err := io.ReadFull(pc, hdr[:]); err != nil || hdr[0] != 0x04 {
		_ = pc.Close()
		return
	}
	if _, err := readNullTerminatedString(pc.r, 512); err != nil {
		_ = pc.Close()
		return
	}

	if hdr[1] != 0x01 {
		_, _ = pc.Write([]byte{0x00, 0x5B, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	port := int(binary.BigEndian.Uint16(hdr[2:4]))
	ipBytes := hdr[4:8]
	var host string
	if ipBytes[0] == 0 && ipBytes[1] == 0 && ipBytes[2] == 0 && ipBytes[3] != 0 {
		domain, err := readNullTerminatedString(pc.r, 512)
		if err != nil || domain == "" || !isValidSOCKSHost(domain) {
			_, _ = pc.Write([]byte{0x00, 0x5B, 0, 0, 0, 0, 0, 0})
			_ = pc.Close()
			return
		}
		host = domain
	} else {
		host = net.IP(ipBytes).String()
	}

	targetHost := net.JoinHostPort(host, strconv.Itoa(port))
	if s.isSelfTarget(targetHost) {
		_, _ = pc.Write([]byte{0x00, 0x5B, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}
	clientAddr := ""
	if pc.RemoteAddr() != nil {
		clientAddr = pc.RemoteAddr().String()
	}

	if shouldSilentBypassProcess(s.resolveProc(clientAddr)) {
		reply := []byte{0x00, 0x5A, hdr[2], hdr[3], ipBytes[0], ipBytes[1], ipBytes[2], ipBytes[3]}
		if _, err := pc.Write(reply); err != nil {
			_ = pc.Close()
			return
		}
		s.tunnelRawSilent(pc, targetHost, clientAddr, s.newConnMeta(pc))
		return
	}

	if decision, ruleName := s.evaluateGateway("https://" + targetHost); decision == "block" || decision == "suspend" {
		if decision == "block" {
			s.recordGatewayBlock(http.MethodConnect, "socks4", host, strconv.Itoa(port), "/", "https://"+targetHost, "SOCKS4", clientAddr, ruleName)
		}
		_, _ = pc.Write([]byte{0x00, 0x5B, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	reply := []byte{0x00, 0x5A, hdr[2], hdr[3], ipBytes[0], ipBytes[1], ipBytes[2], ipBytes[3]}
	if _, err := pc.Write(reply); err != nil {
		_ = pc.Close()
		return
	}

	s.routeTunnelStream(pc, targetHost, host, clientAddr, s.newConnMeta(pc))
}

// handleSOCKS5 processes RFC 1928 SOCKS5 CONNECT and UDP ASSOCIATE requests.
func (s *Server) handleSOCKS5(conn net.Conn) {
	pc, ok := conn.(*peekConn)
	if !ok {
		pc = newPeekConn(conn)
	}
	defer func() {
		// Downstream handlers close pc when finished; recover unexpected panics cleanly.
		if r := recover(); r != nil {
			_ = pc.Close()
		}
	}()
	_ = pc.SetReadDeadline(time.Now().Add(15 * time.Second))

	// 1. Greeting: VER(1) | NMETHODS(1) | METHODS(N)
	hdr := make([]byte, 2)
	if _, err := io.ReadFull(pc, hdr); err != nil || hdr[0] != 0x05 {
		_ = pc.Close()
		return
	}
	methods := make([]byte, int(hdr[1]))
	if _, err := io.ReadFull(pc, methods); err != nil {
		_ = pc.Close()
		return
	}
	hasNoAuth := false
	for _, m := range methods {
		if m == 0x00 {
			hasNoAuth = true
			break
		}
	}
	if !hasNoAuth {
		_, _ = pc.Write([]byte{0x05, 0xFF})
		_ = pc.Close()
		return
	}
	// Reply: No authentication required (0x00)
	if _, err := pc.Write([]byte{0x05, 0x00}); err != nil {
		_ = pc.Close()
		return
	}

	// 2. Request: VER(1) | CMD(1) | RSV(1) | ATYP(1) | DST.ADDR | DST.PORT(2)
	reqHdr := make([]byte, 4)
	if _, err := io.ReadFull(pc, reqHdr); err != nil || reqHdr[0] != 0x05 {
		_ = pc.Close()
		return
	}

	host, port, err := readSOCKS5Address(pc, reqHdr[3])
	_ = pc.SetReadDeadline(time.Time{})
	if err != nil || !isValidSOCKSHost(host) {
		_, _ = pc.Write([]byte{0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	targetHost := net.JoinHostPort(host, strconv.Itoa(port))
	if s.isSelfTarget(targetHost) {
		_, _ = pc.Write([]byte{0x05, 0x02, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}
	clientAddr := ""
	if pc.RemoteAddr() != nil {
		clientAddr = pc.RemoteAddr().String()
	}

	switch reqHdr[1] {
	case 0x01: // CONNECT
		// Continue below.
	case 0x03: // UDP ASSOCIATE
		s.handleSOCKS5UDPAssociate(pc, clientAddr)
		return
	default:
		_, _ = pc.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	if shouldSilentBypassProcess(s.resolveProc(clientAddr)) {
		if _, err := pc.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0}); err != nil {
			_ = pc.Close()
			return
		}
		s.tunnelRawSilent(pc, targetHost, clientAddr, s.newConnMeta(pc))
		return
	}

	// Gateway check before establishing SOCKS5 tunnel
	decision, ruleName := s.evaluateGateway("https://" + targetHost)
	if decision == "block" || decision == "suspend" {
		if decision == "block" {
			s.recordGatewayBlock(http.MethodConnect, "socks5", host, strconv.Itoa(port), "/", "https://"+targetHost, "SOCKS5", clientAddr, ruleName)
		}
		_, _ = pc.Write([]byte{0x05, 0x02, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	// Reply success (0x00)
	if _, err := pc.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0}); err != nil {
		_ = pc.Close()
		return
	}

	meta := s.newConnMeta(pc)
	if decision == "bypass" {
		s.tunnelRaw(pc, targetHost, clientAddr, meta)
		return
	}
	s.routeTunnelStream(pc, targetHost, host, clientAddr, meta)
}

func readSOCKS5Address(r io.Reader, atyp byte) (string, int, error) {
	var host string
	switch atyp {
	case 0x01: // IPv4
		buf := make([]byte, 4)
		if _, err := io.ReadFull(r, buf); err != nil {
			return "", 0, err
		}
		host = net.IP(buf).String()
	case 0x03: // Domain
		lenBuf := make([]byte, 1)
		if _, err := io.ReadFull(r, lenBuf); err != nil {
			return "", 0, err
		}
		dom := make([]byte, int(lenBuf[0]))
		if _, err := io.ReadFull(r, dom); err != nil {
			return "", 0, err
		}
		host = string(dom)
	case 0x04: // IPv6
		buf := make([]byte, 16)
		if _, err := io.ReadFull(r, buf); err != nil {
			return "", 0, err
		}
		host = net.IP(buf).String()
	default:
		return "", 0, errors.New("unsupported socks5 address type")
	}

	portBuf := make([]byte, 2)
	if _, err := io.ReadFull(r, portBuf); err != nil {
		return "", 0, err
	}
	return host, int(binary.BigEndian.Uint16(portBuf)), nil
}

func (s *Server) routeTunnelStream(pc *peekConn, targetHost, host, clientAddr string, meta *connMeta) {
	if meta == nil {
		meta = s.newConnMeta(pc)
	}
	// Known local proxy/VPN cores and OS background daemons should bypass MITM,
	// gateway rules, and capture logging directly at the lowest tunnel layer.
	if shouldSilentBypassProcess(s.resolveProc(clientAddr)) {
		s.tunnelRawSilent(pc, targetHost, clientAddr, meta)
		return
	}
	// Peek first byte quickly so TLS ClientHello is detected without waiting for 4 bytes,
	// and server-speaks-first protocols don't stall for 10 seconds.
	_ = pc.SetReadDeadline(time.Now().Add(2 * time.Second))
	firstByte, err := pc.Peek(1)
	_ = pc.SetReadDeadline(time.Time{})
	if err != nil {
		if errors.Is(err, io.EOF) && len(firstByte) == 0 {
			_ = pc.Close()
			return
		}
		s.tunnelRaw(pc, targetHost, clientAddr, meta)
		return
	}

	if firstByte[0] == 0x16 {
		if !s.shouldBypassTLS(host) {
			s.serveMITMTLS(pc, targetHost, host, clientAddr, meta)
			return
		}
		s.tunnelRaw(pc, targetHost, clientAddr, meta)
		return
	}

	_ = pc.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
	appPeek, _ := pc.Peek(4)
	_ = pc.SetReadDeadline(time.Time{})
	if looksLikeHTTP(appPeek) {
		s.servePlainHTTPConn(pc, targetHost, clientAddr, meta)
		return
	}
	s.tunnelRaw(pc, targetHost, clientAddr, meta)
}

func (s *Server) handleSOCKS5UDPAssociate(pc *peekConn, clientAddr string) {
	defer pc.Close()

	var localIP net.IP
	if ta, ok := pc.LocalAddr().(*net.TCPAddr); ok && ta != nil && ta.IP != nil && !ta.IP.IsUnspecified() {
		localIP = ta.IP
	}
	if localIP == nil {
		localIP = net.IPv4(127, 0, 0, 1)
	}

	network := "udp4"
	if localIP.To4() == nil {
		network = "udp6"
	}
	udpConn, err := net.ListenUDP(network, &net.UDPAddr{IP: localIP, Port: 0})
	if err != nil {
		_, _ = pc.Write([]byte{0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}
	defer udpConn.Close()

	boundAddr := udpConn.LocalAddr().(*net.UDPAddr)
	reply := buildSOCKS5AddrReply(0x00, boundAddr.IP, boundAddr.Port)
	if _, err := pc.Write(reply); err != nil {
		return
	}

	// RFC 1928: UDP association terminates when the TCP control connection closes.
	go func() {
		buf := make([]byte, 256)
		for {
			if _, err := pc.Read(buf); err != nil {
				_ = udpConn.Close()
				return
			}
		}
	}()

	var clientTCPIP net.IP
	if ta, ok := pc.RemoteAddr().(*net.TCPAddr); ok && ta != nil {
		clientTCPIP = ta.IP
	}

	type udpFlow struct {
		rec      *model.TrafficRecord
		start    time.Time
		txBytes  int64
		rxBytes  int64
		resolved *net.UDPAddr
	}
	flows := make(map[string]*udpFlow)
	byResolved := make(map[string]*udpFlow)
	defer func() {
		for _, f := range flows {
			if f.rec == nil || s.captureMgr == nil {
				continue
			}
			f.rec.ReqBodySize = f.txBytes
			f.rec.RespBodySize = f.rxBytes
			f.rec.State = model.StateCompleted
			f.rec.Timing.TotalMs = msSince(f.start)
			f.rec.UpdatedAt = time.Now()
			s.captureMgr.Upsert(f.rec)
		}
	}()

	var clientUDPAddr *net.UDPAddr
	pkt := make([]byte, 64*1024)
	for {
		n, srcAddr, readErr := udpConn.ReadFromUDP(pkt)
		if readErr != nil {
			return
		}
		if n <= 0 {
			continue
		}

		fromClient := false
		if clientUDPAddr != nil {
			fromClient = srcAddr.IP.Equal(clientUDPAddr.IP) && srcAddr.Port == clientUDPAddr.Port
		} else if clientTCPIP == nil || srcAddr.IP.Equal(clientTCPIP) || srcAddr.IP.IsLoopback() && clientTCPIP.IsLoopback() {
			fromClient = true
			clientUDPAddr = &net.UDPAddr{IP: append(net.IP(nil), srcAddr.IP...), Port: srcAddr.Port, Zone: srcAddr.Zone}
		}

		if fromClient {
			dstHost, dstPort, hdrLen, parseErr := parseSOCKS5UDPHeader(pkt[:n])
			if parseErr != nil || hdrLen >= n {
				continue
			}
			target := net.JoinHostPort(dstHost, strconv.Itoa(dstPort))
			if blocked, _ := s.isGatewayBlocked("udp://" + target); blocked {
				continue
			}
			payload := pkt[hdrLen:n]
			flow := flows[target]
			if flow == nil {
				if len(flows) >= 256 {
					continue
				}
				dstUDP, rErr := net.ResolveUDPAddr(network, target)
				if rErr != nil {
					continue
				}
				proto := "UDP"
				scheme := "udp"
				if dstPort == 443 {
					proto = "QUIC"
				}
				var rec *model.TrafficRecord
				if s.captureMgr != nil {
					id, seq, gen := s.captureMgr.NextIDWithGen()
					now := time.Now()
					rec = &model.TrafficRecord{
						ID:            id,
						Sequence:      seq,
						ClearGen:      gen,
						Method:        "UDP",
						Scheme:        scheme,
						Host:          dstHost,
						Port:          strconv.Itoa(dstPort),
						Path:          "/",
						URL:           scheme + "://" + target,
						Protocol:      proto,
						RemoteAddr:    dstUDP.String(),
						ClientAddr:    clientAddr,
						ConnectionID:  connIDFromAddr(clientAddr),
						StatusCode:    200,
						State:         model.StateReceiving,
						MediaCategory: model.MediaUnknown,
						Timing:        model.TimingInfo{StartMs: now.UnixMilli()},
						CreatedAt:     now,
						UpdatedAt:     now,
					}
					applyAppInfo(rec, s.resolveProc(clientAddr))
					s.captureMgr.Upsert(rec)
				}
				flow = &udpFlow{rec: rec, start: time.Now(), resolved: dstUDP}
				flows[target] = flow
				byResolved[dstUDP.String()] = flow
			}
			if written, wErr := udpConn.WriteToUDP(payload, flow.resolved); wErr == nil {
				flow.txBytes += int64(written)
			}
		} else if clientUDPAddr != nil {
			hdr := buildSOCKS5UDPPacketHeader(srcAddr.IP, srcAddr.Port)
			out := make([]byte, len(hdr)+n)
			copy(out, hdr)
			copy(out[len(hdr):], pkt[:n])
			_, _ = udpConn.WriteToUDP(out, clientUDPAddr)
			if flow := byResolved[srcAddr.String()]; flow != nil {
				flow.rxBytes += int64(n)
			}
		}
	}
}

func buildSOCKS5AddrReply(rep byte, ip net.IP, port int) []byte {
	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(port))
	if ip4 := ip.To4(); ip4 != nil {
		out := make([]byte, 0, 10)
		out = append(out, 0x05, rep, 0x00, 0x01)
		out = append(out, ip4...)
		out = append(out, p[:]...)
		return out
	}
	ip6 := ip.To16()
	if ip6 == nil {
		ip6 = net.IPv6zero
	}
	out := make([]byte, 0, 22)
	out = append(out, 0x05, rep, 0x00, 0x04)
	out = append(out, ip6...)
	out = append(out, p[:]...)
	return out
}

func buildSOCKS5UDPPacketHeader(ip net.IP, port int) []byte {
	var p [2]byte
	binary.BigEndian.PutUint16(p[:], uint16(port))
	if ip4 := ip.To4(); ip4 != nil {
		out := make([]byte, 0, 10)
		out = append(out, 0x00, 0x00, 0x00, 0x01)
		out = append(out, ip4...)
		out = append(out, p[:]...)
		return out
	}
	ip6 := ip.To16()
	if ip6 == nil {
		ip6 = net.IPv6zero
	}
	out := make([]byte, 0, 22)
	out = append(out, 0x00, 0x00, 0x00, 0x04)
	out = append(out, ip6...)
	out = append(out, p[:]...)
	return out
}

func parseSOCKS5UDPHeader(pkt []byte) (host string, port int, hdrLen int, err error) {
	if len(pkt) < 4 {
		return "", 0, 0, errors.New("short socks5 udp packet")
	}
	if pkt[2] != 0x00 {
		return "", 0, 0, errors.New("socks5 udp fragmentation unsupported")
	}
	pos := 4
	switch pkt[3] {
	case 0x01:
		if len(pkt) < pos+4+2 {
			return "", 0, 0, errors.New("short socks5 udp ipv4")
		}
		host = net.IP(pkt[pos : pos+4]).String()
		pos += 4
	case 0x03:
		if len(pkt) < pos+1 {
			return "", 0, 0, errors.New("short socks5 udp domain len")
		}
		dlen := int(pkt[pos])
		pos++
		if len(pkt) < pos+dlen+2 {
			return "", 0, 0, errors.New("short socks5 udp domain")
		}
		host = string(pkt[pos : pos+dlen])
		pos += dlen
	case 0x04:
		if len(pkt) < pos+16+2 {
			return "", 0, 0, errors.New("short socks5 udp ipv6")
		}
		host = net.IP(pkt[pos : pos+16]).String()
		pos += 16
	default:
		return "", 0, 0, errors.New("unsupported socks5 udp atyp")
	}
	port = int(binary.BigEndian.Uint16(pkt[pos : pos+2]))
	pos += 2
	return host, port, pos, nil
}

func looksLikeHTTP(b []byte) bool {
	if len(b) < 3 {
		return false
	}
	s := strings.ToUpper(string(b))
	for _, prefix := range []string{"GET ", "POST", "PUT ", "HEAD", "DELE", "OPTI", "PATC", "TRAC", "PROP", "MKCO", "COPY", "MOVE", "LOCK", "UNLO"} {
		if strings.HasPrefix(s, prefix[:min(len(s), len(prefix))]) {
			return true
		}
	}
	return false
}

func isValidSOCKSHost(host string) bool {
	if host == "" || len(host) > 255 {
		return false
	}
	for i := 0; i < len(host); i++ {
		c := host[i]
		if c <= 0x20 || c == 0x7f {
			return false
		}
	}
	return true
}

func (s *Server) servePlainHTTPConn(clientConn net.Conn, targetHost, clientAddr string, meta *connMeta) {
	if meta == nil {
		meta = s.newConnMeta(clientConn)
	}
	done := make(chan struct{})
	var closeOnce sync.Once
	markDone := func() {
		closeOnce.Do(func() { close(done) })
	}

	ln := &singleConnListener{
		conn: clientConn,
		addr: clientConn.LocalAddr(),
		done: done,
	}

	srv := &http.Server{
		ReadHeaderTimeout: 30 * time.Second,
		BaseContext: func(_ net.Listener) context.Context {
			return withConnMeta(context.Background(), meta)
		},
		ConnState: func(_ net.Conn, state http.ConnState) {
			if state == http.StateClosed || state == http.StateHijacked {
				markDone()
			}
		},
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host == "" {
				r.Host = targetHost
			}
			if r.URL.Host == "" {
				r.URL.Host = r.Host
			}
			if r.URL.Scheme == "" {
				r.URL.Scheme = "http"
			}
			if clientAddr != "" {
				r.RemoteAddr = clientAddr
			}
			if shouldSilentBypassProcess(s.resolveProcWithHeaders(r.RemoteAddr, r.Header)) {
				s.forwardWithoutCapture(w, r, "http")
				return
			}
			s.handleRequest(w, r, "http")
		}),
	}
	_ = srv.Serve(ln)
	markDone()
}
