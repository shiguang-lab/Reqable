package proxy

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"encoding/hex"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"

	"github.com/andybalholm/brotli"
	"github.com/askable/askable/engine/model"
	"github.com/klauspost/compress/zstd"
)

const (
	maxInspectTextBytes = 512 * 1024      // 512 KB cap for UI text preview
	maxStoredReqBody    = 2 * 1024 * 1024 // 2 MB cap for retained replay request body
)

// BoundedReqBody returns a bounded copy/slice of raw request bytes for replay retention.
func BoundedReqBody(raw []byte) []byte {
	if len(raw) == 0 {
		return nil
	}
	if len(raw) > maxStoredReqBody {
		return raw[:maxStoredReqBody]
	}
	return raw
}

// DecodeBodyForInspect decompresses Content-Encoding (gzip/deflate/br/zstd) and returns
// a human-readable string (if textual) or hex dump, plus an isBinary flag.
func DecodeBodyForInspect(raw []byte, contentEncoding, contentType string) (text string, hexDump string, isBinary bool) {
	if len(raw) == 0 {
		return "", "", false
	}

	decoded := decompressBody(raw, contentEncoding)
	sample := decoded
	if len(sample) > maxInspectTextBytes {
		sample = sample[:maxInspectTextBytes]
	}

	hexSample := sample
	if len(hexSample) > 32*1024 {
		hexSample = hexSample[:32*1024]
	}
	hexDump = hex.Dump(hexSample)

	if isLikelyBinary(sample, contentType) {
		return "", hexDump, true
	}
	return string(sample), hexDump, false
}

func decompressBody(raw []byte, encoding string) []byte {
	out, _ := decompressBodyWithLimit(raw, encoding, maxInspectTextBytes*2)
	return out
}

func decompressBodyFull(raw []byte, encoding string) ([]byte, bool) {
	return decompressBodyWithLimit(raw, encoding, maxProxyBodyBytes)
}

func decompressBodyWithLimit(raw []byte, encoding string, maxBytes int64) ([]byte, bool) {
	enc := strings.ToLower(strings.TrimSpace(encoding))
	if enc == "" || enc == "identity" {
		return raw, true
	}
	parts := strings.Split(enc, ",")
	cur := raw
	// Apply encodings in reverse order (last applied encoding is decoded first).
	for i := len(parts) - 1; i >= 0; i-- {
		single := strings.TrimSpace(parts[i])
		if single == "" || single == "identity" {
			continue
		}
		next, ok := decompressSingleWithLimit(cur, single, maxBytes)
		if !ok {
			return raw, false
		}
		cur = next
	}
	return cur, true
}

func decompressSingleWithLimit(raw []byte, enc string, maxBytes int64) ([]byte, bool) {
	readAll := func(r io.Reader) ([]byte, bool) {
		out, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
		if err != nil || int64(len(out)) > maxBytes {
			return nil, false
		}
		return out, true
	}
	switch enc {
	case "gzip":
		r, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return raw, false
		}
		defer r.Close()
		return readAll(r)
	case "deflate":
		r := flate.NewReader(bytes.NewReader(raw))
		defer r.Close()
		return readAll(r)
	case "br":
		return readAll(brotli.NewReader(bytes.NewReader(raw)))
	case "zstd":
		r, err := zstd.NewReader(bytes.NewReader(raw))
		if err != nil {
			return raw, false
		}
		defer r.Close()
		return readAll(r)
	default:
		return raw, false
	}
}

func isLikelyBinary(data []byte, contentType string) bool {
	ct := strings.ToLower(contentType)
	if strings.HasPrefix(ct, "image/") || strings.HasPrefix(ct, "audio/") ||
		strings.HasPrefix(ct, "video/") || strings.Contains(ct, "octet-stream") ||
		strings.Contains(ct, "protobuf") || strings.Contains(ct, "pdf") ||
		strings.Contains(ct, "zip") {
		if !strings.Contains(ct, "svg") {
			return true
		}
	}
	if !utf8.Valid(data) {
		return true
	}
	checkLen := len(data)
	if checkLen > 4096 {
		checkLen = 4096
	}
	for i := 0; i < checkLen; i++ {
		b := data[i]
		if b == 0 {
			return true
		}
		if b < 0x20 && b != '\n' && b != '\r' && b != '\t' {
			return true
		}
	}
	return false
}

// FormatRawHTTP builds a human-readable raw HTTP request or response representation.
func FormatRawHTTP(startLine string, headers [][2]string, bodyText string, isBinary bool, bodySize int64) string {
	var b strings.Builder
	b.WriteString(startLine)
	b.WriteString("\r\n")
	for _, h := range headers {
		b.WriteString(h[0])
		b.WriteString(": ")
		b.WriteString(h[1])
		b.WriteString("\r\n")
	}
	b.WriteString("\r\n")
	if isBinary {
		b.WriteString(fmt.Sprintf("<Binary Payload: %d bytes>", bodySize))
	} else {
		b.WriteString(bodyText)
	}
	return b.String()
}

// BuildRecordRawReq formats the raw HTTP request on demand from a stored TrafficRecord.
func BuildRecordRawReq(rec *model.TrafficRecord) string {
	if rec == nil {
		return ""
	}
	target := rec.Path
	if target == "" {
		target = "/"
	}
	if rec.RawQuery != "" {
		target += "?" + rec.RawQuery
	}
	proto := rec.Protocol
	if proto == "" {
		proto = "HTTP/1.1"
	}
	pairs := make([][2]string, 0, len(rec.ReqHeaders)+1)
	hasHost := false
	for _, h := range rec.ReqHeaders {
		if h.Disabled {
			continue
		}
		if strings.EqualFold(h.Key, "Host") {
			hasHost = true
		}
		pairs = append(pairs, [2]string{h.Key, h.Value})
	}
	if !hasHost && rec.Host != "" {
		pairs = append([][2]string{{"Host", rec.Host}}, pairs...)
	}
	return FormatRawHTTP(fmt.Sprintf("%s %s %s", rec.Method, target, proto), pairs, rec.ReqBodyText, rec.ReqIsBinary, rec.ReqBodySize)
}

// BuildRecordRawResp formats the raw HTTP response on demand from a stored TrafficRecord.
func BuildRecordRawResp(rec *model.TrafficRecord) string {
	if rec == nil || (rec.StatusCode == 0 && len(rec.RespHeaders) == 0 && rec.RespBodySize == 0 && rec.RespBodyText == "") {
		return ""
	}
	proto := rec.Protocol
	if proto == "" {
		proto = "HTTP/1.1"
	}
	status := strings.TrimSpace(rec.StatusText)
	if status == "" && rec.StatusCode > 0 {
		status = fmt.Sprintf("%d", rec.StatusCode)
	} else if rec.StatusCode > 0 && !strings.HasPrefix(status, fmt.Sprintf("%d", rec.StatusCode)) {
		status = fmt.Sprintf("%d %s", rec.StatusCode, status)
	}
	pairs := make([][2]string, 0, len(rec.RespHeaders))
	for _, h := range rec.RespHeaders {
		if h.Disabled {
			continue
		}
		pairs = append(pairs, [2]string{h.Key, h.Value})
	}
	return FormatRawHTTP(fmt.Sprintf("%s %s", proto, status), pairs, rec.RespBodyText, rec.RespIsBinary, rec.RespBodySize)
}
