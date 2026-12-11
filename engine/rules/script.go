package rules

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os/exec"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
)

const scriptResultMarker = "__ASKABLE_RESULT__"

type scriptContext struct {
	Stage   string            `json:"stage"`
	Method  string            `json:"method,omitempty"`
	URL     string            `json:"url,omitempty"`
	Status  int               `json:"status,omitempty"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// ApplyScripts runs enabled Python scripts against a request or response.
// Scripts receive a JSON context on stdin and may mutate it directly or define handle(ctx).
func ApplyScripts(stage string, req *http.Request, resp *http.Response, body []byte, cfg model.InterceptionConfig) ([]byte, []string) {
	if !cfg.ScriptEnabled || len(cfg.ScriptRules) == 0 || req == nil || req.URL == nil {
		return body, nil
	}
	target := req.URL.String()
	var matched []string
	out := body
	for _, rule := range cfg.ScriptRules {
		if !rule.Enabled || strings.TrimSpace(rule.Code) == "" {
			continue
		}
		if (stage == "request" && !rule.OnRequest) || (stage == "response" && !rule.OnResponse) {
			continue
		}
		if !MatchURL(rule.URL, target, rule.Wildcard) {
			continue
		}
		ctx := scriptContext{
			Stage:   stage,
			Headers: map[string]string{},
			Body:    base64.StdEncoding.EncodeToString(out),
		}
		if stage == "request" {
			ctx.Method = req.Method
			ctx.URL = target
			for k, vals := range req.Header {
				if len(vals) > 0 {
					ctx.Headers[k] = vals[0]
				}
			}
		} else if resp != nil {
			ctx.Status = resp.StatusCode
			ctx.URL = target
			for k, vals := range resp.Header {
				if len(vals) > 0 {
					ctx.Headers[k] = vals[0]
				}
			}
		}

		next, ok := runPythonScript(rule.Code, ctx)
		if !ok {
			continue
		}
		if decoded, err := base64.StdEncoding.DecodeString(next.Body); err == nil {
			out = decoded
		}
		applyScriptHeaders(next.Headers, stage, req, resp)
		if stage == "request" {
			if next.Method != "" {
				req.Method = strings.ToUpper(next.Method)
			}
			if next.URL != "" {
				if parsed, err := url.Parse(next.URL); err == nil && parsed.Host != "" {
					req.URL = parsed
					req.Host = parsed.Host
					target = parsed.String()
				}
			}
		} else if resp != nil && next.Status >= 100 && next.Status <= 599 {
			resp.StatusCode = next.Status
			resp.Status = fmt.Sprintf("%d %s", next.Status, http.StatusText(next.Status))
		}
		matched = append(matched, rule.Name)
	}
	return out, matched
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

func runPythonScript(code string, ctx scriptContext) (scriptContext, bool) {
	payload, err := json.Marshal(ctx)
	if err != nil {
		return ctx, false
	}
	program := "import sys, json\n" + code + "\n" +
		"if 'handle' in globals() and callable(handle):\n" +
		"    ctx = handle(ctx) or ctx\n" +
		"print('" + scriptResultMarker + "' + json.dumps(ctx))\n"

	cctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cctx, "python3", "-c", program)
	cmd.Stdin = bytes.NewReader(payload)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return ctx, false
	}

	lines := strings.Split(stdout.String(), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		line := strings.TrimSpace(lines[i])
		if !strings.HasPrefix(line, scriptResultMarker) {
			continue
		}
		var next scriptContext
		if err := json.Unmarshal([]byte(strings.TrimPrefix(line, scriptResultMarker)), &next); err != nil {
			return ctx, false
		}
		if next.Headers == nil {
			next.Headers = map[string]string{}
		}
		if next.Body == "" {
			next.Body = ctx.Body
		}
		return next, true
	}
	return ctx, false
}
