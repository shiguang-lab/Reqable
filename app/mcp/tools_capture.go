package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
)

func (s *Server) registerCaptureTools() {
	s.register(Tool{
		Name:        "tab_list",
		Description: "List all open Askable tabs, including their IDs, types, and display names.",
		InputSchema: objSchema(nil, nil),
	}, s.handleTabList)

	s.register(Tool{
		Name:        "proxy_set",
		Description: "Toggle OS system proxy override ONLY (`overrideSystem`). To start/stop the proxy listener use `proxy_start`/`proxy_stop`; for listen port use `proxy_set_port`; for upstream proxy chain use `proxy_set_secondary`; for TLS decryption bypass use `proxy_set_ssl_bypass`.",
		InputSchema: objSchema(map[string]any{
			"overrideSystem": map[string]any{
				"type":        "boolean",
				"description": "Whether to enable or disable the OS system proxy override.",
			},
		}, []string{"overrideSystem"}),
	}, s.handleProxySet)

	s.register(Tool{
		Name:        "capture_live_set_enabled",
		Description: "Start or stop Askable live capture.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{
				"type":        "boolean",
				"description": "Whether live capture is enabled.",
			},
		}, []string{"enabled"}),
	}, s.handleCaptureLiveSetEnabled)

	s.register(Tool{
		Name:        "capture_record_filter",
		Description: "Filter records and return only the matching record IDs. Use `capture_record_get_by_id` with an ID to fetch the full record details.",
		InputSchema: objSchema(map[string]any{
			"tabId": map[string]any{
				"type":        "string",
				"description": "The ID of the tab to filter records by, use `tab_list` to get the list of currently open tab IDs.",
			},
			"filters": map[string]any{
				"type":        "array",
				"description": "The filter definitions applied to current records. Multiple filters are combined with logical AND. Empty list returns all retained record IDs.",
				"items":       map[string]any{"type": "object"},
			},
		}, []string{"tabId", "filters"}),
	}, s.handleCaptureRecordFilter)

	s.register(Tool{
		Name:        "capture_record_get_by_id",
		Description: "Get the full details of a record by tab ID and numeric record ID.",
		InputSchema: objSchema(map[string]any{
			"tabId": map[string]any{"type": "string", "description": "The ID of the capture tab."},
			"id":    map[string]any{"type": "integer", "description": "Numeric record ID."},
		}, []string{"tabId", "id"}),
	}, s.handleCaptureRecordGetByID)

	s.register(Tool{
		Name:        "capture_record_generate_curl",
		Description: "Generate a cURL command for a record by numeric record ID.",
		InputSchema: objSchema(map[string]any{
			"tabId": map[string]any{"type": "string", "description": "The ID of the capture tab."},
			"id":    map[string]any{"type": "integer", "description": "Numeric record ID."},
		}, []string{"tabId", "id"}),
	}, s.handleCaptureRecordGenerateCURL)

	s.register(Tool{
		Name:        "capture_record_compose",
		Description: "Open a captured record in a new REST HTTP or WebSocket UI tab (does NOT execute the request). Use `rest_http_send` to execute and read a response, or `capture_record_collection_add` to save permanently into a collection.",
		InputSchema: objSchema(map[string]any{
			"tabId": map[string]any{"type": "string", "description": "The ID of the capture tab."},
			"id":    map[string]any{"type": "integer", "description": "Numeric record ID."},
		}, []string{"tabId", "id"}),
	}, s.handleCaptureRecordCompose)

	s.register(Tool{
		Name:        "capture_record_collection_add",
		Description: "Persist a captured record into an existing API collection (does NOT execute the request or open a tab). Use `capture_record_compose` to open a UI tab or `rest_http_send` to execute directly.",
		InputSchema: objSchema(map[string]any{
			"tabId":        map[string]any{"type": "string", "description": "The ID of the capture tab."},
			"id":           map[string]any{"type": "integer", "description": "Numeric record ID."},
			"collectionId": map[string]any{"type": "string", "description": "Target collection ID."},
			"parentId":     map[string]any{"type": "string", "description": "Optional parent folder ID inside the collection."},
			"name":         map[string]any{"type": "string", "description": "Optional display name for the created API."},
		}, []string{"tabId", "id", "collectionId"}),
	}, s.handleCaptureRecordCollectionAdd)

	// Breakpoint tools
	s.register(Tool{
		Name:        "capture_breakpoint_get_config",
		Description: "Get the current Askable breakpoint configuration for pausing matched requests or responses for inspection and modification.",
		InputSchema: objSchema(nil, nil),
	}, s.handleBreakpointGetConfig)

	s.register(Tool{
		Name:        "capture_breakpoint_set_enabled",
		Description: "Enable or disable the Askable breakpoint feature globally without changing any existing breakpoint definitions.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{"type": "boolean", "description": "Whether breakpoints are globally enabled."},
		}, []string{"enabled"}),
	}, s.handleBreakpointSetEnabled)

	s.register(Tool{
		Name:        "capture_breakpoint_get_by_id",
		Description: "Retrieve a breakpoint by ID and return its full details.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string", "description": "Breakpoint rule ID."},
		}, []string{"id"}),
	}, s.handleBreakpointGetByID)

	s.register(Tool{
		Name:        "capture_breakpoint_create",
		Description: "Create a manual interactive breakpoint that pauses matching HTTP requests/responses for human inspection and one-off editing (Ultra). Do NOT use this for API mocking or automatic edits — use `capture_rewrite_create` instead.",
		InputSchema: objSchema(map[string]any{
			"name":              map[string]any{"type": "string", "description": "Breakpoint display name."},
			"url":               map[string]any{"type": "string", "description": "URL pattern to match."},
			"method":            map[string]any{"type": "string", "description": "Optional HTTP method filter."},
			"wildcard":          map[string]any{"type": "boolean", "description": "Whether URL uses wildcard matching (default true)."},
			"folderId":          map[string]any{"type": "string", "description": "Optional folder name/ID."},
			"isRequestEnabled":  map[string]any{"type": "boolean", "description": "Pause on request (default true)."},
			"isResponseEnabled": map[string]any{"type": "boolean", "description": "Pause on response (default false)."},
		}, []string{"name", "url"}),
	}, s.handleBreakpointCreate)

	s.register(Tool{
		Name:        "capture_breakpoint_update",
		Description: "Update an existing manual breakpoint by ID (Ultra). For automated mocking or static edits use `capture_rewrite_update`.",
		InputSchema: objSchema(map[string]any{
			"id":                map[string]any{"type": "string", "description": "Breakpoint rule ID."},
			"name":              map[string]any{"type": "string"},
			"url":               map[string]any{"type": "string"},
			"method":            map[string]any{"type": "string"},
			"wildcard":          map[string]any{"type": "boolean"},
			"isEnabled":         map[string]any{"type": "boolean"},
			"isRequestEnabled":  map[string]any{"type": "boolean"},
			"isResponseEnabled": map[string]any{"type": "boolean"},
		}, []string{"id", "method", "name", "url"}),
	}, s.handleBreakpointUpdate)

	s.register(Tool{
		Name:        "capture_breakpoint_delete",
		Description: "Permanently delete one or more breakpoints by their IDs.",
		InputSchema: objSchema(map[string]any{
			"ids": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}, []string{"ids"}),
	}, s.handleBreakpointDelete)

	// Rewrite tools
	s.register(Tool{
		Name:        "capture_rewrite_get_config",
		Description: "Get the current Askable rewrite configuration for redirecting, replacing, or modifying matched HTTP requests or responses.",
		InputSchema: objSchema(nil, nil),
	}, s.handleRewriteGetConfig)

	s.register(Tool{
		Name:        "capture_rewrite_set_enabled",
		Description: "Enable or disable the Askable rewrite feature globally without changing any existing rewrite definitions.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{"type": "boolean"},
		}, []string{"enabled"}),
	}, s.handleRewriteSetEnabled)

	s.register(Tool{
		Name:        "capture_rewrite_get_by_id",
		Description: "Retrieve a rewrite by ID and return its full details.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleRewriteGetByID)

	s.register(Tool{
		Name:        "capture_rewrite_create",
		Description: "PREFERRED tool for API mocking, static responses, changing HTTP status/headers/body, query params, or single-URL redirects (Pro+). Use this FIRST instead of `capture_script_create` or `capture_breakpoint_create`. For whole-domain host remapping (e.g. prod->staging) prefer `capture_mirror_save_rule`. Static mock example: action={\"type\":2,\"statusLineEnabled\":true,\"code\":200,\"statusText\":\"OK\",\"headersEnabled\":true,\"headers\":[{\"key\":\"Content-Type\",\"value\":\"application/json\"}],\"bodyEnabled\":true,\"body\":{\"type\":1,\"payload\":\"{\\\"ok\\\":true}\"}}.",
		InputSchema: objSchema(map[string]any{
			"name":     map[string]any{"type": "string", "description": "Rule display name."},
			"url":      map[string]any{"type": "string", "description": "URL match pattern (e.g. https://api.example.com/v1/user*)."},
			"method":   map[string]any{"type": "string", "description": "Optional HTTP method filter (empty matches all)."},
			"wildcard": map[string]any{"type": "boolean", "description": "Use wildcard matching for url (default true)."},
			"folderId": map[string]any{"type": "string", "description": "Optional rewrite folder ID."},
			"action":   rewriteActionSchema(),
		}, []string{"name", "url", "action"}),
	}, s.handleRewriteCreate)

	s.register(Tool{
		Name:        "capture_rewrite_update",
		Description: "Update an existing rewrite rule by ID (Pro+). Preferred for API mocks, static status/header/body changes, and single-URL redirects.",
		InputSchema: objSchema(map[string]any{
			"id":        map[string]any{"type": "string", "description": "Rewrite rule ID."},
			"name":      map[string]any{"type": "string"},
			"url":       map[string]any{"type": "string"},
			"method":    map[string]any{"type": "string"},
			"wildcard":  map[string]any{"type": "boolean"},
			"isEnabled": map[string]any{"type": "boolean"},
			"action":    rewriteActionSchema(),
		}, []string{"id", "isEnabled", "name", "url", "action"}),
	}, s.handleRewriteUpdate)

	s.register(Tool{
		Name:        "capture_rewrite_delete",
		Description: "Permanently delete one or more rewrites by their IDs.",
		InputSchema: objSchema(map[string]any{
			"ids": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}, []string{"ids"}),
	}, s.handleRewriteDelete)

	// Script tools
	s.register(Tool{
		Name:        "capture_script_get_config",
		Description: "Get the current Askable script configuration for executing custom Python logic on matched HTTP requests or responses.",
		InputSchema: objSchema(nil, nil),
	}, s.handleScriptGetConfig)

	s.register(Tool{
		Name:        "capture_script_set_enabled",
		Description: "Enable or disable the Askable script feature globally without changing any existing script definitions.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{"type": "boolean"},
		}, []string{"enabled"}),
	}, s.handleScriptSetEnabled)

	s.register(Tool{
		Name:        "capture_script_get_by_id",
		Description: "Retrieve a script by ID and return its full details.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleScriptGetByID)

	s.register(Tool{
		Name:        "capture_script_create",
		Description: "Create a Python script rule for DYNAMIC traffic logic only (Ultra): conditional branching, computed fields, signing, or stateful mocking. Do NOT use for static API mocks, fixed status/header/body replacement, or URL redirects — use `capture_rewrite_create` FIRST instead. Call `script_framework` and `script_template` before generating script code.",
		InputSchema: objSchema(map[string]any{
			"name":     map[string]any{"type": "string"},
			"url":      map[string]any{"type": "string"},
			"method":   map[string]any{"type": "string"},
			"wildcard": map[string]any{"type": "boolean"},
			"folderId": map[string]any{"type": "string"},
			"code":     map[string]any{"type": "string"},
		}, []string{"name", "url", "code"}),
	}, s.handleScriptCreate)

	s.register(Tool{
		Name:        "capture_script_update",
		Description: "Update an existing Python script rule by ID (Ultra). For static mocks/headers/bodies/redirects prefer `capture_rewrite_update`.",
		InputSchema: objSchema(map[string]any{
			"id":        map[string]any{"type": "string"},
			"name":      map[string]any{"type": "string"},
			"url":       map[string]any{"type": "string"},
			"method":    map[string]any{"type": "string"},
			"wildcard":  map[string]any{"type": "boolean"},
			"isEnabled": map[string]any{"type": "boolean"},
			"code":      map[string]any{"type": "string"},
		}, []string{"id", "isEnabled", "name", "url", "code"}),
	}, s.handleScriptUpdate)

	s.register(Tool{
		Name:        "capture_script_delete",
		Description: "Permanently delete one or more scripts by ID.",
		InputSchema: objSchema(map[string]any{
			"ids": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}, []string{"ids"}),
	}, s.handleScriptDelete)

	s.register(Tool{
		Name:        "script_framework",
		Description: "Get the Askable Python script framework documentation. Always call this tool before creating or updating script code.",
		InputSchema: objSchema(nil, nil),
	}, s.handleScriptFramework)

	s.register(Tool{
		Name:        "script_template",
		Description: "Get the Askable Python script template content. Always call this tool before creating or updating script code.",
		InputSchema: objSchema(nil, nil),
	}, s.handleScriptTemplate)
}

func rewriteActionSchema() map[string]any {
	return map[string]any{
		"type":        "object",
		"description": "Rewrite action configuration. type: 0=redirect, 1=replace_request, 2=replace_response (mock), 3=modify_request, 4=modify_response.",
		"required":    []string{"type"},
		"properties": map[string]any{
			"type": map[string]any{
				"type":        "integer",
				"enum":        []int{0, 1, 2, 3, 4},
				"description": "0=redirect, 1=replace_request, 2=replace_response (API mock), 3=modify_request, 4=modify_response.",
			},
			// Redirect (0)
			"redirectUrl":     map[string]any{"type": "string", "description": "Target URL when type=0 (redirect)."},
			"excludeUrl":      map[string]any{"type": "string", "description": "Optional URL pattern excluded from redirect."},
			"excludeWildcard": map[string]any{"type": "boolean"},
			"preserveHost":    map[string]any{"type": "boolean", "description": "Keep original Host header on redirect."},
			// ReplaceRequest (1) & ReplaceResponse (2)
			"requestLineEnabled": map[string]any{"type": "boolean", "description": "Replace request method/path when type=1."},
			"statusLineEnabled":  map[string]any{"type": "boolean", "description": "Replace HTTP status code/text when type=2."},
			"headersEnabled":     map[string]any{"type": "boolean", "description": "Replace headers when type=1 or 2."},
			"bodyEnabled":        map[string]any{"type": "boolean", "description": "Replace body when type=1 or 2."},
			"method":             map[string]any{"type": "string", "description": "Replacement HTTP method when requestLineEnabled=true."},
			"path":               map[string]any{"type": "string", "description": "Replacement request path when requestLineEnabled=true."},
			"code":               map[string]any{"type": "integer", "description": "Replacement HTTP status code (e.g. 200, 404, 500) when statusLineEnabled=true."},
			"statusText":         map[string]any{"type": "string", "description": "Replacement status text (e.g. OK)."},
			"headers": map[string]any{
				"type":        "array",
				"description": "Replacement headers when headersEnabled=true.",
				"items": map[string]any{
					"type":     "object",
					"required": []string{"key", "value"},
					"properties": map[string]any{
						"key":      map[string]any{"type": "string"},
						"value":    map[string]any{"type": "string"},
						"disabled": map[string]any{"type": "boolean"},
					},
				},
			},
			"body": map[string]any{
				"type":        "object",
				"description": "Replacement body when bodyEnabled=true. type: 0=none, 1=text, 2=binary_file.",
				"properties": map[string]any{
					"type":    map[string]any{"type": "integer", "enum": []int{0, 1, 2}},
					"payload": map[string]any{"type": "string", "description": "Body string (e.g. JSON) for type=1, or file path for type=2."},
				},
			},
			// ModifyRequest (3) & ModifyResponse (4)
			"modifies": map[string]any{
				"type":        "array",
				"description": "Atomic modification steps when type=3 or 4.",
				"items": map[string]any{
					"type":     "object",
					"required": []string{"type", "isEnabled", "modify"},
					"properties": map[string]any{
						"id":        map[string]any{"type": "string"},
						"type":      map[string]any{"type": "integer", "enum": []int{0, 1, 2, 3, 4, 5, 6}, "description": "0=body, 1=add_query, 2=modify_query, 3=remove_query, 4=add_header, 5=modify_header, 6=remove_header."},
						"isEnabled": map[string]any{"type": "boolean"},
						"modify": map[string]any{
							"type": "object",
							"properties": map[string]any{
								"name":           map[string]any{"type": "string", "description": "Used by add_query(1) and add_header(4)."},
								"value":          map[string]any{"type": "string", "description": "Used by add_query(1) and add_header(4)."},
								"pattern":        map[string]any{"type": "string", "description": "Used by modify_body(0), modify_query(2), modify_header(5)."},
								"replacement":    map[string]any{"type": "string", "description": "Used by modify_body(0), modify_query(2), modify_header(5)."},
								"regex":          map[string]any{"type": "boolean"},
								"caseSensitive":  map[string]any{"type": "boolean"},
								"pattern1":       map[string]any{"type": "string", "description": "Used by remove_query(3) and remove_header(6)."},
								"regex1":         map[string]any{"type": "boolean"},
								"caseSensitive1": map[string]any{"type": "boolean"},
								"pattern2":       map[string]any{"type": "string", "description": "Optional value pattern for remove_query(3)/remove_header(6)."},
								"regex2":         map[string]any{"type": "boolean"},
								"caseSensitive2": map[string]any{"type": "boolean"},
							},
						},
					},
				},
			},
		},
	}
}

func (s *Server) handleTabList(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.tabs.List())
}

