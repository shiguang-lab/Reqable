package entitlement

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type mcpClass int

const (
	mcpToolUnknown mcpClass = iota
	mcpToolRead
	mcpToolWrite
	mcpToolAdvanced
)

var mcpReadTools = map[string]struct{}{
	"tab_list": {}, "capture_record_filter": {}, "capture_record_get_by_id": {},
	"capture_record_generate_curl": {}, "proxy_get_status": {}, "ca_get_info": {},
	"capture_workbench_snapshot": {}, "rest_history_list": {}, "environment_list": {},
	"spec_list": {}, "collection_list": {}, "collection_structure": {}, "collection_get": {},
	"collection_folder_get": {}, "collection_api_get": {}, "collection_api_generate_curl": {},
	"toolbox_hash": {}, "toolbox_transform": {}, "toolbox_uuid": {}, "toolbox_timestamp": {},
	"toolbox_ip_lookup": {}, "script_framework": {}, "script_template": {},
	"capture_rewrite_get_config": {}, "capture_rewrite_get_by_id": {},
	"capture_breakpoint_get_config": {}, "capture_breakpoint_get_by_id": {},
	"capture_breakpoint_pending_list": {}, "capture_gateway_get_config": {},
	"capture_mirror_get_config": {}, "capture_throttling_get_config": {},
	"capture_ssl_proxy_get_config": {}, "capture_script_get_config": {},
	"capture_script_get_by_id": {},
}

var mcpWriteTools = map[string]struct{}{
	"proxy_set": {}, "proxy_start": {}, "proxy_stop": {}, "proxy_set_port": {},
	"proxy_set_secondary": {}, "proxy_set_ssl_bypass": {}, "capture_live_set_enabled": {},
	"capture_record_compose": {}, "capture_record_collection_add": {},
	"capture_rewrite_set_enabled": {}, "capture_rewrite_create": {}, "capture_rewrite_update": {},
	"capture_rewrite_delete": {}, "capture_clear": {}, "capture_record_delete": {},
	"capture_record_toggle_favorite": {}, "capture_record_toggle_bookmark": {},
	"rest_http_send": {}, "rest_grpc_reflect": {}, "rest_grpc_invoke": {},
	"environment_save": {}, "environment_select": {}, "spec_save": {}, "spec_delete": {},
	"script_validate": {}, "toolbox_hmac": {}, "toolbox_aes": {},
	"collection_create": {}, "collection_update": {}, "collection_delete": {},
	"collection_folder_create": {}, "collection_api_add": {}, "collection_api_create": {},
	"collection_api_update": {}, "collection_api_delete": {},
	"rest_http_create_from_url": {}, "rest_http_create_from_curl": {}, "rest_http_update": {},
	"rest_websocket_create_from_url": {}, "rest_websocket_update": {},
	"rest_grpc_update": {}, "rest_raw_update": {},
}

var mcpAdvancedTools = map[string]struct{}{
	"capture_breakpoint_set_enabled": {}, "capture_breakpoint_create": {},
	"capture_breakpoint_update": {}, "capture_breakpoint_delete": {},
	"capture_breakpoint_resolve": {}, "capture_gateway_set_enabled": {},
	"capture_gateway_save_rule": {}, "capture_gateway_delete_rule": {},
	"capture_mirror_set_enabled": {}, "capture_mirror_save_rule": {},
	"capture_mirror_delete_rule": {}, "capture_script_set_enabled": {},
	"capture_script_create": {}, "capture_script_update": {}, "capture_script_delete": {},
	"capture_throttling_set_config": {}, "capture_ssl_proxy_set_config": {},
}

func mcpToolClass(name string) mcpClass {
	if _, ok := mcpReadTools[name]; ok {
		return mcpToolRead
	}
	if _, ok := mcpWriteTools[name]; ok {
		return mcpToolWrite
	}
	if _, ok := mcpAdvancedTools[name]; ok {
		return mcpToolAdvanced
	}
	return mcpToolUnknown
}

func (m *Manager) loadMCPQuotaLocked(today string, limit int) {
	if m.mcpLoaded {
		return
	}
	m.mcpLoaded = true
	m.mcpDay = today
	m.mcpCount = 0
	if m.dataDir == "" {
		return
	}
	raw, err := os.ReadFile(filepath.Join(m.dataDir, ".mcp_quota"))
	if err != nil {
		if !os.IsNotExist(err) {
			m.mcpCount = limit
		}
		return
	}
	day, count, ok := parseMCPQuota(string(raw))
	if !ok {
		m.mcpCount = limit
		return
	}
	if day == today {
		m.mcpCount = count
	}
}

func (m *Manager) saveMCPQuotaLocked() {
	if m.dataDir == "" {
		return
	}
	_ = os.WriteFile(filepath.Join(m.dataDir, ".mcp_quota"), []byte(formatMCPQuota(m.mcpDay, m.mcpCount)), 0o600)
}

func formatMCPQuota(day string, count int) string {
	msg := day + ":" + strconv.Itoa(count)
	mac := hmac.New(sha256.New, []byte(DeviceID()))
	mac.Write([]byte(msg))
	return msg + "." + hex.EncodeToString(mac.Sum(nil))
}

func parseMCPQuota(raw string) (string, int, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ".")
	if len(parts) != 2 {
		return "", 0, false
	}
	mac := hmac.New(sha256.New, []byte(DeviceID()))
	mac.Write([]byte(parts[0]))
	if !hmac.Equal([]byte(parts[1]), []byte(hex.EncodeToString(mac.Sum(nil)))) {
		return "", 0, false
	}
	day, countText, ok := strings.Cut(parts[0], ":")
	if !ok || day == "" {
		return "", 0, false
	}
	count, err := strconv.Atoi(countText)
	if err != nil || count < 0 {
		return "", 0, false
	}
	return day, count, true
}
