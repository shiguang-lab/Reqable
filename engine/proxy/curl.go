package proxy

import (
	"fmt"
	"strings"

	"github.com/askable/askable/engine/model"
)

// GenerateCURL builds a reproducible cURL command from a captured TrafficRecord.
func GenerateCURL(rec *model.TrafficRecord) string {
	if rec == nil {
		return ""
	}
	var parts []string
	parts = append(parts, fmt.Sprintf("curl -X %s '%s'", rec.Method, escapeSingleQuotes(rec.URL)))
	for _, h := range rec.ReqHeaders {
		if h.Disabled || strings.EqualFold(h.Key, "Content-Length") {
			continue
		}
		parts = append(parts, fmt.Sprintf("  -H '%s: %s'", escapeSingleQuotes(h.Key), escapeSingleQuotes(h.Value)))
	}
	if rec.ReqBodyText != "" && !rec.ReqIsBinary {
		parts = append(parts, fmt.Sprintf("  --data-raw '%s'", escapeSingleQuotes(rec.ReqBodyText)))
	}
	return strings.Join(parts, " \\\n")
}

func escapeSingleQuotes(s string) string {
	return strings.ReplaceAll(s, "'", `'\''`)
}