func (s *Server) handleProxySet(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		OverrideSystem bool `json:"overrideSystem"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	status, err := s.c.ProxyService.SetOverrideSystemProxy(in.OverrideSystem)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(status)
}

func (s *Server) handleCaptureLiveSetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	enabled := s.c.CaptureService.SetRecording(in.Enabled)
	return JSONResult(map[string]any{"enabled": enabled})
}

func (s *Server) lookupTrafficRecord(id int64) (*model.TrafficRecord, error) {
	idStr := strconv.FormatInt(id, 10)
	if rec, err := s.c.CaptureService.GetRecordDetail(idStr); err == nil && rec != nil {
		return rec, nil
	}
	for _, r := range s.c.Capture.ExportSnapshot() {
		if r != nil && r.Sequence == id {
			return r, nil
		}
	}
	return nil, fmt.Errorf("record %d not found", id)
}

type recordFilterItem struct {
	Type          string   `json:"type"`
	Pattern       string   `json:"pattern,omitempty"`
	Regex         bool     `json:"regex,omitempty"`
	CaseSensitive bool     `json:"caseSensitive,omitempty"`
	URLs          []string `json:"urls,omitempty"`
	Hosts         []string `json:"hosts,omitempty"`
	IPs           []string `json:"ips,omitempty"`
	Methods       []string `json:"methods,omitempty"`
	Codes         []int    `json:"codes,omitempty"`
	ID            string   `json:"id,omitempty"`
	Name          string   `json:"name,omitempty"`
	PID           int      `json:"pid,omitempty"`
}

func (s *Server) handleCaptureRecordFilter(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		TabID   string             `json:"tabId"`
		Filters []recordFilterItem `json:"filters"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.validateCaptureTab(in.TabID); err != nil {
		return ErrorResult(err.Error())
	}

	var fq model.FilterQuery
	var postFilters []recordFilterItem
	for _, f := range in.Filters {
		switch f.Type {
		case "keyword":
			fq.Conditions = append(fq.Conditions, model.SearchCondition{
				Enabled:       true,
				Scope:         model.ScopeAll,
				Pattern:       f.Pattern,
				Regex:         f.Regex,
				CaseSensitive: f.CaseSensitive,
			})
		case "method":
			if len(f.Methods) > 0 {
				fq.Conditions = append(fq.Conditions, model.SearchCondition{
					Enabled: true,
					Scope:   model.ScopeMethod,
					Values:  f.Methods,
				})
			}
		case "code":
			if len(f.Codes) > 0 {
				vals := make([]string, len(f.Codes))
				for i, c := range f.Codes {
					vals[i] = strconv.Itoa(c)
				}
				fq.Conditions = append(fq.Conditions, model.SearchCondition{
					Enabled: true,
					Scope:   model.ScopeCode,
					Values:  vals,
				})
			}
		default:
			postFilters = append(postFilters, f)
		}
	}

	res := s.c.CaptureService.QueryTraffic(fq)
	ids := make([]int64, 0, len(res.Items))
	for _, item := range res.Items {
		if len(postFilters) > 0 {
			rec, ok := s.c.Capture.GetByID(item.ID)
			if !ok || !matchPostFilters(*rec, postFilters) {
				continue
			}
		}
		if n, err := strconv.ParseInt(item.ID, 10, 64); err == nil {
			ids = append(ids, n)
		} else if item.Sequence > 0 {
			ids = append(ids, item.Sequence)
		}
	}
	return JSONResult(map[string]any{
		"tabId": in.TabID,
		"ids":   ids,
		"total": len(ids),
	})
}

