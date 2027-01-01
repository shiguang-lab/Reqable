package rules

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/askable/askable/engine/model"
)

// pythonExecutable is the interpreter used by ApplyScripts (set via SetPythonExecutable).
var (
	pythonMu         sync.RWMutex
	pythonExecutable = "python3"
)

// SetPythonExecutable configures which Python binary runs script rules.
func SetPythonExecutable(path string) {
	path = strings.TrimSpace(path)
	if path != "" {
		pythonMu.Lock()
		pythonExecutable = path
		pythonMu.Unlock()
	}
}

// ResolvePythonExecutable returns a usable Python binary path.
func ResolvePythonExecutable() string {
	pythonMu.RLock()
	configured := pythonExecutable
	pythonMu.RUnlock()
	candidates := []string{configured, "python3", "python"}
	seen := map[string]bool{}
	for _, c := range candidates {
		c = strings.TrimSpace(c)
		if c == "" || seen[c] {
			continue
		}
		seen[c] = true
		if p, err := exec.LookPath(c); err == nil && p != "" {
			return p
		}
	}
	return configured
}

// ScriptShortCircuit represents an immediate synthetic HTTP response produced by a script.
type ScriptShortCircuit struct {
	StatusCode int
	Headers    http.Header
	Body       []byte
}

// ScriptExecResult holds the outcome of running matching script rules on a request or response.
type ScriptExecResult struct {
	Body         []byte
	WireModified bool
	MatchedRules []model.MatchedRuleRef
	Decoded      *model.DecodedPayload
	ShortCircuit *ScriptShortCircuit
	Logs         []model.ScriptLogEntry
}

type scriptDisplayContext struct {
	Applied         bool              `json:"applied,omitempty"`
	Label           string            `json:"label,omitempty"`
	Queries         map[string]string `json:"queries,omitempty"`
	Headers         map[string]string `json:"headers,omitempty"`
	BodyText        string            `json:"bodyText,omitempty"`
	BodyBytesBase64 string            `json:"bodyBytesBase64,omitempty"`
	ContentType     string            `json:"contentType,omitempty"`
	Metadata        map[string]string `json:"metadata,omitempty"`
}

type scriptShortCircuitWire struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers,omitempty"`
	Body    string            `json:"body,omitempty"` // base64
}

type scriptContext struct {
	Stage        string                  `json:"stage"`
	Mode         string                  `json:"mode,omitempty"`
	Method       string                  `json:"method,omitempty"`
	URL          string                  `json:"url,omitempty"`
	Status       int                     `json:"status,omitempty"`
	Queries      map[string]string       `json:"queries,omitempty"`
	Headers      map[string]string       `json:"headers"`
	Body         string                  `json:"body"` // base64
	BodyModified bool                    `json:"bodyModified,omitempty"`
	Store        map[string]any          `json:"store,omitempty"`
	StoreOps     []ScriptStoreOp         `json:"storeOps,omitempty"`
	Display      *scriptDisplayContext   `json:"display,omitempty"`
	ShortCircuit *scriptShortCircuitWire `json:"shortCircuit,omitempty"`
}

// ApplyScripts runs enabled Python scripts against a request or response.
// Scripts receive a JSON context on stdin and may mutate it directly or define handle(ctx) / onRequest / onResponse.
func ApplyScripts(stage string, req *http.Request, resp *http.Response, body []byte, cfg model.InterceptionConfig) ([]byte, []string) {
	res := ApplyScriptsDetailed(stage, req, resp, body, cfg)
	names := make([]string, 0, len(res.MatchedRules))
	for _, mr := range res.MatchedRules {
		names = append(names, mr.RuleName)
	}
	return res.Body, names
}

