package privacy

import (
	"encoding/hex"
	"encoding/json"
	"net/url"
	"strings"
)

// Placeholder replaces a masked secret in API and MCP exports.
const Placeholder = "******"

var sensitiveHeaders = map[string]struct{}{
	"authorization":       {},
	"proxy-authorization": {},
	"cookie":              {},
	"set-cookie":          {},
	"x-api-key":           {},
	"api-key":             {},
	"apikey":              {},
	"x-auth-token":        {},
	"x-access-token":      {},
}

var sensitiveFields = map[string]struct{}{
	"authorization":       {},
	"proxy-authorization": {},
	"cookie":              {},
	"set-cookie":          {},
	"password":            {},
	"passwd":              {},
	"pass":                {},
	"token":               {},
	"access_token":        {},
	"refresh_token":       {},
	"id_token":            {},
	"accesstoken":         {},
	"refreshtoken":        {},
	"secret":              {},
	"client_secret":       {},
	"clientsecret":        {},
	"api_key":             {},
	"apikey":              {},
	"authpass":            {},
	"authtoken":           {},
	"authvalue":           {},
	"digestpass":          {},
	"session_id":          {},
	"sessionid":           {},
	"sid":                 {},
	"private_key":         {},
	"privatekey":          {},
	"access_key":          {},
	"accesskey":           {},
	"jwt":                 {},
}

var bodyKeys = map[string]struct{}{
	"reqbodytext":  {},
	"respbodytext": {},
	"body":         {},
	"bodytext":     {},
	"payloadtext":  {},
	"payload":      {},
}

var urlKeys = map[string]struct{}{
	"url":         {},
	"redirecturl": {},
	"excludeurl":  {},
}

var rawKeys = map[string]struct{}{
	"reqraw":  {},
	"respraw": {},
}

// MaskExport returns a JSON-shaped copy of v with secrets replaced.
// The input value is left unchanged.
func MaskExport(v any) any {
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var decoded any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return v
	}
	maskValue("", decoded)
	return decoded
}

// MaskCURL masks secrets inside a generated cURL command.
func MaskCURL(command string) string {
	if strings.TrimSpace(command) == "" {
		return command
	}
	lines := strings.Split(command, "\n")
	for i, line := range lines {
		lines[i] = maskCURLLine(line)
	}
	return strings.Join(lines, "\n")
}

func maskValue(key string, v any) {
	switch val := v.(type) {
	case map[string]any:
		maskObject(val)
	case []any:
		for i, item := range val {
			if text, ok := item.(string); ok && strings.EqualFold(key, "messages") {
				val[i] = MaskBody(text)
				continue
			}
			maskValue(key, item)
		}
	}
}

func maskObject(obj map[string]any) {
	if key, ok := obj["key"].(string); ok {
		if _, hasValue := obj["value"]; hasValue && sensitiveName(key) {
			obj["value"] = maskCredential(key, stringify(obj["value"]))
		}
	}
	if name, ok := obj["name"].(string); ok {
		if _, hasValue := obj["value"]; hasValue && sensitiveName(name) {
			obj["value"] = maskCredential(name, stringify(obj["value"]))
		}
	}
	changedBodies := map[string]string{}
	for key, value := range obj {
		lower := strings.ToLower(key)
		if sensitiveField(key) {
			obj[key] = maskSensitiveField(key, value)
			continue
		}
		if _, ok := urlKeys[lower]; ok {
			if text, ok := value.(string); ok {
				obj[key] = MaskURL(text)
			}
			continue
		}
		if _, ok := rawKeys[lower]; ok {
			if text, ok := value.(string); ok {
				obj[key] = MaskRawHTTP(text)
			}
			continue
		}
		if _, ok := bodyKeys[lower]; ok {
			if text, ok := value.(string); ok {
				masked := MaskBody(text)
				obj[key] = masked
				if masked != text {
					changedBodies[lower] = masked
				}
			}
			continue
		}
		maskValue(key, value)
	}
	syncBodyHex(obj, changedBodies)
}

