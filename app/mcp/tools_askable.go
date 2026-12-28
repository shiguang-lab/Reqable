package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/askable/askable/app/service"
	"github.com/askable/askable/engine/model"
)

func (s *Server) registerAskableExtraTools() {
	// Proxy & CA
	s.register(Tool{
		Name:        "proxy_get_status",
		Description: "Get current Askable proxy status including running state, host, port, system proxy override, secondary proxy, SSL bypass hosts, and capture/rewrite flags.",
		InputSchema: objSchema(nil, nil),
	}, s.handleProxyGetStatus)

	s.register(Tool{
		Name:        "proxy_start",
		Description: "Start the Askable MITM proxy listener.",
		InputSchema: objSchema(nil, nil),
	}, s.handleProxyStart)

	s.register(Tool{
		Name:        "proxy_stop",
		Description: "Stop the Askable MITM proxy listener.",
		InputSchema: objSchema(nil, nil),
	}, s.handleProxyStop)

	s.register(Tool{
		Name:        "proxy_set_port",
		Description: "Change the Askable proxy listen port.",
		InputSchema: objSchema(map[string]any{
			"port": map[string]any{"type": "integer", "description": "TCP port (1-65535)."},
		}, []string{"port"}),
	}, s.handleProxySetPort)

	s.register(Tool{
		Name:        "proxy_set_secondary",
		Description: "Configure or clear the upstream secondary proxy URL (e.g. http://127.0.0.1:8888 or socks5://127.0.0.1:1080) to chain all proxied traffic. For remapping one domain to another host use `capture_mirror_save_rule`.",
		InputSchema: objSchema(map[string]any{
			"url": map[string]any{"type": "string", "description": "Upstream proxy URL, or empty string to disable."},
		}, []string{"url"}),
	}, s.handleProxySetSecondary)

	s.register(Tool{
		Name:        "proxy_set_ssl_bypass",
		Description: "Set host patterns that skip HTTPS TLS decryption (use for cert-pinned apps or hosts failing MITM). To block/suspend connections use `capture_gateway_save_rule`.",
		InputSchema: objSchema(map[string]any{
			"hosts": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}, []string{"hosts"}),
	}, s.handleProxySetSSLBypass)

	s.register(Tool{
		Name:        "ca_get_info",
		Description: "Get Askable root CA certificate status, file path, and system trust state.",
		InputSchema: objSchema(nil, nil),
	}, s.handleCAGetInfo)

	// Capture Management & Workbench
	s.register(Tool{
		Name:        "capture_clear",
		Description: "Clear captured traffic records (all, or filtered by domain or appKey).",
		InputSchema: objSchema(map[string]any{
			"domain": map[string]any{"type": "string", "description": "Optional domain/host to clear."},
			"appKey": map[string]any{"type": "string", "description": "Optional application key to clear."},
		}, nil),
	}, s.handleCaptureClear)

	s.register(Tool{
		Name:        "capture_record_delete",
		Description: "Delete specific captured traffic records by their numeric IDs.",
		InputSchema: objSchema(map[string]any{
			"ids": map[string]any{"type": "array", "items": map[string]any{"type": "integer"}},
		}, []string{"ids"}),
	}, s.handleCaptureRecordDelete)

	s.register(Tool{
		Name:        "capture_record_toggle_favorite",
		Description: "Mark or unmark a captured traffic record as favorite.",
		InputSchema: objSchema(map[string]any{
			"id":        map[string]any{"type": "integer"},
			"favorited": map[string]any{"type": "boolean"},
		}, []string{"id", "favorited"}),
	}, s.handleCaptureRecordToggleFavorite)

	s.register(Tool{
		Name:        "capture_record_toggle_bookmark",
		Description: "Add or remove a domain bookmark from a captured traffic record.",
		InputSchema: objSchema(map[string]any{
			"id":         map[string]any{"type": "integer"},
			"bookmarked": map[string]any{"type": "boolean"},
			"folderId":   map[string]any{"type": "string"},
		}, []string{"id", "bookmarked"}),
	}, s.handleCaptureRecordToggleBookmark)

	s.register(Tool{
		Name:        "capture_workbench_snapshot",
		Description: "Get the aggregated Workbench tree (devices, client applications, domains, and bookmarks) from captured traffic.",
		InputSchema: objSchema(nil, nil),
	}, s.handleCaptureWorkbenchSnapshot)

	// Live Breakpoint Resolution
	s.register(Tool{
		Name:        "capture_breakpoint_pending_list",
		Description: "List currently paused breakpoint hits waiting for manual resolution.",
		InputSchema: objSchema(nil, nil),
	}, s.handleBreakpointPendingList)

	s.register(Tool{
		Name:        "capture_breakpoint_resolve",
		Description: "Resume, modify, or abort a paused breakpoint hit.",
		InputSchema: objSchema(map[string]any{
			"hitId":      map[string]any{"type": "string", "description": "Pending breakpoint hit ID."},
			"action":     map[string]any{"type": "string", "description": "Resolution action: resume | abort."},
			"method":     map[string]any{"type": "string"},
			"url":        map[string]any{"type": "string"},
			"statusCode": map[string]any{"type": "integer"},
			"headers":    map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"body":       map[string]any{"type": "string"},
		}, []string{"hitId", "action"}),
	}, s.handleBreakpointResolve)

	// Gateway / Mirror / Throttling / SSL Proxy
	s.register(Tool{
		Name:        "capture_gateway_get_config",
		Description: "Get current Gateway configuration (allow/bypass/block/suspend rules).",
		InputSchema: objSchema(nil, nil),
	}, s.handleGatewayGetConfig)

	s.register(Tool{
		Name:        "capture_gateway_set_enabled",
		Description: "Enable or disable Gateway rules globally.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{"type": "boolean"},
		}, []string{"enabled"}),
	}, s.handleGatewaySetEnabled)

	s.register(Tool{
		Name:        "capture_gateway_save_rule",
		Description: "Create or update a connection-level Gateway rule (allow/bypass/block/suspend matching hosts/IPs, Ultra). Do NOT use for returning custom HTTP error JSON (use `capture_rewrite_create`) or skipping TLS decryption only (prefer `proxy_set_ssl_bypass`).",
		InputSchema: objSchema(map[string]any{
			"rule": map[string]any{
				"type":     "object",
				"required": []string{"name", "action"},
				"properties": map[string]any{
					"id":        map[string]any{"type": "string", "description": "Existing rule ID when updating."},
					"name":      map[string]any{"type": "string"},
					"folder":    map[string]any{"type": "string"},
					"enabled":   map[string]any{"type": "boolean"},
					"layer":     map[string]any{"type": "string", "enum": []string{"L4", "L7"}},
					"action":    map[string]any{"type": "string", "enum": []string{"allow", "bypass", "block", "block_in", "suspend", "suspend_in"}},
					"matchType": map[string]any{"type": "string", "enum": []string{"domain", "ip"}},
					"entries": map[string]any{
						"type": "array",
						"items": map[string]any{
							"type": "object",
							"properties": map[string]any{
								"enabled": map[string]any{"type": "boolean"},
								"host":    map[string]any{"type": "string", "description": "Domain or IP pattern (wildcards * and ?)."},
								"port":    map[string]any{"type": "string", "description": "Optional port filter."},
							},
						},
					},
				},
			},
		}, []string{"rule"}),
	}, s.handleGatewaySaveRule)

	s.register(Tool{
		Name:        "capture_gateway_delete_rule",
		Description: "Delete a Gateway rule by ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleGatewayDeleteRule)

	s.register(Tool{
		Name:        "capture_mirror_get_config",
		Description: "Get current Mirror configuration (domain-to-target upstream host mapping).",
		InputSchema: objSchema(nil, nil),
	}, s.handleMirrorGetConfig)

	s.register(Tool{
		Name:        "capture_mirror_set_enabled",
		Description: "Enable or disable Mirror rules globally.",
		InputSchema: objSchema(map[string]any{
			"enabled": map[string]any{"type": "boolean"},
		}, []string{"enabled"}),
	}, s.handleMirrorSetEnabled)

	s.register(Tool{
		Name:        "capture_mirror_save_rule",
		Description: "Create or update a Mirror rule to map an entire domain to another upstream host (e.g. prod -> staging, Ultra). Prefer this over `capture_rewrite_create` redirect for whole-domain switching; use `proxy_set_secondary` to route all traffic through an upstream proxy.",
		InputSchema: objSchema(map[string]any{
			"rule": map[string]any{
				"type":     "object",
				"required": []string{"domain", "target"},
				"properties": map[string]any{
					"id":         map[string]any{"type": "string", "description": "Existing rule ID when updating."},
					"name":       map[string]any{"type": "string"},
					"folder":     map[string]any{"type": "string"},
					"enabled":    map[string]any{"type": "boolean"},
					"domain":     map[string]any{"type": "string", "description": "Matched source domain (wildcards * and ?)."},
					"target":     map[string]any{"type": "string", "description": "Target upstream host."},
					"hostHeader": map[string]any{"type": "string", "enum": []string{"preserve", "connect", "mirror"}},
					"sni":        map[string]any{"type": "string", "enum": []string{"preserve", "connect", "mirror"}},
					"certCN":     map[string]any{"type": "string", "enum": []string{"preserve", "connect", "mirror"}},
				},
			},
		}, []string{"rule"}),
	}, s.handleMirrorSaveRule)

	s.register(Tool{
		Name:        "capture_mirror_delete_rule",
		Description: "Delete a Mirror rule by ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleMirrorDeleteRule)

	s.register(Tool{
		Name:        "capture_throttling_get_config",
		Description: "Get current network throttling configuration (latencyMs, downloadKbps, uploadKbps).",
		InputSchema: objSchema(nil, nil),
	}, s.handleThrottlingGetConfig)

	s.register(Tool{
		Name:        "capture_throttling_set_config",
		Description: "Configure network throttling (latencyMs, downloadKbps, uploadKbps, enabled).",
		InputSchema: objSchema(map[string]any{
			"enabled":      map[string]any{"type": "boolean"},
			"latencyMs":    map[string]any{"type": "integer"},
			"downloadKbps": map[string]any{"type": "integer"},
			"uploadKbps":   map[string]any{"type": "integer"},
		}, []string{"enabled"}),
	}, s.handleThrottlingSetConfig)

	s.register(Tool{
		Name:        "capture_ssl_proxy_get_config",
		Description: "Get SSL proxy profiles and active profile ID.",
		InputSchema: objSchema(nil, nil),
	}, s.handleSSLProxyGetConfig)

	s.register(Tool{
		Name:        "capture_ssl_proxy_set_config",
		Description: "Update SSL proxy interception/bypass profiles and active profile ID (Ultra). For quick host bypass list updates you can also use `proxy_set_ssl_bypass`.",
		InputSchema: objSchema(map[string]any{
			"activeProfileId": map[string]any{"type": "string"},
			"profiles": map[string]any{
				"type": "array",
				"items": map[string]any{
					"type":     "object",
					"required": []string{"id", "name", "mode", "rules"},
					"properties": map[string]any{
						"id":                map[string]any{"type": "string"},
						"name":              map[string]any{"type": "string"},
						"mode":              map[string]any{"type": "string", "enum": []string{"intercept", "bypass"}},
						"rules":             map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Domain patterns (wildcards * and ?)."},
						"hideBypassTraffic": map[string]any{"type": "boolean"},
						"locked":            map[string]any{"type": "boolean"},
					},
				},
			},
		}, nil),
	}, s.handleSSLProxySetConfig)

	// REST Execution & History
	s.register(Tool{
		Name:        "rest_http_send",
		Description: "EXECUTE an HTTP request immediately and return status, headers, body, and timing. Use this when you need the actual response. Do NOT confuse with `rest_http_create_from_url`/`rest_http_create_from_curl` (open UI tab only) or `collection_api_create` (save to collection only).",
		InputSchema: objSchema(map[string]any{
			"method":    map[string]any{"type": "string", "description": "HTTP method (default GET)."},
			"url":       map[string]any{"type": "string", "description": "Target URL."},
			"headers":   map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"body":      map[string]any{"type": "string"},
			"proxyMode": map[string]any{"type": "string", "description": "none | debug | system"},
			"sslVerify": map[string]any{"type": "boolean"},
		}, []string{"url"}),
	}, s.handleRestHTTPSend)

	s.register(Tool{
		Name:        "rest_grpc_reflect",
		Description: "Run gRPC server reflection on a target URL to discover services and methods.",
		InputSchema: objSchema(map[string]any{
			"url":       map[string]any{"type": "string"},
			"proxyMode": map[string]any{"type": "string"},
			"sslVerify": map[string]any{"type": "boolean"},
		}, []string{"url"}),
	}, s.handleRestGRPCReflect)

	s.register(Tool{
		Name:        "rest_grpc_invoke",
		Description: "Invoke a unary or streaming gRPC method with JSON payload.",
		InputSchema: objSchema(map[string]any{
			"url":       map[string]any{"type": "string"},
			"method":    map[string]any{"type": "string", "description": "package.Service/Method"},
			"body":      map[string]any{"type": "string", "description": "JSON request payload."},
			"headers":   map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"proxyMode":   map[string]any{"type": "string"},
			"sslVerify":   map[string]any{"type": "boolean"},
			"protoSource": map[string]any{"type": "string", "description": "reflection | local | spec"},
			"protoPath":   map[string]any{"type": "string", "description": "Local .proto path when protoSource is local or spec."},
			"importPaths": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
		}, []string{"url", "method"}),
	}, s.handleRestGRPCInvoke)

	s.register(Tool{
		Name:        "rest_history_list",
		Description: "List recent REST API execution history.",
		InputSchema: objSchema(nil, nil),
	}, s.handleRestHistoryList)

	// Environments & Specs
	s.register(Tool{
		Name:        "environment_list",
		Description: "List all environments and their variables.",
		InputSchema: objSchema(nil, nil),
	}, s.handleEnvironmentList)

	s.register(Tool{
		Name:        "environment_save",
		Description: "Create or update an environment and its variables.",
		InputSchema: objSchema(map[string]any{
			"environment": map[string]any{"type": "object"},
		}, []string{"environment"}),
	}, s.handleEnvironmentSave)

	s.register(Tool{
		Name:        "environment_select",
		Description: "Select the active environment by ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleEnvironmentSelect)

	s.register(Tool{
		Name:        "spec_list",
		Description: "List all saved Protobuf (.proto) specification files.",
		InputSchema: objSchema(nil, nil),
	}, s.handleSpecList)

	s.register(Tool{
		Name:        "spec_save",
		Description: "Create or update a Protobuf (.proto) specification file.",
		InputSchema: objSchema(map[string]any{
			"spec": map[string]any{"type": "object"},
		}, []string{"spec"}),
	}, s.handleSpecSave)

	s.register(Tool{
		Name:        "spec_delete",
		Description: "Delete a Protobuf (.proto) specification file by ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleSpecDelete)

	// Script Validation
	s.register(Tool{
		Name:        "script_validate",
		Description: "Validate Python script syntax using the local Python 3 interpreter.",
		InputSchema: objSchema(map[string]any{
			"code": map[string]any{"type": "string"},
		}, []string{"code"}),
	}, s.handleScriptValidate)

	// Toolbox
	s.register(Tool{
		Name:        "toolbox_hash",
		Description: "Compute a cryptographic hash (md5, sha1, sha256, sha512).",
		InputSchema: objSchema(map[string]any{
			"algorithm": map[string]any{"type": "string"},
			"input":     map[string]any{"type": "string"},
		}, []string{"algorithm", "input"}),
	}, s.handleToolboxHash)

	s.register(Tool{
		Name:        "toolbox_hmac",
		Description: "Compute an HMAC digest (md5, sha1, sha256, sha512).",
		InputSchema: objSchema(map[string]any{
			"algorithm": map[string]any{"type": "string"},
			"key":       map[string]any{"type": "string"},
			"input":     map[string]any{"type": "string"},
		}, []string{"algorithm", "key", "input"}),
	}, s.handleToolboxHmac)

	s.register(Tool{
		Name:        "toolbox_transform",
		Description: "Encode or decode text (base64, base64url, url, hex, unicode, json).",
		InputSchema: objSchema(map[string]any{
			"operation": map[string]any{"type": "string", "description": "encode | decode"},
			"algorithm": map[string]any{"type": "string", "description": "base64 | base64url | url | hex | unicode | json"},
			"input":     map[string]any{"type": "string"},
		}, []string{"operation", "algorithm", "input"}),
	}, s.handleToolboxTransform)

	s.register(Tool{
		Name:        "toolbox_aes",
		Description: "Encrypt or decrypt text with AES (AES-CBC / AES-GCM / AES-CFB / AES-CTR / AES-ECB / AES-OFB / AES-SIC).",
		InputSchema: objSchema(map[string]any{
			"operation":      map[string]any{"type": "string", "description": "encrypt | decrypt"},
			"algorithm":      map[string]any{"type": "string", "description": "AES-CBC | AES-GCM | AES-CFB | AES-CTR | AES-ECB | AES-OFB | AES-SIC"},
			"key":            map[string]any{"type": "string"},
			"iv":             map[string]any{"type": "string"},
			"input":          map[string]any{"type": "string"},
			"outputEncoding": map[string]any{"type": "string", "description": "base64 | hex"},
		}, []string{"operation", "algorithm", "key", "input"}),
	}, s.handleToolboxAES)

	s.register(Tool{
		Name:        "toolbox_uuid",
		Description: "Generate a random UUID v4.",
		InputSchema: objSchema(nil, nil),
	}, s.handleToolboxUUID)

	s.register(Tool{
		Name:        "toolbox_timestamp",
		Description: "Parse a Unix timestamp or ISO date string, or return current timestamp when empty.",
		InputSchema: objSchema(map[string]any{
			"value": map[string]any{"type": "string"},
		}, nil),
	}, s.handleToolboxTimestamp)

	s.register(Tool{
		Name:        "toolbox_ip_lookup",
		Description: "Look up IP geolocation/ASN details for a target IP/domain, or current public IP when target is empty.",
		InputSchema: objSchema(map[string]any{
			"target": map[string]any{"type": "string"},
		}, nil),
	}, s.handleToolboxIPLookup)
}

func (s *Server) handleProxyGetStatus(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.c.ProxyService.GetStatus())
}

func (s *Server) handleProxyStart(_ context.Context, _ json.RawMessage) ToolCallResult {
	st, err := s.c.ProxyService.Start()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(st)
}

func (s *Server) handleProxyStop(_ context.Context, _ json.RawMessage) ToolCallResult {
	st, err := s.c.ProxyService.Stop()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(st)
}

func (s *Server) handleProxySetPort(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Port int `json:"port"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	st, err := s.c.ProxyService.SetPort(in.Port)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(st)
}

func (s *Server) handleProxySetSecondary(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		URL string `json:"url"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	st, err := s.c.ProxyService.SetSecondaryProxy(in.URL)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(st)
}

func (s *Server) handleProxySetSSLBypass(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Hosts []string `json:"hosts"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	st, err := s.c.ProxyService.SetSSLBypassHosts(in.Hosts)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(st)
}

func (s *Server) handleCAGetInfo(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.c.ProxyService.GetCAInfo())
}

func (s *Server) handleCaptureClear(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Domain string `json:"domain"`
		AppKey string `json:"appKey"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	switch {
	case strings.TrimSpace(in.Domain) != "":
		s.c.CaptureService.ClearDomain(in.Domain)
	case strings.TrimSpace(in.AppKey) != "":
		s.c.CaptureService.ClearByApp(in.AppKey)
	default:
		s.c.CaptureService.ClearTraffic()
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleCaptureRecordDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		IDs []int64 `json:"ids"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	strIDs := make([]string, len(in.IDs))
	for i, id := range in.IDs {
		strIDs[i] = strconv.FormatInt(id, 10)
	}
	s.c.CaptureService.DeleteRecords(strIDs)
	return JSONResult(map[string]any{"ok": true, "deleted": len(strIDs)})
}

func (s *Server) handleCaptureRecordToggleFavorite(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID        int64 `json:"id"`
		Favorited bool  `json:"favorited"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.c.CaptureService.ToggleFavorite(strconv.FormatInt(in.ID, 10), in.Favorited); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleCaptureRecordToggleBookmark(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID         int64  `json:"id"`
		Bookmarked bool   `json:"bookmarked"`
		FolderID   string `json:"folderId"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if err := s.c.CaptureService.ToggleBookmark(strconv.FormatInt(in.ID, 10), in.Bookmarked, in.FolderID); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleCaptureWorkbenchSnapshot(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.c.CaptureService.QueryTraffic(model.FilterQuery{}).Workbench)
}

func (s *Server) handleBreakpointPendingList(_ context.Context, _ json.RawMessage) ToolCallResult {
	return s.exportJSON(s.c.ProxyService.ListPendingBreakpoints())
}

func (s *Server) handleBreakpointResolve(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[model.BreakpointResolution](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.HitID) == "" {
		return ErrorResult("hitId is required")
	}
	ok := s.c.ProxyService.ResolveBreakpoint(in)
	if !ok {
		return ErrorResult("pending breakpoint hit not found: " + in.HitID)
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleGatewayGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	return s.exportJSON(map[string]any{"enabled": cfg.GatewayEnabled, "rules": cfg.GatewayRules})
}

func (s *Server) handleGatewaySetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.updateInterception(func(c *model.InterceptionConfig) {
		c.GatewayEnabled = in.Enabled
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "enabled": cfg.GatewayEnabled})
}

func (s *Server) handleGatewaySaveRule(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Rule model.GatewayRule `json:"rule"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if in.Rule.ID == "" {
		in.Rule.ID = fmt.Sprintf("gw_%d", time.Now().UnixNano())
	}
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		replaced := false
		for i := range c.GatewayRules {
			if c.GatewayRules[i].ID == in.Rule.ID {
				c.GatewayRules[i] = in.Rule
				replaced = true
				break
			}
		}
		if !replaced {
			c.GatewayRules = append(c.GatewayRules, in.Rule)
		}
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(in.Rule)
}

func (s *Server) handleGatewayDeleteRule(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		kept := make([]model.GatewayRule, 0, len(c.GatewayRules))
		for _, g := range c.GatewayRules {
			if g.ID != in.ID {
				kept = append(kept, g)
			}
		}
		c.GatewayRules = kept
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleMirrorGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	return s.exportJSON(map[string]any{"enabled": cfg.MirrorEnabled, "rules": cfg.MirrorRules})
}

func (s *Server) handleMirrorSetEnabled(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Enabled bool `json:"enabled"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.updateInterception(func(c *model.InterceptionConfig) {
		c.MirrorEnabled = in.Enabled
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "enabled": cfg.MirrorEnabled})
}

func (s *Server) handleMirrorSaveRule(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Rule model.MirrorRule `json:"rule"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	rule := model.NormalizeMirrorRule(in.Rule)
	if rule.ID == "" {
		rule.ID = fmt.Sprintf("mirror_%d", time.Now().UnixNano())
	}
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		replaced := false
		for i := range c.MirrorRules {
			if c.MirrorRules[i].ID == rule.ID {
				c.MirrorRules[i] = rule
				replaced = true
				break
			}
		}
		if !replaced {
			c.MirrorRules = append(c.MirrorRules, rule)
		}
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(rule)
}

func (s *Server) handleMirrorDeleteRule(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, err := s.updateInterception(func(c *model.InterceptionConfig) {
		kept := make([]model.MirrorRule, 0, len(c.MirrorRules))
		for _, m := range c.MirrorRules {
			if m.ID != in.ID {
				kept = append(kept, m)
			}
		}
		c.MirrorRules = kept
	}); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleThrottlingGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.c.ProxyService.GetInterceptionConfig().Throttling)
}

func (s *Server) handleThrottlingSetConfig(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[model.ThrottlingConfig](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.updateInterception(func(c *model.InterceptionConfig) {
		c.Throttling = in
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(cfg.Throttling)
}

func (s *Server) handleSSLProxyGetConfig(_ context.Context, _ json.RawMessage) ToolCallResult {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	return JSONResult(map[string]any{
		"activeProfileId": cfg.SSLProxyActiveID,
		"profiles":        cfg.SSLProxyProfiles,
	})
}

func (s *Server) handleSSLProxySetConfig(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ActiveProfileID string                  `json:"activeProfileId"`
		Profiles        []model.SSLProxyProfile `json:"profiles"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	cfg, err := s.updateInterception(func(c *model.InterceptionConfig) {
		if in.ActiveProfileID != "" {
			c.SSLProxyActiveID = in.ActiveProfileID
		}
		if in.Profiles != nil {
			c.SSLProxyProfiles = in.Profiles
		}
	})
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{
		"activeProfileId": cfg.SSLProxyActiveID,
		"profiles":        cfg.SSLProxyProfiles,
	})
}

func (s *Server) handleRestHTTPSend(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[service.RestHTTPInput](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.URL) == "" {
		return ErrorResult("url is required")
	}
	if strings.TrimSpace(in.Method) == "" {
		in.Method = "GET"
	}
	out := s.c.RestService.SendHTTP(in)
	return s.exportJSON(out)
}

func (s *Server) handleRestGRPCReflect(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[service.GrpcReflectInput](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.RestService.ReflectGrpc(in))
}

func (s *Server) handleRestGRPCInvoke(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[service.GrpcInvokeInput](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return s.exportJSON(s.c.RestService.InvokeGrpc(in))
}

func (s *Server) handleRestHistoryList(_ context.Context, _ json.RawMessage) ToolCallResult {
	items, err := s.c.WorkspaceService.ListRestHistory()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(items)
}

func (s *Server) handleEnvironmentList(_ context.Context, _ json.RawMessage) ToolCallResult {
	items, err := s.c.WorkspaceService.ListEnvironments()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(items)
}

func (s *Server) handleEnvironmentSave(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Environment model.Environment `json:"environment"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	items, err := s.c.WorkspaceService.ListEnvironments()
	if err != nil {
		return ErrorResult(err.Error())
	}
	env := in.Environment
	if env.ID == "" {
		env.ID = fmt.Sprintf("env_%d", time.Now().UnixNano())
	}
	replaced := false
	for i := range items {
		if items[i].ID == env.ID {
			items[i] = env
			replaced = true
			break
		}
	}
	if !replaced {
		items = append(items, env)
	}
	if err := s.c.WorkspaceService.SaveEnvironments(items); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(env)
}

func (s *Server) handleEnvironmentSelect(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	items, err := s.c.WorkspaceService.ListEnvironments()
	if err != nil {
		return ErrorResult(err.Error())
	}
	found := false
	for i := range items {
		items[i].Selected = items[i].ID == in.ID
		if items[i].Selected {
			found = true
		}
	}
	if !found && in.ID != "" {
		return ErrorResult("environment not found: " + in.ID)
	}
	if err := s.c.WorkspaceService.SaveEnvironments(items); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true, "selectedId": in.ID})
}

func (s *Server) handleSpecList(_ context.Context, _ json.RawMessage) ToolCallResult {
	specs, err := s.c.WorkspaceService.ListSpecs()
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(specs)
}

func (s *Server) handleSpecSave(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Spec model.SavedSpecFile `json:"spec"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if in.Spec.ID == "" {
		in.Spec.ID = fmt.Sprintf("spec_%d", time.Now().UnixNano())
	}
	specs, err := s.c.WorkspaceService.SaveSpec(in.Spec)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(specs)
}

func (s *Server) handleSpecDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	specs, err := s.c.WorkspaceService.DeleteSpec(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(specs)
}

func (s *Server) handleScriptValidate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Code string `json:"code"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ScriptService.Validate(in.Code))
}

func (s *Server) handleToolboxHash(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Algorithm string `json:"algorithm"`
		Input     string `json:"input"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ToolboxService.Hash(in.Algorithm, in.Input))
}

func (s *Server) handleToolboxHmac(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Algorithm string `json:"algorithm"`
		Key       string `json:"key"`
		Input     string `json:"input"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ToolboxService.Hmac(in.Algorithm, in.Key, in.Input))
}

func (s *Server) handleToolboxTransform(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Operation string `json:"operation"`
		Algorithm string `json:"algorithm"`
		Input     string `json:"input"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ToolboxService.Transform(in.Operation, in.Algorithm, in.Input))
}

func (s *Server) handleToolboxAES(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Operation      string `json:"operation"`
		Algorithm      string `json:"algorithm"`
		Key            string `json:"key"`
		IV             string `json:"iv"`
		Input          string `json:"input"`
		OutputEncoding string `json:"outputEncoding"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ToolboxService.AES(in.Operation, in.Algorithm, in.Key, in.IV, in.Input, in.OutputEncoding))
}

func (s *Server) handleToolboxUUID(_ context.Context, _ json.RawMessage) ToolCallResult {
	return JSONResult(s.c.ToolboxService.UUID())
}

func (s *Server) handleToolboxTimestamp(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Value string `json:"value"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	return JSONResult(s.c.ToolboxService.ParseTimestamp(in.Value))
}

func (s *Server) handleToolboxIPLookup(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Target string `json:"target"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.Target) == "" {
		ip, err := s.c.ToolboxService.CurrentPublicIP()
		if err != nil {
			return ErrorResult(err.Error())
		}
		return JSONResult(map[string]any{"ip": ip})
	}
	return JSONResult(s.c.ToolboxService.LookupIP(in.Target))
}