// ApplyScriptsDetailed runs all enabled live script rules for stage ("request" or "response")
// and returns separate wire, decoded display, short-circuit, and console log outcomes.
func ApplyScriptsDetailed(stage string, req *http.Request, resp *http.Response, body []byte, cfg model.InterceptionConfig) ScriptExecResult {
	res := ScriptExecResult{Body: body}
	if !cfg.ScriptEnabled || len(cfg.ScriptRules) == 0 || req == nil || req.URL == nil {
		return res
	}
	target := req.URL.String()
	out := body

	for _, rule := range cfg.ScriptRules {
		if !rule.Enabled || strings.TrimSpace(rule.Code) == "" {
			continue
		}
		mode := model.NormalizeScriptMode(rule.Mode)
		if mode == model.ScriptModeOnDemand {
			continue
		}
		if (stage == "request" && !rule.OnRequest) || (stage == "response" && !rule.OnResponse) {
			continue
		}
		if rule.Method != "" && !strings.EqualFold(rule.Method, "*") && !strings.EqualFold(rule.Method, "ANY") {
			if !strings.EqualFold(rule.Method, req.Method) {
				continue
			}
		}
		if !MatchURL(rule.URL, target, rule.Wildcard) {
			continue
		}

		hdrs := http.Header{}
		statusCode := 0
		if stage == "request" {
			hdrs = req.Header
		} else if resp != nil {
			hdrs = resp.Header
			statusCode = resp.StatusCode
		}

		single, err := executeRule(rule, stage, req.Method, target, hdrs, out, statusCode, mode == model.ScriptModeInspect, DefaultScriptKVStore())
		if len(single.Logs) > 0 {
			res.Logs = append(res.Logs, single.Logs...)
		}
		if err != nil {
			log.Printf("[script] rule %q (%s) failed: %v", rule.Name, stage, err)
			continue
		}

		if single.Decoded != nil {
			res.Decoded = single.Decoded
		}

		summary := "Script"
		if mode == model.ScriptModeInspect {
			summary = "Script (Inspect)"
		} else if mode == model.ScriptModeMitmCodec {
			if single.ShortCircuit != nil {
				summary = "Script (Short-Circuit)"
			} else if single.Decoded != nil && single.WireModified {
				summary = "Script (Dual-Track)"
			} else if single.Decoded != nil {
				summary = "Script (Inspect)"
			}
		}

		res.MatchedRules = append(res.MatchedRules, model.MatchedRuleRef{
			RuleID:   rule.ID,
			RuleName: rule.Name,
			Stage:    stage,
			Summary:  summary,
		})

		if mode != model.ScriptModeInspect && single.ShortCircuit != nil {
			res.ShortCircuit = single.ShortCircuit
			res.WireModified = true
			return res
		}

		if mode != model.ScriptModeInspect && single.WireModified {
			out = single.Body
			res.WireModified = true
			applyScriptHeaders(single.wireHeaders, stage, req, resp)
			if stage == "request" {
				if single.wireMethod != "" {
					req.Method = strings.ToUpper(single.wireMethod)
				}
				if single.wireURL != "" {
					if parsed, pErr := url.Parse(single.wireURL); pErr == nil && parsed.Host != "" {
						req.URL = parsed
						req.Host = parsed.Host
						target = parsed.String()
					}
				}
			} else if resp != nil && single.wireStatus >= 100 && single.wireStatus <= 599 {
				resp.StatusCode = single.wireStatus
				resp.Status = fmt.Sprintf("%d %s", single.wireStatus, http.StatusText(single.wireStatus))
			}
		}
	}

	res.Body = out
	return res
}

type singleExecResult struct {
	Body         []byte
	WireModified bool
	Decoded      *model.DecodedPayload
	ShortCircuit *ScriptShortCircuit
	Logs         []model.ScriptLogEntry
	wireMethod   string
	wireURL      string
	wireStatus   int
	wireHeaders  map[string]string
}

// RunRuleOnSnapshot executes a single script rule against captured request/response metadata
// without modifying any live proxy state. Used for on-demand decoding and script dry-runs.
func RunRuleOnSnapshot(
	rule model.ScriptRule,
	stage string,
	method string,
	rawURL string,
	headers http.Header,
	body []byte,
	statusCode int,
	forceReadOnly bool,
) (ScriptExecResult, error) {
	single, err := executeRule(rule, stage, method, rawURL, headers, body, statusCode, forceReadOnly, DefaultScriptKVStore())
	res := ScriptExecResult{
		Body:         single.Body,
		WireModified: single.WireModified,
		Decoded:      single.Decoded,
		ShortCircuit: single.ShortCircuit,
		Logs:         single.Logs,
	}
	if err == nil {
		summary := "Script (On-Demand)"
		if !forceReadOnly && single.ShortCircuit != nil {
			summary = "Script (Short-Circuit)"
		} else if single.Decoded != nil {
			summary = "Script (Inspect)"
		}
		res.MatchedRules = []model.MatchedRuleRef{{
			RuleID:   rule.ID,
			RuleName: rule.Name,
			Stage:    stage,
			Summary:  summary,
		}}
	}
	return res, err
}