func (s *Server) validateCaptureTab(tabID string) error {
	if tabID == "" || tabID == "capture-main" {
		return nil
	}
	if t, ok := s.tabs.Get(tabID); ok && t.Type == "capture" {
		return nil
	}
	return fmt.Errorf("capture tab %q not found", tabID)
}

func matchPostFilters(rec model.TrafficRecord, filters []recordFilterItem) bool {
	for _, f := range filters {
		switch f.Type {
		case "url":
			if len(f.URLs) > 0 && !containsExact(f.URLs, rec.URL) {
				return false
			}
		case "host":
			if len(f.Hosts) > 0 && !containsExactFold(f.Hosts, rec.Host) {
				return false
			}
		case "ip":
			if len(f.IPs) > 0 && !containsExact(f.IPs, rec.RemoteAddr) {
				return false
			}
		case "application":
			if f.ID != "" && !strings.EqualFold(rec.AppID, f.ID) {
				return false
			}
			if f.Name != "" && !strings.Contains(strings.ToLower(rec.AppName), strings.ToLower(f.Name)) {
				return false
			}
			if f.PID > 0 && rec.PID != f.PID {
				return false
			}
		}
	}
	return true
}

func containsExact(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func containsExactFold(list []string, target string) bool {
	for _, item := range list {
		if strings.EqualFold(item, target) {
			return true
		}
	}
	return false
}

func (s *Server) handleCaptureRecordGetByID(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		TabID string `json:"tabId"`
		ID    int64  `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.validateCaptureTab(in.TabID); err != nil {
		return ErrorResult(err.Error())
	}
	rec, err := s.lookupTrafficRecord(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(rec)
}

func (s *Server) handleCaptureRecordGenerateCURL(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		TabID string `json:"tabId"`
		ID    int64  `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.validateCaptureTab(in.TabID); err != nil {
		return ErrorResult(err.Error())
	}
	rec, err := s.lookupTrafficRecord(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportText(proxy.GenerateCURL(rec))
}

func (s *Server) handleCaptureRecordCompose(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		TabID string `json:"tabId"`
		ID    int64  `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.validateCaptureTab(in.TabID); err != nil {
		return ErrorResult(err.Error())
	}
	rec, err := s.lookupTrafficRecord(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	tabType := "http"
	apiKind := "http"
	if strings.EqualFold(rec.Protocol, "WebSocket") || strings.EqualFold(rec.Scheme, "ws") || strings.EqualFold(rec.Scheme, "wss") {
		tabType = "websocket"
		apiKind = "websocket"
	}
	name := rec.Path
	if name == "" {
		name = rec.URL
	}
	saved := model.SavedRequest{
		Name:     name,
		Method:   rec.Method,
		URL:      rec.URL,
		Headers:  rec.ReqHeaders,
		Body:     string(rec.ReqBody),
		ApiKind:  apiKind,
		Protocol: rec.Protocol,
	}
	tab := s.tabs.CreateRESTTab(tabType, name, saved)
	s.emitTabEvent("mcp:tab_created", tab)
	return JSONResult(map[string]any{"id": tab.ID, "type": tab.Type, "name": tab.Name})
}

func (s *Server) handleCaptureRecordCollectionAdd(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		TabID        string `json:"tabId"`
		ID           int64  `json:"id"`
		CollectionID string `json:"collectionId"`
		ParentID     string `json:"parentId"`
		Name         string `json:"name"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.validateCaptureTab(in.TabID); err != nil {
		return ErrorResult(err.Error())
	}
	rec, err := s.lookupTrafficRecord(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	folder := resolveCollectionFolder(in.CollectionID, in.ParentID)
	if folder == "" {
		return ErrorResult("collectionId is required")
	}
	_, _ = s.c.WorkspaceService.CreateCollectionFolder(folder)

	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = rec.Path
		if name == "" {
			name = rec.URL
		}
	}
	apiKind := "http"
	if strings.EqualFold(rec.Protocol, "WebSocket") || strings.EqualFold(rec.Scheme, "ws") || strings.EqualFold(rec.Scheme, "wss") {
		apiKind = "websocket"
	}
	req := model.SavedRequest{
		ID:       fmt.Sprintf("api_%d", time.Now().UnixNano()),
		Folder:   folder,
		Name:     name,
		Method:   rec.Method,
		URL:      rec.URL,
		Headers:  rec.ReqHeaders,
		Body:     string(rec.ReqBody),
		ApiKind:  apiKind,
		Protocol: rec.Protocol,
	}
	items, err := s.c.WorkspaceService.SaveRequest(req)
	if err != nil {
		return ErrorResult(err.Error())
	}
	for _, it := range items {
		if it.ID == req.ID {
			req = it
			break
		}
	}
	return s.exportJSON(req)
}

// Breakpoint handlers
func (s *Server) handleBreakpointGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	return s.exportJSON(map[string]any{
		"isEnabled":   cfg.BreakpointEnabled,
		"breakpoints": cfg.BreakpointRules,
	})
}

func (s *Server) handleBreakpointSetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.updateInterception(func(c *model.InterceptionConfig) {
		c.BreakpointEnabled = in.Enabled
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "isEnabled": cfg.BreakpointEnabled})
}

