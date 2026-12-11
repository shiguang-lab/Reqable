package proxy

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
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

// dispatchListener accepts TCP connections on a single port and routes SOCKS5 connections
// away from net/http while feeding HTTP/CONNECT connections into http.Server.
type dispatchListener struct {
	inner   net.Listener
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
	go dl.acceptLoop()
	return dl
}

func (dl *dispatchListener) acceptLoop() {
	for {
		conn, err := dl.inner.Accept()
		if err != nil {
			dl.Close()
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
	if head[0] == 0x05 && dl.onSocks != nil {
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
	})
	return err
}

func (dl *dispatchListener) Addr() net.Addr {
	return dl.inner.Addr()
}

// handleSOCKS5 processes RFC 1928 SOCKS5 CONNECT requests and inspects the inner stream
// for TLS MITM interception, plain HTTP capture, or raw TCP tunneling.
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
	if reqHdr[1] != 0x01 {
		// Only CONNECT is supported (reply 0x07 command not supported)
		_, _ = pc.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	var host string
	switch reqHdr[3] {
	case 0x01: // IPv4
		buf := make([]byte, 4)
		if _, err := io.ReadFull(pc, buf); err != nil {
			_ = pc.Close()
			return
		}
		host = net.IP(buf).String()
	case 0x03: // Domain
		lenBuf := make([]byte, 1)
		if _, err := io.ReadFull(pc, lenBuf); err != nil {
			_ = pc.Close()
			return
		}
		dom := make([]byte, int(lenBuf[0]))
		if _, err := io.ReadFull(pc, dom); err != nil {
			_ = pc.Close()
			return
		}
		host = string(dom)
	case 0x04: // IPv6
		buf := make([]byte, 16)
		if _, err := io.ReadFull(pc, buf); err != nil {
			_ = pc.Close()
			return
		}
		host = net.IP(buf).String()
	default:
		_, _ = pc.Write([]byte{0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	portBuf := make([]byte, 2)
	if _, err := io.ReadFull(pc, portBuf); err != nil {
		_ = pc.Close()
		return
	}
	port := int(binary.BigEndian.Uint16(portBuf))
	targetHost := net.JoinHostPort(host, strconv.Itoa(port))
	clientAddr := ""
	if pc.RemoteAddr() != nil {
		clientAddr = pc.RemoteAddr().String()
	}

	// Gateway check before establishing SOCKS5 tunnel
	if blocked, ruleName := s.isGatewayBlocked("https://" + targetHost); blocked {
		s.recordGatewayBlock(http.MethodConnect, "socks5", host, strconv.Itoa(port), "/", "https://"+targetHost, "SOCKS5", clientAddr, ruleName)
		_, _ = pc.Write([]byte{0x05, 0x02, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		_ = pc.Close()
		return
	}

	// Reply success (0x00)
	if _, err := pc.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0}); err != nil {
		_ = pc.Close()
		return
	}

	// 3. Peek application protocol on SOCKS5 stream
	_ = pc.SetReadDeadline(time.Now().Add(10 * time.Second))
	appPeek, err := pc.Peek(4)
	_ = pc.SetReadDeadline(time.Time{})
	if err != nil {
		if !errors.Is(err, io.EOF) {
			appPeek = nil
		}
	}

	if len(appPeek) >= 1 && appPeek[0] == 0x16 && !s.shouldBypassTLS(host) {
		s.serveMITMTLS(pc, targetHost, host, clientAddr)
		return
	}
	if looksLikeHTTP(appPeek) {
		s.servePlainHTTPConn(pc, targetHost, clientAddr)
		return
	}
	s.tunnelRaw(pc, targetHost, clientAddr)
}

func looksLikeHTTP(b []byte) bool {
	if len(b) < 3 {
		return false
	}
	s := strings.ToUpper(string(b))
	for _, prefix := range []string{"GET ", "POST", "PUT ", "HEAD", "DELE", "OPTI", "PATC"} {
		if strings.HasPrefix(s, prefix[:min(len(s), len(prefix))]) {
			return true
		}
	}
	return false
}

func (s *Server) servePlainHTTPConn(clientConn net.Conn, targetHost, clientAddr string) {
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
			s.handleRequest(w, r, "http")
		}),
	}
	_ = srv.Serve(ln)
	markDone()
	_ = fmt.Sprintf("") // keep fmt cleanly used if needed
}