func executeRule(
	rule model.ScriptRule,
	stage string,
	method string,
	rawURL string,
	headers http.Header,
	body []byte,
	statusCode int,
	readOnly bool,
	kv *ScriptKVStore,
) (singleExecResult, error) {
	mode := model.NormalizeScriptMode(rule.Mode)
	if readOnly {
		mode = model.ScriptModeInspect
	}
	ctx := scriptContext{
		Stage:   stage,
		Mode:    string(mode),
		Method:  method,
		URL:     rawURL,
		Status:  statusCode,
		Queries: parseURLQueryMap(rawURL),
		Headers: map[string]string{},
		Body:    base64.StdEncoding.EncodeToString(body),
		Store:   kv.Snapshot(),
	}
	for k, vals := range headers {
		if len(vals) > 0 {
			ctx.Headers[k] = vals[0]
		}
	}

	next, rawLogs, err := runPythonScript(rule.Code, ctx)
	nowMs := time.Now().UnixMilli()
	var logEntries []model.ScriptLogEntry
	for _, msg := range rawLogs {
		msg = strings.TrimSpace(msg)
		if msg == "" {
			continue
		}
		logEntries = append(logEntries, model.ScriptLogEntry{
			RuleID:      rule.ID,
			RuleName:    rule.Name,
			Stage:       stage,
			Level:       "info",
			Message:     msg,
			TimestampMs: nowMs,
		})
	}
	if err != nil {
		logEntries = append(logEntries, model.ScriptLogEntry{
			RuleID:      rule.ID,
			RuleName:    rule.Name,
			Stage:       stage,
			Level:       "error",
			Message:     err.Error(),
			TimestampMs: nowMs,
		})
		return singleExecResult{Body: body, Logs: logEntries}, err
	}

	if !readOnly && len(next.StoreOps) > 0 {
		kv.ApplyOps(next.StoreOps)
	}

	outBody := body
	if decoded, decErr := base64.StdEncoding.DecodeString(next.Body); decErr == nil {
		outBody = decoded
	}

	wireModified := false
	if !readOnly {
		if !bytes.Equal(outBody, body) ||
			next.BodyModified ||
			!stringMapsEqual(next.Headers, ctx.Headers) ||
			(stage == "request" && (next.URL != ctx.URL || !strings.EqualFold(next.Method, ctx.Method) || !stringMapsEqual(next.Queries, ctx.Queries))) ||
			(stage == "response" && next.Status != ctx.Status) {
			wireModified = true
		}
	}

	var sc *ScriptShortCircuit
	if !readOnly && next.ShortCircuit != nil && next.ShortCircuit.Status >= 100 && next.ShortCircuit.Status <= 599 {
		scHdr := make(http.Header)
		for k, v := range next.ShortCircuit.Headers {
			scHdr.Set(k, v)
		}
		var scBody []byte
		if next.ShortCircuit.Body != "" {
			if b, bErr := base64.StdEncoding.DecodeString(next.ShortCircuit.Body); bErr == nil {
				scBody = b
			}
		}
		sc = &ScriptShortCircuit{
			StatusCode: next.ShortCircuit.Status,
			Headers:    scHdr,
			Body:       scBody,
		}
		wireModified = true
	}

	decodedPayload := buildDecodedPayload(rule, stage, ctx, next, body, outBody, readOnly)

	return singleExecResult{
		Body:         outBody,
		WireModified: wireModified,
		Decoded:      decodedPayload,
		ShortCircuit: sc,
		Logs:         logEntries,
		wireMethod:   next.Method,
		wireURL:      next.URL,
		wireStatus:   next.Status,
		wireHeaders:  next.Headers,
	}, nil
}

