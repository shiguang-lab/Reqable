package proxy

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
)

const largeResponseStreamThreshold int64 = 2 * 1024 * 1024

func isStreamingContentType(contentType string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	return strings.Contains(ct, "text/event-stream") || strings.Contains(ct, "application/grpc")
}

func isLargeOrBinaryStream(resp *http.Response, respCT string) bool {
	if resp == nil {
		return false
	}
	if resp.ContentLength >= largeResponseStreamThreshold {
		return true
	}
	if resp.ContentLength < 0 {
		ct := strings.ToLower(strings.TrimSpace(respCT))
		return strings.HasPrefix(ct, "application/octet-stream") ||
			strings.HasPrefix(ct, "video/") ||
			strings.HasPrefix(ct, "audio/")
	}
	return false
}

func hasResponseRewriteRule(eng *rules.RewriteEngine, req *http.Request) bool {
	if eng == nil || req == nil || req.URL == nil {
		return false
	}
	cfg := eng.GetConfig()
	if !cfg.GlobalEnabled {
		return false
	}
	u := req.URL.String()
	for _, r := range cfg.Rules {
		if !r.IsEnabled || r.Action.Type != model.RewriteModifyResponse {
			continue
		}
		if r.Method != "" && !strings.EqualFold(r.Method, req.Method) {
			continue
		}
		if rules.MatchURL(r.URL, u, r.Wildcard) {
			return true
		}
	}
	return false
}

func hasResponseScriptRule(cfg model.InterceptionConfig, req *http.Request) bool {
	if !cfg.ScriptEnabled || len(cfg.ScriptRules) == 0 || req == nil || req.URL == nil {
		return false
	}
	target := req.URL.String()
	for _, rule := range cfg.ScriptRules {
		if !rule.Enabled || !rule.OnResponse || strings.TrimSpace(rule.Code) == "" {
			continue
		}
		if model.NormalizeScriptMode(rule.Mode) == model.ScriptModeOnDemand {
			continue
		}
		if rule.Method != "" && !strings.EqualFold(rule.Method, "*") && !strings.EqualFold(rule.Method, "ANY") {
			if !strings.EqualFold(rule.Method, req.Method) {
				continue
			}
		}
		if rules.MatchURL(rule.URL, target, rule.Wildcard) {
			return true
		}
	}
	return false
}

func (s *Server) shouldStreamResponse(req *http.Request, resp *http.Response, respCT string, icCfg model.InterceptionConfig) bool {
	if isStreamingContentType(respCT) {
		return true
	}
	if !isLargeOrBinaryStream(resp, respCT) {
		return false
	}
	if s.intercept != nil {
		if _, matched := s.intercept.matchBreakpoint("response", req.Method, req.URL.String()); matched {
			return false
		}
	}
	if hasResponseRewriteRule(s.rewriteEng, req) {
		return false
	}
	if hasResponseScriptRule(icCfg, req) {
		return false
	}
	return true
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
	const maxCapturedStream = 512 * 1024
	buf := make([]byte, 32*1024)
	lastEmit := time.Now()
	firstChunkEmitted := false
	isTextStream := isStreamingContentType(respCT)
	var streamErr error

	for {
		n, readErr := bodyReader.Read(buf)
		if n > 0 {
			chunk := buf[:n]
			if _, writeErr := w.Write(chunk); writeErr != nil {
				streamErr = writeErr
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
			if !firstChunkEmitted || time.Since(lastEmit) >= 150*time.Millisecond {
				if isTextStream {
					rec.RespBodyText = captured.String()
				}
				rec.Timing.ReceiveMs = msSince(recvStart)
				rec.Timing.TotalMs = msSince(startTime)
				rec.UpdatedAt = time.Now()
				s.captureMgr.Upsert(rec)
				lastEmit = time.Now()
				firstChunkEmitted = true
			}
		}
		if readErr != nil {
			if readErr != io.EOF {
				streamErr = readErr
			}
			break
		}
	}

	respEnd := time.Now()
	rec.RespBody = nil
	if isTextStream {
		rec.RespBodyText = captured.String()
	} else if captured.Len() > 0 {
		rt, rh, rb := decodeBodyWithTurbo(captured.Bytes(), resp.Header.Get("Content-Encoding"), respCT, false)
		rec.RespBodyText = rt
		rec.RespBodyHex = rh
		rec.RespIsBinary = rb
	}
	rec.Timing.RespEndUs = respEnd.UnixMicro()
	rec.Timing.ReceiveMs = float64(respEnd.Sub(recvStart).Microseconds()) / 1000.0
	rec.Timing.TotalMs = msSince(startTime)
	if streamErr != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = streamErr.Error()
	} else {
		rec.State = model.StateCompleted
	}
	rec.UpdatedAt = respEnd
	s.captureMgr.Upsert(rec)
}