func (s *Server) handleBreakpointGetByID(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg := s.c.ProxyService.GetInterceptionConfig()
	for _, bp := range cfg.BreakpointRules {
		if bp.ID == in.ID {
			return s.exportJSON(bp)
		}
	}
	return ErrorResult("breakpoint not found: " + in.ID)
}

func (s *Server) handleBreakpointCreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name              string `json:"name"`
		URL               string `json:"url"`
		Method            string `json:"method"`
		Wildcard          *bool  `json:"wildcard"`
		FolderID          string `json:"folderId"`
		IsRequestEnabled  *bool  `json:"isRequestEnabled"`
		IsResponseEnabled *bool  `json:"isResponseEnabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.URL) == "" {
		return ErrorResult("name and url are required")
	}
	wildcard := true
	if in.Wildcard != nil {
		wildcard = *in.Wildcard
	}
	onReq := true
	if in.IsRequestEnabled != nil {
		onReq = *in.IsRequestEnabled
	}
	onResp := false
	if in.IsResponseEnabled != nil {
		onResp = *in.IsResponseEnabled
	}
	bp := model.BreakpointRule{
		ID:         fmt.Sprintf("bp_%d", time.Now().UnixNano()),
		Name:       in.Name,
		Folder:     in.FolderID,
		Enabled:    true,
		Method:     strings.ToUpper(strings.TrimSpace(in.Method)),
		URL:        in.URL,
		Wildcard:   wildcard,
		OnRequest:  onReq,
		OnResponse: onResp,
	}
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		c.BreakpointRules = append(c.BreakpointRules, bp)
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(bp)
}

func (s *Server) handleBreakpointUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID                string `json:"id"`
		Name              string `json:"name"`
		URL               string `json:"url"`
		Method            string `json:"method"`
		Wildcard          *bool  `json:"wildcard"`
		IsEnabled         *bool  `json:"isEnabled"`
		IsRequestEnabled  *bool  `json:"isRequestEnabled"`
		IsResponseEnabled *bool  `json:"isResponseEnabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	var updated *model.BreakpointRule
	_, err = s.updateInterception(func(c *model.InterceptionConfig) {
		for i := range c.BreakpointRules {
			if c.BreakpointRules[i].ID == in.ID {
				if in.Name != "" {
					c.BreakpointRules[i].Name = in.Name
				}
				if in.URL != "" {
					c.BreakpointRules[i].URL = in.URL
				}
				c.BreakpointRules[i].Method = strings.ToUpper(strings.TrimSpace(in.Method))
				if in.Wildcard != nil {
					c.BreakpointRules[i].Wildcard = *in.Wildcard
				}
				if in.IsEnabled != nil {
					c.BreakpointRules[i].Enabled = *in.IsEnabled
				}
				if in.IsRequestEnabled != nil {
					c.BreakpointRules[i].OnRequest = *in.IsRequestEnabled
				}
				if in.IsResponseEnabled != nil {
					c.BreakpointRules[i].OnResponse = *in.IsResponseEnabled
				}
				cp := c.BreakpointRules[i]
				updated = &cp
				break
			}
		}
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	if updated == nil {
		return ErrorResult("breakpoint not found: " + in.ID)
	}
	return s.exportJSON(updated)
}

func (s *Server) handleBreakpointDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		IDs []string `json:"ids"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	idSet := toStringSet(in.IDs)
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		kept := make([]model.BreakpointRule, 0, len(c.BreakpointRules))
		for _, bp := range c.BreakpointRules {
			if !idSet[bp.ID] {
				kept = append(kept, bp)
			}
		}
		c.BreakpointRules = kept
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

// Rewrite handlers
func (s *Server) handleRewriteGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	return s.exportJSON(s.c.RewriteService.BuildMCPConfig())
}

func (s *Server) handleRewriteSetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.c.RewriteService.SetGlobalEnabled(in.Enabled)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "isEnabled": cfg.GlobalEnabled})
}

func (s *Server) handleRewriteGetByID(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	rule, ok := s.c.RewriteService.GetRuleByID(in.ID)
	if !ok {
		return ErrorResult("rewrite not found: " + in.ID)
	}
	return s.exportJSON(rule)
}

func (s *Server) handleRewriteCreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name     string              `json:"name"`
		URL      string              `json:"url"`
		Method   string              `json:"method"`
		Wildcard *bool               `json:"wildcard"`
		FolderID string              `json:"folderId"`
		Action   model.RewriteAction `json:"action"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.URL) == "" {
		return ErrorResult("name and url are required")
	}
	wildcard := true
	if in.Wildcard != nil {
		wildcard = *in.Wildcard
	}
	rule := model.RewriteRule{
		Name:      in.Name,
		FolderID:  in.FolderID,
		Method:    in.Method,
		URL:       in.URL,
		Wildcard:  wildcard,
		IsEnabled: true,
		Action:    in.Action,
	}
	if err := s.c.RewriteService.ValidateExternalRule(rule); err != nil {
		return ErrorResult(err.Error())
	}
	cfg, err := s.c.RewriteService.SaveRule(rule)
	if err != nil {
		return ErrorResult(err.Error())
	}
	created := findNewestRewriteRule(cfg.Rules, rule.Name, rule.URL)
	return s.exportJSON(created)
}