func buildDecodedPayload(
	rule model.ScriptRule,
	stage string,
	orig scriptContext,
	next scriptContext,
	origBody []byte,
	nextBody []byte,
	readOnly bool,
) *model.DecodedPayload {
	if next.Display != nil && next.Display.Applied {
		label := strings.TrimSpace(next.Display.Label)
		if label == "" {
			label = rule.Name
		}
		dp := &model.DecodedPayload{
			RuleID:      rule.ID,
			RuleName:    rule.Name,
			Label:       label,
			ContentType: strings.TrimSpace(next.Display.ContentType),
			Metadata:    next.Display.Metadata,
		}
		if len(next.Display.Queries) > 0 {
			dp.Queries = mapToQueryEntries(next.Display.Queries)
		}
		if len(next.Display.Headers) > 0 {
			dp.Headers = mapToHeaderEntries(next.Display.Headers)
		}
		if next.Display.BodyBytesBase64 != "" {
			if rawBytes, err := base64.StdEncoding.DecodeString(next.Display.BodyBytesBase64); err == nil {
				fillDecodedBodyFields(dp, rawBytes)
			}
		} else if next.Display.BodyText != "" {
			rawBytes := []byte(next.Display.BodyText)
			dp.BodyText = next.Display.BodyText
			dp.BodySize = int64(len(rawBytes))
			hexSample := rawBytes
			if len(hexSample) > 64*1024 {
				hexSample = hexSample[:64*1024]
			}
			dp.BodyHex = hex.Dump(hexSample)
			dp.IsBinary = false
		}
		return dp
	}

	// In inspect / read-only mode, if the script used regular request/response mutations
	// instead of context.display, capture those mutations as DecodedPayload.
	if readOnly {
		bodyChanged := !bytes.Equal(nextBody, origBody) || next.BodyModified
		queriesChanged := !stringMapsEqual(next.Queries, orig.Queries) || next.URL != orig.URL
		headersChanged := !stringMapsEqual(next.Headers, orig.Headers)
		if !bodyChanged && !queriesChanged && !headersChanged {
			return nil
		}
		dp := &model.DecodedPayload{
			RuleID:   rule.ID,
			RuleName: rule.Name,
			Label:    rule.Name,
		}
		if queriesChanged {
			qMap := next.Queries
			if len(qMap) == 0 && next.URL != orig.URL {
				qMap = parseURLQueryMap(next.URL)
			}
			dp.Queries = mapToQueryEntries(qMap)
		}
		if headersChanged {
			dp.Headers = mapToHeaderEntries(next.Headers)
		}
		for k, v := range next.Headers {
			if strings.EqualFold(k, "Content-Type") {
				dp.ContentType = v
				break
			}
		}
		if bodyChanged {
			fillDecodedBodyFields(dp, nextBody)
		} else if len(origBody) > 0 {
			fillDecodedBodyFields(dp, origBody)
		}
		return dp
	}

	_ = stage
	return nil
}

func fillDecodedBodyFields(dp *model.DecodedPayload, raw []byte) {
	if dp == nil {
		return
	}
	dp.BodySize = int64(len(raw))
	if len(raw) == 0 {
		return
	}
	sample := raw
	if len(sample) > 2*1024*1024 {
		sample = sample[:2*1024*1024]
	}
	hexSample := sample
	if len(hexSample) > 64*1024 {
		hexSample = hexSample[:64*1024]
	}
	dp.BodyHex = hex.Dump(hexSample)
	if !utf8.Valid(sample) || hasBinaryControlBytes(sample) {
		dp.IsBinary = true
		return
	}
	dp.IsBinary = false
	dp.BodyText = string(sample)
}

func hasBinaryControlBytes(data []byte) bool {
	limit := len(data)
	if limit > 4096 {
		limit = 4096
	}
	for i := 0; i < limit; i++ {
		b := data[i]
		if b == 0 || (b < 0x20 && b != '\n' && b != '\r' && b != '\t') {
			return true
		}
	}
	return false
}

func parseURLQueryMap(rawURL string) map[string]string {
	out := map[string]string{}
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed == nil {
		return out
	}
	for k, vals := range parsed.Query() {
		if len(vals) > 0 {
			out[k] = vals[0]
		} else {
			out[k] = ""
		}
	}
	return out
}

func mapToQueryEntries(m map[string]string) []model.QueryEntry {
	if len(m) == 0 {
		return nil
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]model.QueryEntry, 0, len(keys))
	for _, k := range keys {
		out = append(out, model.QueryEntry{Key: k, Value: m[k]})
	}
	return out
}