func maskSensitiveField(key string, value any) any {
	switch typed := value.(type) {
	case string:
		if strings.EqualFold(key, "authorization") || strings.EqualFold(key, "proxy-authorization") {
			return maskCredential(key, typed)
		}
		if typed == "" {
			return typed
		}
		return Placeholder
	default:
		maskValue(key, value)
		return value
	}
}

func syncBodyHex(obj map[string]any, changed map[string]string) {
	pairs := [][2]string{
		{"reqbodytext", "reqBodyHex"},
		{"respbodytext", "respBodyHex"},
		{"bodytext", "bodyHex"},
		{"payloadtext", "payloadHex"},
	}
	for _, pair := range pairs {
		text, ok := changed[pair[0]]
		if !ok {
			continue
		}
		hexKey := pair[1]
		if _, exists := obj[hexKey]; !exists {
			// Preserve the original key spelling when present.
			for key := range obj {
				if strings.EqualFold(key, hexKey) {
					hexKey = key
					break
				}
			}
		}
		if _, exists := obj[hexKey]; exists {
			obj[hexKey] = hex.EncodeToString([]byte(text))
		}
	}
}

// MaskURL replaces sensitive query values and URL passwords.
func MaskURL(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme == "" {
		return raw
	}
	if parsed.User != nil {
		if _, hasPassword := parsed.User.Password(); hasPassword {
			parsed.User = url.UserPassword(parsed.User.Username(), Placeholder)
		}
	}
	query := parsed.Query()
	changed := false
	for key, values := range query {
		if !sensitiveName(key) {
			continue
		}
		for i := range values {
			if values[i] != "" {
				values[i] = Placeholder
			}
		}
		query[key] = values
		changed = true
	}
	if changed {
		parsed.RawQuery = query.Encode()
	}
	return parsed.String()
}

// MaskBody masks secret fields in JSON or form bodies. Other bodies are unchanged.
func MaskBody(body string) string {
	trimmed := strings.TrimSpace(body)
	if trimmed == "" {
		return body
	}
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		var decoded any
		if json.Unmarshal([]byte(trimmed), &decoded) == nil {
			maskValue("", decoded)
			encoded, err := json.Marshal(decoded)
			if err == nil {
				return string(encoded)
			}
		}
	}
	if strings.Contains(trimmed, "=") && !strings.ContainsAny(trimmed, "\r\n") && (strings.Contains(trimmed, "&") || !strings.Contains(trimmed, " ")) {
		values, err := url.ParseQuery(trimmed)
		if err == nil && len(values) > 0 {
			changed := false
			for key, items := range values {
				if !sensitiveName(key) {
					continue
				}
				for i := range items {
					if items[i] != "" {
						items[i] = Placeholder
					}
				}
				values[key] = items
				changed = true
			}
			if changed {
				return values.Encode()
			}
		}
	}
	return body
}

// MaskRawHTTP masks sensitive headers, URL query values, and JSON or form bodies.
func MaskRawHTTP(raw string) string {
	if raw == "" {
		return raw
	}
	sep := "\r\n\r\n"
	head, body, found := strings.Cut(raw, sep)
	if !found {
		sep = "\n\n"
		head, body, found = strings.Cut(raw, sep)
	}
	lines := strings.Split(head, "\n")
	for i, line := range lines {
		line = strings.TrimSuffix(line, "\r")
		if i == 0 {
			lines[i] = maskRequestLine(line)
			continue
		}
		name, value, ok := strings.Cut(line, ":")
		if !ok {
			lines[i] = line
			continue
		}
		if sensitiveHeader(name) {
			lines[i] = name + ": " + maskCredential(name, strings.TrimSpace(value))
			continue
		}
		lines[i] = line
	}
	maskedHead := strings.Join(lines, "\n")
	if !found {
		return maskedHead
	}
	return maskedHead + sep + MaskBody(body)
}

func maskRequestLine(line string) string {
	parts := strings.Fields(line)
	if len(parts) < 2 {
		return line
	}
	// Request line: METHOD URL HTTP/1.1. Status line starts with HTTP/.
	if strings.HasPrefix(parts[0], "HTTP/") {
		return line
	}
	parts[1] = MaskURL(parts[1])
	return strings.Join(parts, " ")
}

