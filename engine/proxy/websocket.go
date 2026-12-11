package proxy

import (
	"bufio"
	"crypto/tls"
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/askable/askable/engine/model"
)

func isWebSocketUpgrade(r *http.Request) bool {
	if r == nil {
		return false
	}
	upgrade := strings.ToLower(r.Header.Get("Upgrade"))
	conn := strings.ToLower(r.Header.Get("Connection"))
	return upgrade == "websocket" && strings.Contains(conn, "upgrade")
}

func (s *Server) handleWebSocket(w http.ResponseWriter, r *http.Request, defaultScheme string) {
	startTime := time.Now()
	id, seq := s.captureMgr.NextID()
	appInfo := s.resolveProc(r.RemoteAddr)

	reqURL := cloneURL(r.URL)
	if reqURL.Scheme == "" {
		reqURL.Scheme = defaultScheme
	}
	if reqURL.Host == "" {
		reqURL.Host = r.Host
	}
	wsScheme := "ws"
	if reqURL.Scheme == "https" || reqURL.Scheme == "wss" {
		wsScheme = "wss"
	}
	displayURL := cloneURL(reqURL)
	displayURL.Scheme = wsScheme

	host, port := splitHostPortDefault(reqURL.Host, wsScheme)

	rec := &model.TrafficRecord{
		ID:            id,
		Sequence:      seq,
		Method:        r.Method,
		Scheme:        wsScheme,
		Host:          host,
		Port:          port,
		Path:          nonEmptyPath(reqURL.Path),
		RawQuery:      reqURL.RawQuery,
		URL:           displayURL.String(),
		Protocol:      "WebSocket",
		State:         model.StateConnecting,
		ClientAddr:    r.RemoteAddr,
		MediaCategory: model.MediaWebSocket,
		ReqHeaders:    headersToEntries(r.Header),
		Streaming:     true,
		Timing:        model.TimingInfo{StartMs: startTime.UnixMilli()},
		CreatedAt:     startTime,
		UpdatedAt:     startTime,
	}
	applyAppInfo(rec, appInfo)
	s.captureMgr.Upsert(rec)

	hj, ok := w.(http.Hijacker)
	if !ok {
		rec.State = model.StateFailed
		rec.ErrorMessage = "WebSocket hijack unsupported"
		s.captureMgr.Upsert(rec)
		http.Error(w, "hijack unsupported", http.StatusInternalServerError)
		return
	}
	clientConn, clientRW, err := hj.Hijack()
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		s.captureMgr.Upsert(rec)
		return
	}
	defer clientConn.Close()

	// Dial upstream (TLS if wss/https, plain TCP otherwise)
	dialAddr := net.JoinHostPort(host, port)
	var upstream net.Conn
	if wsScheme == "wss" {
		s.mu.RLock()
		insecure := false
		if s.transport != nil && s.transport.TLSClientConfig != nil {
			insecure = s.transport.TLSClientConfig.InsecureSkipVerify
		}
		s.mu.RUnlock()
		upstream, err = tls.DialWithDialer(&net.Dialer{Timeout: 10 * time.Second}, "tcp", dialAddr, &tls.Config{
			ServerName:         host,
			InsecureSkipVerify: insecure,
		})
	} else {
		upstream, err = net.DialTimeout("tcp", dialAddr, 10*time.Second)
	}
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		rec.Timing.TotalMs = msSince(startTime)
		s.captureMgr.Upsert(rec)
		_, _ = io.WriteString(clientConn, "HTTP/1.1 502 Bad Gateway\r\n\r\n")
		return
	}
	defer upstream.Close()
	rec.RemoteAddr = upstream.RemoteAddr().String()

	// Send original HTTP Upgrade request to upstream (ensure relative RequestURI)
	outReq := r.Clone(r.Context())
	outReq.RequestURI = ""
	outReq.URL.Scheme = ""
	outReq.URL.Host = ""
	if err := outReq.Write(upstream); err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		s.captureMgr.Upsert(rec)
		return
	}

	// Read upstream 101 Switching Protocols response
	upReader := bufio.NewReader(upstream)
	resp, err := http.ReadResponse(upReader, outReq)
	if err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		s.captureMgr.Upsert(rec)
		return
	}
	rec.StatusCode = resp.StatusCode
	rec.StatusText = resp.Status
	rec.RespHeaders = headersToEntries(resp.Header)

	if err := resp.Write(clientRW); err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		s.captureMgr.Upsert(rec)
		return
	}
	if err := clientRW.Flush(); err != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = err.Error()
		s.captureMgr.Upsert(rec)
		return
	}

	if resp.StatusCode != http.StatusSwitchingProtocols {
		rec.State = model.StateCompleted
		rec.Timing.TotalMs = msSince(startTime)
		s.captureMgr.Upsert(rec)
		return
	}

	rec.State = model.StateReceiving
	rec.Timing.TotalMs = msSince(startTime)
	s.captureMgr.Upsert(rec)

	var frameMu sync.Mutex
	var frameSeq atomic.Int64

	recordFrame := func(direction string, opcode byte, payload []byte) {
		opName := wsOpcodeName(opcode)
		text := ""
		if opcode == 0x1 || utf8.Valid(payload) {
			text = string(payload)
		}
		frame := model.WSFrame{
			Seq:         frameSeq.Add(1),
			Direction:   direction,
			Opcode:      opName,
			PayloadText: text,
			PayloadHex:  formatHexSnippet(payload),
			Size:        len(payload),
			TimestampMs: time.Now().UnixMilli(),
		}
		frameMu.Lock()
		if len(rec.WSFrames) < 500 {
			rec.WSFrames = append(rec.WSFrames, frame)
		}
		if direction == "send" {
			rec.ReqBodySize += int64(len(payload))
		} else {
			rec.RespBodySize += int64(len(payload))
		}
		rec.Timing.TotalMs = msSince(startTime)
		rec.UpdatedAt = time.Now()
		frameMu.Unlock()
		s.captureMgr.Upsert(rec)
	}

	var wg sync.WaitGroup
	wg.Add(2)

	// Client -> Upstream
	go func() {
		defer wg.Done()
		relayWSFrames(clientRW.Reader, upstream, "send", recordFrame)
		if tc, ok := upstream.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()

	// Upstream -> Client
	go func() {
		defer wg.Done()
		relayWSFrames(upReader, clientConn, "recv", recordFrame)
		if tc, ok := clientConn.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()

	wg.Wait()

	frameMu.Lock()
	rec.State = model.StateCompleted
	rec.Timing.TotalMs = msSince(startTime)
	rec.UpdatedAt = time.Now()
	frameMu.Unlock()
	s.captureMgr.Upsert(rec)
}

func wsOpcodeName(op byte) string {
	switch op {
	case 0x0:
		return "continuation"
	case 0x1:
		return "text"
	case 0x2:
		return "binary"
	case 0x8:
		return "close"
	case 0x9:
		return "ping"
	case 0xA:
		return "pong"
	default:
		return "unknown"
	}
}

// relayWSFrames reads RFC 6455 frames from src, forwards raw bytes unchanged to dst,
// and emits unmasked payloads to onFrame for capture inspection.
func relayWSFrames(src *bufio.Reader, dst io.Writer, direction string, onFrame func(string, byte, []byte)) {
	for {
		var hdr [2]byte
		if _, err := io.ReadFull(src, hdr[:]); err != nil {
			return
		}
		opcode := hdr[0] & 0x0F
		masked := (hdr[1] & 0x80) != 0
		length := uint64(hdr[1] & 0x7F)

		rawHeader := make([]byte, 0, 14)
		rawHeader = append(rawHeader, hdr[0], hdr[1])

		switch length {
		case 126:
			var ext [2]byte
			if _, err := io.ReadFull(src, ext[:]); err != nil {
				return
			}
			rawHeader = append(rawHeader, ext[:]...)
			length = uint64(binary.BigEndian.Uint16(ext[:]))
		case 127:
			var ext [8]byte
			if _, err := io.ReadFull(src, ext[:]); err != nil {
				return
			}
			rawHeader = append(rawHeader, ext[:]...)
			length = binary.BigEndian.Uint64(ext[:])
		}

		var maskKey [4]byte
		if masked {
			if _, err := io.ReadFull(src, maskKey[:]); err != nil {
				return
			}
			rawHeader = append(rawHeader, maskKey[:]...)
		}

		// Guard against absurd single-frame allocation
		if length > 32*1024*1024 {
			_, _ = dst.Write(rawHeader)
			_, _ = io.CopyN(dst, src, int64(length))
			return
		}

		payload := make([]byte, int(length))
		if length > 0 {
			if _, err := io.ReadFull(src, payload); err != nil {
				return
			}
		}

		if _, err := dst.Write(rawHeader); err != nil {
			return
		}
		if len(payload) > 0 {
			if _, err := dst.Write(payload); err != nil {
				return
			}
		}

		unmasked := payload
		if masked && len(payload) > 0 {
			unmasked = make([]byte, len(payload))
			for i := range payload {
				unmasked[i] = payload[i] ^ maskKey[i%4]
			}
		}
		onFrame(direction, opcode, unmasked)

		if opcode == 0x8 {
			// Close frame sent; keep reading until EOF or let peer finish cleanly.
			continue
		}
	}
}