func mapToHeaderEntries(m map[string]string) []model.HeaderEntry {
	if len(m) == 0 {
		return nil
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]model.HeaderEntry, 0, len(keys))
	for _, k := range keys {
		out = append(out, model.HeaderEntry{Key: k, Value: m[k]})
	}
	return out
}

func stringMapsEqual(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

func applyScriptHeaders(headers map[string]string, stage string, req *http.Request, resp *http.Response) {
	var target http.Header
	if stage == "request" && req != nil {
		target = req.Header
	} else if resp != nil {
		target = resp.Header
	}
	if target == nil {
		return
	}
	for k := range target {
		delete(target, k)
	}
	for k, v := range headers {
		target.Set(k, v)
	}
}

func runPythonScript(code string, ctx scriptContext) (scriptContext, []string, error) {
	payload, err := json.Marshal(ctx)
	if err != nil {
		return ctx, nil, err
	}
	cleanedCode := strings.ReplaceAll(code, "from askable import *", "# from askable import *")

	preamble := `import sys, json, base64
from urllib.parse import urlsplit, urlunsplit, urlencode, parse_qsl
ctx = json.load(sys.stdin)
_orig_url = ctx.get('url', '')
_orig_queries = dict(ctx.get('queries') or {})

class _HeaderDict(dict):
    def __getitem__(self, k):
        for key in self:
            if key.lower() == str(k).lower():
                return dict.__getitem__(self, key)
        raise KeyError(k)
    def get(self, k, default=None):
        for key in self:
            if key.lower() == str(k).lower():
                return dict.__getitem__(self, key)
        return default
    def __contains__(self, k):
        return any(key.lower() == str(k).lower() for key in self)
    def __setitem__(self, k, v):
        for key in list(self.keys()):
            if key.lower() == str(k).lower():
                dict.__delitem__(self, key)
        if v is not None:
            dict.__setitem__(self, str(k), str(v))
    def pop(self, k, *args):
        for key in list(self.keys()):
            if key.lower() == str(k).lower():
                return dict.pop(self, key)
        if args:
            return args[0]
        raise KeyError(k)

class _QueryDict(dict):
    def __setitem__(self, k, v):
        if v is None:
            dict.pop(self, str(k), None)
        else:
            dict.__setitem__(self, str(k), str(v))

class _StoreProxy:
    def __init__(self, initial):
        self._data = dict(initial or {})
        self.ops = []
    def get(self, key, default=None):
        return self._data.get(str(key), default)
    def set(self, key, value, ttl=0, ttl_seconds=0):
        k = str(key)
        t = int(ttl_seconds or ttl or 0)
        self._data[k] = value
        self.ops.append({'op': 'set', 'key': k, 'value': value, 'ttlSeconds': t})
    def delete(self, key):
        k = str(key)
        self._data.pop(k, None)
        self.ops.append({'op': 'delete', 'key': k})

class _DisplayProxy:
    def __init__(self):
        self.applied = False
        self.label = ''
        self.queries = {}
        self.headers = {}
        self.body = None
        self.content_type = ''
        self.metadata = {}
    def set(self, body=None, queries=None, headers=None, content_type='', label='', metadata=None):
        if body is not None:
            self.body = body
        if queries is not None:
            self.queries = dict(queries)
        if headers is not None:
            self.headers = dict(headers)
        if content_type:
            self.content_type = str(content_type)
        if label:
            self.label = str(label)
        if metadata is not None:
            self.metadata = {str(k): str(v) for k, v in dict(metadata).items()}
        self.applied = True
    def to_json(self):
        has_any = self.applied or self.body is not None or bool(self.queries) or bool(self.headers) or bool(self.content_type) or bool(self.metadata) or bool(self.label)
        if not has_any:
            return None
        out = {
            'applied': True,
            'label': str(self.label or ''),
            'queries': {str(k): str(v) for k, v in dict(self.queries or {}).items()},
            'headers': {str(k): str(v) for k, v in dict(self.headers or {}).items()},
            'contentType': str(self.content_type or ''),
            'metadata': {str(k): str(v) for k, v in dict(self.metadata or {}).items()},
        }
        b = self.body
        if isinstance(b, (dict, list)):
            out['bodyText'] = json.dumps(b, ensure_ascii=False, indent=2)
            if not out['contentType']:
                out['contentType'] = 'application/json'
        elif isinstance(b, (bytes, bytearray)):
            raw = bytes(b)
            out['bodyBytesBase64'] = base64.b64encode(raw).decode('ascii')
        elif b is not None:
            out['bodyText'] = str(b)
        return out

class _Context(dict):
    def __init__(self, raw):
        super().__init__(raw)
        self.stage = raw.get('stage', '')
        self.mode = raw.get('mode', '')
        self.method = raw.get('method', '')
        self.url = raw.get('url', '')
        self.status = int(raw.get('status') or 0)
        self.store = _StoreProxy(raw.get('store'))
        self.display = _DisplayProxy()
        self._short_circuit = None
    def respond(self, status=200, body='', headers=None):
        hdrs = {str(k): str(v) for k, v in dict(headers or {}).items()}
        b = body
        if isinstance(b, (dict, list)):
            raw = json.dumps(b, ensure_ascii=False).encode('utf-8')
            if not any(k.lower() == 'content-type' for k in hdrs):
                hdrs['Content-Type'] = 'application/json; charset=utf-8'
        elif isinstance(b, (bytes, bytearray)):
            raw = bytes(b)
        else:
            raw = str(b or '').encode('utf-8')
        self._short_circuit = {
            'status': int(status),
            'headers': hdrs,
            'body': base64.b64encode(raw).decode('ascii'),
        }

context = _Context(ctx)

class _Obj:
    def __init__(self, d):
        self.method = d.get('method', '')
        self.url = d.get('url', '')
        self.status = int(d.get('status') or 0)
        self.headers = _HeaderDict(d.get('headers') or {})
        self.queries = _QueryDict(d.get('queries') or {})
        raw_b64 = d.get('body', '')
        try:
            self._raw_bytes = base64.b64decode(raw_b64) if raw_b64 else b''
        except Exception:
            self._raw_bytes = b''
        self.raw_body = self._raw_bytes
        self._body_assigned = False
        try:
            self._body_str = self._raw_bytes.decode('utf-8', errors='replace') if self._raw_bytes else ''
        except Exception:
            self._body_str = ''
    @property
    def body(self):
        return self._body_str
    @body.setter
    def body(self, val):
        self._body_assigned = True
        if isinstance(val, (bytes, bytearray)):
            self._raw_bytes = bytes(val)
            self.raw_body = self._raw_bytes
            self._body_str = self._raw_bytes.decode('utf-8', errors='replace') if self._raw_bytes else ''
        elif isinstance(val, (dict, list)):
            txt = json.dumps(val, ensure_ascii=False)
            self._raw_bytes = txt.encode('utf-8')
            self.raw_body = self._raw_bytes
            self._body_str = txt
        elif val is None:
            self._raw_bytes = b''
            self.raw_body = b''
            self._body_str = ''
        else:
            txt = str(val)
            self._raw_bytes = txt.encode('utf-8')
            self.raw_body = self._raw_bytes
            self._body_str = txt
    def encoded_body_b64(self, orig_b64):
        if not self._body_assigned and self.raw_body == (base64.b64decode(orig_b64) if orig_b64 else b''):
            return orig_b64, False
        if self._body_assigned:
            return base64.b64encode(self._raw_bytes).decode('ascii'), True
        return base64.b64encode(bytes(self.raw_body)).decode('ascii'), True

def _sync_url_and_queries(url_val, q_dict):
    if url_val != _orig_url:
        parts = urlsplit(url_val)
        return url_val, {k: v for k, v in parse_qsl(parts.query, keep_blank_values=True)}
    if dict(q_dict) != _orig_queries:
        parts = urlsplit(url_val)
        new_q = urlencode([(k, v) for k, v in q_dict.items()])
        return urlunsplit((parts.scheme, parts.netloc, parts.path, new_q, parts.fragment)), dict(q_dict)
    return url_val, dict(q_dict)
`

	epilogue := `
_stage = ctx.get('stage')
_mode = ctx.get('mode', 'mutate')
_handled = False
if 'handle' in globals() and callable(handle):
    _res = handle(ctx) or ctx
    if isinstance(_res, dict):
        ctx = _res
    _next_url, _next_q = _sync_url_and_queries(ctx.get('url', _orig_url), ctx.get('queries') or {})
    ctx['url'] = _next_url
    ctx['queries'] = _next_q
    _handled = True
elif _stage == 'request':
    _fn = globals().get('onInspectRequest') if _mode == 'inspect' and callable(globals().get('onInspectRequest')) else globals().get('onRequest')
    if callable(_fn):
        _req = _Obj(ctx)
        _res = _fn(context, _req)
        if _res is not None:
            ctx['method'] = getattr(_res, 'method', ctx.get('method', ''))
            _u = getattr(_res, 'url', ctx.get('url', ''))
            _q = getattr(_res, 'queries', ctx.get('queries', {}))
            _next_url, _next_q = _sync_url_and_queries(_u, _q)
            ctx['url'] = _next_url
            ctx['queries'] = _next_q
            ctx['headers'] = {str(k): str(v) for k, v in dict(getattr(_res, 'headers', ctx.get('headers', {}))).items()}
            _b64, _bmod = _res.encoded_body_b64(ctx.get('body', '')) if hasattr(_res, 'encoded_body_b64') else (base64.b64encode((getattr(_res, 'body', '') or '').encode('utf-8')).decode('ascii'), True)
            ctx['body'] = _b64
            if _bmod:
                ctx['bodyModified'] = True
        _handled = True
elif _stage == 'response':
    _fn = globals().get('onInspectResponse') if _mode == 'inspect' and callable(globals().get('onInspectResponse')) else globals().get('onResponse')
    if callable(_fn):
        _resp = _Obj(ctx)
        _res = _fn(context, _resp)
        if _res is not None:
            ctx['status'] = int(getattr(_res, 'status', ctx.get('status', 0)) or 0)
            ctx['headers'] = {str(k): str(v) for k, v in dict(getattr(_res, 'headers', ctx.get('headers', {}))).items()}
            _b64, _bmod = _res.encoded_body_b64(ctx.get('body', '')) if hasattr(_res, 'encoded_body_b64') else (base64.b64encode((getattr(_res, 'body', '') or '').encode('utf-8')).decode('ascii'), True)
            ctx['body'] = _b64
            if _bmod:
                ctx['bodyModified'] = True
        _handled = True

if context.store.ops:
    ctx['storeOps'] = context.store.ops
_disp = context.display.to_json()
if _disp is not None:
    ctx['display'] = _disp
if context._short_circuit is not None:
    ctx['shortCircuit'] = context._short_circuit
ctx.pop('store', None)
`
	var nonceBuf [16]byte
	if _, err := rand.Read(nonceBuf[:]); err != nil {
		return ctx, nil, fmt.Errorf("generate script marker: %w", err)
	}
	resultMarker := "__ASKABLE_RESULT_" + hex.EncodeToString(nonceBuf[:]) + "__"

	program := preamble + "\n" + cleanedCode + "\n" + epilogue + "\nprint('" + resultMarker + "' + json.dumps(ctx, ensure_ascii=False))\n"

	cctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Use -E (ignore PYTHON* env vars) instead of -I (which implies -s and blocks
	// user site-packages such as `pip install --user cryptography`). Working-directory
	// isolation is already provided by running inside a fresh empty sandboxDir.
	cmd := exec.CommandContext(cctx, ResolvePythonExecutable(), "-E", "-c", program)
	cmd.Stdin = bytes.NewReader(payload)
	if sandboxDir, mkErr := os.MkdirTemp("", "askable-script-*"); mkErr == nil {
		defer os.RemoveAll(sandboxDir)
		cmd.Dir = sandboxDir
	}
	cmd.Env = minimalScriptEnv()
	stdout := &boundedBuffer{max: 4 << 20}
	stderr := &boundedBuffer{max: 512 << 10}
	cmd.Stdout = stdout
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		var logs []string
		for _, line := range strings.Split(stdout.String(), "\n") {
			if strings.TrimSpace(line) != "" && !strings.HasPrefix(strings.TrimSpace(line), resultMarker) {
				logs = append(logs, line)
			}
		}
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return ctx, logs, fmt.Errorf("%s", msg)
	}

	var logs []string
	lines := strings.Split(stdout.String(), "\n")
	markerIdx := -1
	for i := len(lines) - 1; i >= 0; i-- {
		if strings.HasPrefix(strings.TrimSpace(lines[i]), resultMarker) {
			markerIdx = i
			break
		}
	}
	for i, line := range lines {
		if i == markerIdx {
			continue
		}
		if strings.TrimSpace(line) != "" {
			logs = append(logs, line)
		}
	}
	if errLine := strings.TrimSpace(stderr.String()); errLine != "" {
		logs = append(logs, errLine)
	}

	if markerIdx >= 0 {
		trimmed := strings.TrimSpace(lines[markerIdx])
		var next scriptContext
		if err := json.Unmarshal([]byte(strings.TrimPrefix(trimmed, resultMarker)), &next); err != nil {
			return ctx, logs, fmt.Errorf("invalid script result: %w", err)
		}
		if next.Headers == nil {
			next.Headers = map[string]string{}
		}
		if next.Queries == nil {
			next.Queries = map[string]string{}
		}
		if next.Body == "" && !next.BodyModified {
			next.Body = ctx.Body
		}
		return next, logs, nil
	}

	errMsg := strings.TrimSpace(stderr.String())
	if errMsg == "" {
		errMsg = "script produced no result"
	}
	return ctx, logs, fmt.Errorf("%s", errMsg)
}

// ApplyRestScript runs a REST-tab Python script (onRequest / onResponse) against a single hop.
// It bridges Askable-style hooks onto the JSON scriptContext used by capture scripts.
func ApplyRestScript(stage string, req *http.Request, resp *http.Response, body []byte, code string) ([]byte, error) {
	next, _, err := ApplyRestScriptLogs(stage, req, resp, body, code)
	return next, err
}

// ApplyRestScriptLogs runs a REST-tab script and also returns captured print logs.
func ApplyRestScriptLogs(stage string, req *http.Request, resp *http.Response, body []byte, code string) ([]byte, []model.ScriptLogEntry, error) {
	code = strings.TrimSpace(code)
	if code == "" || req == nil {
		return body, nil, nil
	}
	rawURL := ""
	if req.URL != nil {
		rawURL = req.URL.String()
	}
	rule := model.ScriptRule{
		ID:         "rest_inline",
		Name:       "REST Script",
		Method:     req.Method,
		URL:        rawURL,
		Enabled:    true,
		OnRequest:  stage == "request",
		OnResponse: stage == "response",
		Mode:       model.ScriptModeMutate,
		Code:       code,
	}
	hdrs := req.Header
	status := 0
	if stage == "response" && resp != nil {
		hdrs = resp.Header
		status = resp.StatusCode
	}
	res, err := executeRule(rule, stage, req.Method, rawURL, hdrs, body, status, false, DefaultScriptKVStore())
	if err != nil {
		return body, res.Logs, fmt.Errorf("rest script failed: %w", err)
	}
	if res.WireModified {
		applyScriptHeaders(res.wireHeaders, stage, req, resp)
		if stage == "request" {
			if res.wireMethod != "" {
				req.Method = strings.ToUpper(res.wireMethod)
			}
			if res.wireURL != "" {
				if parsed, pErr := url.Parse(res.wireURL); pErr == nil && parsed.Host != "" {
					req.URL = parsed
					req.Host = parsed.Host
				}
			}
		} else if resp != nil && res.wireStatus >= 100 && res.wireStatus <= 599 {
			resp.StatusCode = res.wireStatus
			resp.Status = fmt.Sprintf("%d %s", res.wireStatus, http.StatusText(res.wireStatus))
		}
		return res.Body, res.Logs, nil
	}
	return body, res.Logs, nil
}

type boundedBuffer struct {
	buf bytes.Buffer
	max int
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	remaining := b.max - b.buf.Len()
	if remaining <= 0 {
		return len(p), nil
	}
	if len(p) > remaining {
		p = p[:remaining]
	}
	_, _ = b.buf.Write(p)
	return len(p), nil
}

func (b *boundedBuffer) String() string {
	return b.buf.String()
}

func minimalScriptEnv() []string {
	allow := []string{
		"PATH",
		"HOME",
		"USERPROFILE",
		"APPDATA",
		"LOCALAPPDATA",
		"LANG",
		"LC_ALL",
		"LC_CTYPE",
		"TMPDIR",
		"TEMP",
		"TMP",
		"SYSTEMROOT",
		"WINDIR",
	}
	out := make([]string, 0, len(allow))
	for _, k := range allow {
		if v, ok := os.LookupEnv(k); ok && v != "" {
			out = append(out, k+"="+v)
		}
	}
	return out
}