func (s *Server) handleRewriteUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID        string              `json:"id"`
		Name      string              `json:"name"`
		URL       string              `json:"url"`
		Method    string              `json:"method"`
		Wildcard  *bool               `json:"wildcard"`
		IsEnabled bool                `json:"isEnabled"`
		Action    model.RewriteAction `json:"action"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	existing, ok := s.c.RewriteService.GetRuleByID(in.ID)
	if !ok {
		return ErrorResult("rewrite not found: " + in.ID)
	}
	existing.Name = in.Name
	existing.URL = in.URL
	existing.Method = in.Method
	existing.IsEnabled = in.IsEnabled
	existing.Action = in.Action
	if in.Wildcard != nil {
		existing.Wildcard = *in.Wildcard
	}
	if err := s.c.RewriteService.ValidateExternalRule(existing); err != nil {
		return ErrorResult(err.Error())
	}
	if _, err := s.c.RewriteService.SaveRule(existing); err != nil {
		return ErrorResult(err.Error())
	}
	updated, _ := s.c.RewriteService.GetRuleByID(in.ID)
	return s.exportJSON(updated)
}

func (s *Server) handleRewriteDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		IDs []string `json:"ids"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, err := s.c.RewriteService.DeleteRules(in.IDs); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

// Script handlers
func (s *Server) handleScriptGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	rules, err := s.c.ScriptService.ListRules()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(map[string]any{
		"isEnabled": cfg.ScriptEnabled,
		"scripts":   rules,
	})
}

