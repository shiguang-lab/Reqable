package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"sync"

	"github.com/askable/askable/app/version"
)

const (
	// DefaultProtocolVersion is the MCP protocol version advertised by Askable.
	DefaultProtocolVersion = "2024-11-05"
	jsonRPCVersion         = "2.0"

	// ServerInstructions guides MCP clients toward the optimal Askable tool when multiple features overlap.
	ServerInstructions = "Askable MCP tool selection rules:\n" +
		"- API mock / static response / status code / header / body change / single-URL redirect -> PREFER capture_rewrite_create FIRST (Pro+). Use action.type=2 (replace_response) with statusLineEnabled/headersEnabled/bodyEnabled and body={type:1,payload:\"...\"}; use capture_script_create (Ultra) ONLY when dynamic Python logic, branching, or state is required.\n" +
		"- Manual interactive pause/edit of an in-flight request or response -> capture_breakpoint_create (not for automated mocks).\n" +
		"- Whole-domain environment remap (e.g. prod host -> staging host) -> capture_mirror_save_rule (not rewrite redirect).\n" +
		"- Connection-level allow/bypass/block/suspend -> capture_gateway_save_rule; skip HTTPS TLS decryption (cert pinning) -> proxy_set_ssl_bypass; return custom HTTP 403/500 JSON -> capture_rewrite_create.\n" +
		"- Start/stop proxy listener -> proxy_start / proxy_stop; toggle OS system proxy ONLY -> proxy_set; chain upstream proxy -> proxy_set_secondary.\n" +
		"- Execute an HTTP request and get its response -> rest_http_send; open a UI tab -> rest_http_create_from_url / rest_http_create_from_curl / capture_record_compose; save into a collection -> collection_api_create / capture_record_collection_add."
)

// Request represents an incoming JSON-RPC 2.0 request or notification.
type Request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

// Response represents an outgoing JSON-RPC 2.0 response.
type Response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// RPCError represents a JSON-RPC 2.0 error object.
type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

// Tool describes an MCP tool exposed to clients.
type Tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

// TextContent is a text content block inside a tool call result.
type TextContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// ToolCallResult is the MCP tools/call response payload.
type ToolCallResult struct {
	Content []TextContent `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

// Executor lists and invokes MCP tools.
type Executor interface {
	ListTools() []Tool
	CallTool(ctx context.Context, name string, args json.RawMessage) ToolCallResult
}

// JSONResult formats any value as a successful JSON text ToolCallResult.
func JSONResult(v any) ToolCallResult {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return ErrorResult(err.Error())
	}
	return ToolCallResult{
		Content: []TextContent{{Type: "text", Text: string(b)}},
	}
}

// TextResult formats a plain string as a successful ToolCallResult.
func TextResult(text string) ToolCallResult {
	return ToolCallResult{
		Content: []TextContent{{Type: "text", Text: text}},
	}
}

// ErrorResult formats an error message as an isError ToolCallResult.
func ErrorResult(msg string) ToolCallResult {
	return ToolCallResult{
		Content: []TextContent{{Type: "text", Text: msg}},
		IsError: true,
	}
}

// ServeStdio runs a newline-delimited JSON-RPC 2.0 MCP server over in/out.
func ServeStdio(ctx context.Context, in io.Reader, out io.Writer, exec Executor) error {
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)

	var writeMu sync.Mutex
	writeResp := func(resp Response) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		b, err := json.Marshal(resp)
		if err != nil {
			return err
		}
		_, err = fmt.Fprintf(out, "%s\n", b)
		return err
	}

	for scanner.Scan() {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var req Request
		if err := json.Unmarshal([]byte(line), &req); err != nil {
			_ = writeResp(Response{
				JSONRPC: jsonRPCVersion,
				ID:      json.RawMessage("null"),
				Error:   &RPCError{Code: -32700, Message: "Parse error: " + err.Error()},
			})
			continue
		}
		resp := handleRPCRequest(ctx, req, exec)
		if resp == nil {
			continue
		}
		if err := writeResp(*resp); err != nil {
			return err
		}
	}
	return scanner.Err()
}

func handleRPCRequest(ctx context.Context, req Request, exec Executor) *Response {
	isNotification := len(req.ID) == 0 || string(req.ID) == "null"
	switch req.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &params)
		ver := DefaultProtocolVersion
		if strings.TrimSpace(params.ProtocolVersion) != "" {
			ver = params.ProtocolVersion
		}
		return &Response{
			JSONRPC: jsonRPCVersion,
			ID:      req.ID,
			Result: map[string]any{
				"protocolVersion": ver,
				"capabilities": map[string]any{
					"tools": map[string]any{
						"listChanged": false,
					},
				},
				"serverInfo": map[string]any{
					"name":    "askable-mcp",
					"version": version.Version,
				},
				"instructions": ServerInstructions,
			},
		}
	case "notifications/initialized", "notifications/cancelled":
		if isNotification {
			return nil
		}
		return &Response{JSONRPC: jsonRPCVersion, ID: req.ID, Result: map[string]any{}}
	case "ping":
		return &Response{JSONRPC: jsonRPCVersion, ID: req.ID, Result: map[string]any{}}
	case "tools/list":
		return &Response{
			JSONRPC: jsonRPCVersion,
			ID:      req.ID,
			Result: map[string]any{
				"tools": exec.ListTools(),
			},
		}
	case "tools/call":
		var params struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			return &Response{
				JSONRPC: jsonRPCVersion,
				ID:      req.ID,
				Error:   &RPCError{Code: -32602, Message: "Invalid params: " + err.Error()},
			}
		}
		if strings.TrimSpace(params.Name) == "" {
			return &Response{
				JSONRPC: jsonRPCVersion,
				ID:      req.ID,
				Error:   &RPCError{Code: -32602, Message: "Tool name is required"},
			}
		}
		res := exec.CallTool(ctx, params.Name, params.Arguments)
		return &Response{
			JSONRPC: jsonRPCVersion,
			ID:      req.ID,
			Result:  res,
		}
	default:
		if isNotification {
			return nil
		}
		return &Response{
			JSONRPC: jsonRPCVersion,
			ID:      req.ID,
			Error:   &RPCError{Code: -32601, Message: "Method not found: " + req.Method},
		}
	}
}