func maskCURLLine(line string) string {
	trimmed := strings.TrimSpace(line)
	trimmed = strings.TrimSuffix(trimmed, "\\")
	trimmed = strings.TrimSpace(trimmed)
	if strings.HasPrefix(trimmed, "curl ") {
		return maskCURLTarget(line)
	}
	if strings.HasPrefix(trimmed, "-H ") || strings.HasPrefix(trimmed, "--header ") {
		return maskCURLHeader(line)
	}
	if strings.Contains(trimmed, "--data-raw ") || strings.Contains(trimmed, "--data ") || strings.HasPrefix(trimmed, "-d ") {
		return maskCURLBody(line)
	}
	if strings.HasPrefix(trimmed, "'http://") || strings.HasPrefix(trimmed, "'https://") || strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		return maskCURLTarget(line)
	}
	return line
}

func maskCURLTarget(line string) string {
	start := strings.Index(line, "http://")
	if start < 0 {
		start = strings.Index(line, "https://")
	}
	if start < 0 {
		return line
	}
	end := start
	for end < len(line) && line[end] != '\'' && line[end] != '"' && line[end] != ' ' {
		end++
	}
	return line[:start] + MaskURL(line[start:end]) + line[end:]
}

func maskCURLHeader(line string) string {
	start := strings.Index(line, "'")
	quote := byte('\'')
	if start < 0 {
		start = strings.Index(line, "\"")
		quote = '"'
	}
	if start < 0 {
		return line
	}
	end := strings.LastIndex(line, string(quote))
	if end <= start {
		return line
	}
	header := line[start+1 : end]
	name, value, ok := strings.Cut(header, ":")
	if !ok || !sensitiveHeader(name) {
		return line
	}
	return line[:start+1] + name + ": " + maskCredential(name, strings.TrimSpace(value)) + line[end:]
}

func maskCURLBody(line string) string {
	marker := "--data-raw "
	idx := strings.Index(line, marker)
	if idx < 0 {
		marker = "--data "
		idx = strings.Index(line, marker)
	}
	if idx < 0 {
		marker = "-d "
		idx = strings.Index(line, marker)
	}
	if idx < 0 {
		return line
	}
	rest := line[idx+len(marker):]
	if len(rest) < 2 {
		return line
	}
	quote := rest[0]
	if quote != '\'' && quote != '"' {
		return line
	}
	end := strings.LastIndex(rest, string(quote))
	if end <= 0 {
		return line
	}
	body := rest[1:end]
	return line[:idx+len(marker)] + string(quote) + MaskBody(body) + rest[end:]
}

func maskCredential(name, value string) string {
	if value == "" {
		return value
	}
	if strings.EqualFold(strings.TrimSpace(name), "authorization") || strings.EqualFold(strings.TrimSpace(name), "proxy-authorization") {
		scheme, rest, ok := strings.Cut(strings.TrimSpace(value), " ")
		if ok && rest != "" {
			return scheme + " " + Placeholder
		}
	}
	return Placeholder
}

func sensitiveHeader(name string) bool {
	_, ok := sensitiveHeaders[strings.ToLower(strings.TrimSpace(name))]
	return ok
}

func sensitiveName(name string) bool {
	return sensitiveHeader(name) || sensitiveField(name)
}

func sensitiveField(name string) bool {
	normalized := strings.ToLower(strings.TrimSpace(name))
	normalized = strings.ReplaceAll(normalized, "-", "_")
	if _, ok := sensitiveFields[normalized]; ok {
		return true
	}
	compact := strings.ReplaceAll(normalized, "_", "")
	if _, ok := sensitiveFields[compact]; ok {
		return true
	}
	for _, suffix := range []string{"token", "secret", "password", "passwd", "apikey"} {
		if strings.HasSuffix(compact, suffix) {
			return true
		}
	}
	return false
}

func stringify(v any) string {
	text, _ := v.(string)
	return text
}