func (s *Server) handleScriptSetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.c.ScriptService.SetEnabled(in.Enabled)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "isEnabled": cfg.ScriptEnabled})
}

func (s *Server) handleScriptGetByID(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	rules, err := s.c.ScriptService.ListRules()
	if err != nil {
		return ErrorResult(err.Error())
	}
	for _, r := range rules {
		if r.ID == in.ID {
			return s.exportJSON(r)
		}
	}
	return ErrorResult("script not found: " + in.ID)
}

func (s *Server) handleScriptCreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name     string `json:"name"`
		URL      string `json:"url"`
		Method   string `json:"method"`
		Wildcard *bool  `json:"wildcard"`
		FolderID string `json:"folderId"`
		Mode     string `json:"mode"`
		Code     string `json:"code"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.URL) == "" {
		return ErrorResult("name and url are required")
	}
	wildcard := true
	if in.Wildcard != nil {
		wildcard = *in.Wildcard
	}
	rule := model.ScriptRule{
		ID:         fmt.Sprintf("script_%d", time.Now().UnixNano()),
		Name:       in.Name,
		Method:     strings.ToUpper(strings.TrimSpace(in.Method)),
		Enabled:    true,
		URL:        in.URL,
		Wildcard:   wildcard,
		OnRequest:  true,
		OnResponse: true,
		Mode:       model.NormalizeScriptMode(model.ScriptMode(in.Mode)),
		Code:       in.Code,
	}
	if _, err := s.c.ScriptService.SaveRule(rule); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(rule)
}

func (s *Server) handleScriptUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		URL       string `json:"url"`
		Method    string `json:"method"`
		Wildcard  *bool  `json:"wildcard"`
		IsEnabled bool   `json:"isEnabled"`
		Mode      string `json:"mode"`
		Code      string `json:"code"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	rules, err := s.c.ScriptService.ListRules()
	if err != nil {
		return ErrorResult(err.Error())
	}
	var target *model.ScriptRule
	for _, r := range rules {
		if r.ID == in.ID {
			cp := r
			target = &cp
			break
		}
	}
	if target == nil {
		return ErrorResult("script not found: " + in.ID)
	}
	target.Name = in.Name
	target.URL = in.URL
	if strings.TrimSpace(in.Method) != "" {
		target.Method = strings.ToUpper(strings.TrimSpace(in.Method))
	}
	target.Enabled = in.IsEnabled
	target.Code = in.Code
	if strings.TrimSpace(in.Mode) != "" {
		target.Mode = model.NormalizeScriptMode(model.ScriptMode(in.Mode))
	}
	if in.Wildcard != nil {
		target.Wildcard = *in.Wildcard
	}
	if _, err := s.c.ScriptService.SaveRule(*target); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(target)
}

