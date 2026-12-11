package proxy

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
)

func isStreamingContentType(contentType string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	return strings.Contains(ct, "text/event-stream") || strings.Contains(ct, "application/grpc")
}

func (s *Server) handleStreamingResponse(
	w http.ResponseWriter,
	resp *http.Response,
	bodyReader io.ReadCloser,
	rec *model.TrafficRecord,
	remoteIP, respProto, respCT string,
	startTime, recvStart time.Time,
) {
	stripHopByHopHeaders(resp.Header)
	for k, vals := range resp.Header {
		for _, v := range vals {
			w.Header().Add(k, v)
		}
	}

	proto := respProto
	if strings.Contains(strings.ToLower(respCT), "text/event-stream") {
		proto = "SSE"
	} else if strings.Contains(strings.ToLower(respCT), "application/grpc") {
		proto = "gRPC"
	}

	rec.RemoteAddr = remoteIP
	rec.Protocol = proto
	rec.StatusCode = resp.StatusCode
	rec.StatusText = resp.Status
	rec.ContentType = respCT
	rec.MediaCategory = model.ClassifyMediaCategory(respCT, proto, rec.Path)
	rec.RespHeaders = headersToEntries(resp.Header)
	rec.State = model.StateReceiving
	rec.Streaming = true
	rec.Timing.TotalMs = msSince(startTime)
	s.captureMgr.Upsert(rec)

	w.WriteHeader(resp.StatusCode)
	flusher, canFlush := w.(http.Flusher)
	if canFlush {
		flusher.Flush()
	}

	var captured bytes.Buffer
	const maxCapturedStream = 4 * 1024 * 1024
	buf := make([]byte, 32*1024)
	lastEmit := time.Now()
	firstChunkEmitted := false

	for {
		n, readErr := bodyReader.Read(buf)
		if n > 0 {
			chunk := buf[:n]
			if _, writeErr := w.Write(chunk); writeErr != nil {
				break
			}
			if canFlush {
				flusher.Flush()
			}
			if captured.Len() < maxCapturedStream {
				remain := maxCapturedStream - captured.Len()
				if len(chunk) > remain {
					captured.Write(chunk[:remain])
				} else {
					captured.Write(chunk)
				}
			}
			rec.RespBodySize += int64(n)
			if !firstChunkEmitted || time.Since(lastEmit) >= 120*time.Millisecond {
				data := captured.Bytes()
				rec.RespBody = append([]byte(nil), data...)
				rec.RespBodyText = string(data)
				rec.Timing.ReceiveMs = msSince(recvStart)
				rec.Timing.TotalMs = msSince(startTime)
				rec.UpdatedAt = time.Now()
				s.captureMgr.Upsert(rec)
				lastEmit = time.Now()
				firstChunkEmitted = true
			}
		}
		if readErr != nil {
			break
		}
	}

	data := captured.Bytes()
	rec.RespBody = append([]byte(nil), data...)
	rec.RespBodyText = string(data)
	rec.RespRaw = buildRawResp(proto, resp.StatusCode, resp.Status, resp.Header, string(data), false, rec.RespBodySize)
	rec.Timing.ReceiveMs = msSince(recvStart)
	rec.Timing.TotalMs = msSince(startTime)
	rec.State = model.StateCompleted
	rec.UpdatedAt = time.Now()
	s.captureMgr.Upsert(rec)
}
