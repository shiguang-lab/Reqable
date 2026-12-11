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
	"github.com/klauspost/compress/zstd"
)

const maxInspectTextBytes = 2 * 1024 * 1024 // 2 MB cap for UI text/hex preview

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
	if len(hexSample) > 64*1024 {
		hexSample = hexSample[:64*1024]
	}
	hexDump = hex.Dump(hexSample)

	if isLikelyBinary(sample, contentType) {
		return "", hexDump, true
	}
	return string(sample), hexDump, false
}

func decompressBody(raw []byte, encoding string) []byte {
	enc := strings.ToLower(strings.TrimSpace(encoding))
	switch enc {
	case "", "identity":
		return raw
	case "gzip":
		r, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return raw
		}
		defer r.Close()
		out, err := io.ReadAll(io.LimitReader(r, maxInspectTextBytes*2))
		if err != nil {
			return raw
		}
		return out
	case "deflate":
		r := flate.NewReader(bytes.NewReader(raw))
		defer r.Close()
		out, err := io.ReadAll(io.LimitReader(r, maxInspectTextBytes*2))
		if err != nil {
			return raw
		}
		return out
	case "br":
		r := brotli.NewReader(bytes.NewReader(raw))
		out, err := io.ReadAll(io.LimitReader(r, maxInspectTextBytes*2))
		if err != nil {
			return raw
		}
		return out
	case "zstd":
		r, err := zstd.NewReader(bytes.NewReader(raw))
		if err != nil {
			return raw
		}
		defer r.Close()
		out, err := io.ReadAll(io.LimitReader(r, maxInspectTextBytes*2))
		if err != nil {
			return raw
		}
		return out
	default:
		return raw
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