func (s *Server) handleScriptDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		IDs []string `json:"ids"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	for _, id := range in.IDs {
		if _, err := s.c.ScriptService.DeleteRule(id); err != nil {
			return ErrorResult(err.Error())
		}
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleScriptFramework(_ context.Context, _ json.RawMessage) ToolCallResult {
	return TextResult(askableScriptFrameworkDoc)
}

func (s *Server) handleScriptTemplate(_ context.Context, _ json.RawMessage) ToolCallResult {
	return TextResult(askableScriptTemplateDoc)
}

const askableScriptFrameworkDoc = `# Askable Python Script Framework
Askable executes Python 3 scripts on matched HTTP requests and responses.

## Entrypoint
Define a ` + "`handle(ctx)`" + ` function (or ` + "`onRequest(ctx)`" + ` / ` + "`onResponse(ctx)`" + `):
- ` + "`ctx[\"stage\"]`" + `: ` + "`\"request\"`" + ` or ` + "`\"response\"`" + `
- ` + "`ctx[\"method\"]`" + `: HTTP method (request stage)
- ` + "`ctx[\"url\"]`" + `: Full request URL
- ` + "`ctx[\"status\"]`" + `: HTTP status code (response stage)
- ` + "`ctx[\"headers\"]`" + `: Dict of HTTP headers (` + "`dict[str, str]`" + `)
- ` + "`ctx[\"body\"]`" + `: Base64-encoded body string (use ` + "`base64.b64decode`" + ` / ` + "`base64.b64encode`" + `)

Return the mutated ` + "`ctx`" + ` dict from ` + "`handle(ctx)`" + ` to apply changes to headers, status, or body.
`

const askableScriptTemplateDoc = `import base64
import json

def handle(ctx):
    # Stage is "request" or "response"
    if ctx.get("stage") == "request":
        ctx["headers"]["X-Askable-Script"] = "enabled"
    elif ctx.get("stage") == "response":
        raw = base64.b64decode(ctx.get("body", "") or "").decode("utf-8", errors="replace")
        # Modify raw body if needed, then re-encode:
        ctx["body"] = base64.b64encode(raw.encode("utf-8")).decode("ascii")
    return ctx
`

func findNewestRewriteRule(rules []model.RewriteRule, name, url string) model.RewriteRule {
	var best model.RewriteRule
	for _, r := range rules {
		if r.Name == name && r.URL == url && r.CreatedAt >= best.CreatedAt {
			best = r
		}
	}
	if best.ID == "" && len(rules) > 0 {
		return rules[len(rules)-1]
	}
	return best
}

func toStringSet(items []string) map[string]bool {
	set := make(map[string]bool, len(items))
	for _, it := range items {
		set[it] = true
	}
	return set
}

func objSchema(props map[string]any, required []string) map[string]any {
	s := map[string]any{
		"type": "object",
	}
	if len(props) > 0 {
		s["properties"] = props
	}
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}
