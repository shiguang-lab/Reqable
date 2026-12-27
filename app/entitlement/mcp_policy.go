package entitlement

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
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

const mcpClockRollbackToleranceSec = 300

type mcpQuotaRecord struct {
	day      string
	count    int
	lastUnix int64
	legacy   bool
}

func (m *Manager) effectiveMCPClockLocked() (int64, string) {
	nowUnix := m.now().UTC().Unix()
	if vUnix := m.verifier.LastObservedUnix(); vUnix > nowUnix+mcpClockRollbackToleranceSec {
		nowUnix = vUnix
	}
	return nowUnix, time.Unix(nowUnix, 0).UTC().Format("2006-01-02")
}

// advanceMCPDayLocked moves to a newer UTC day only when the clock has not rolled backwards.
// It returns true if in-memory state changed and should be persisted.
func (m *Manager) advanceMCPDayLocked(today string, nowUnix int64) bool {
	changed := false
	if m.mcpDay == "" {
		m.mcpDay = today
		changed = true
	} else if today > m.mcpDay && nowUnix+mcpClockRollbackToleranceSec >= m.mcpLastUnix {
		m.mcpDay = today
		m.mcpCount = 0
		changed = true
	}
	if nowUnix > m.mcpLastUnix {
		m.mcpLastUnix = nowUnix
		changed = true
	}
	return changed
}

func (m *Manager) mcpHMACKeyLocked() []byte {
	if m.mcpSecretLoaded && len(m.mcpSecret) > 0 {
		return m.mcpSecret
	}
	m.mcpSecretLoaded = true
	if m.quotaMirror != nil && m.quotaMirror.Load != nil {
		if raw, ok := m.quotaMirror.Load("hmac_key"); ok {
			if decoded, err := hex.DecodeString(strings.TrimSpace(raw)); err == nil && len(decoded) == 32 {
				m.mcpSecret = decoded
				return m.mcpSecret
			}
		}
		if m.quotaMirror.Save != nil {
			buf := make([]byte, 32)
			if _, err := rand.Read(buf); err == nil {
				if m.quotaMirror.Save("hmac_key", hex.EncodeToString(buf)) {
					m.mcpSecret = buf
					return m.mcpSecret
				}
			}
		}
	}
	m.mcpSecret = []byte(DeviceID())
	return m.mcpSecret
}

func (m *Manager) loadMCPQuotaLocked(today string, nowUnix int64, limit int) {
	if m.mcpLoaded {
		return
	}
	m.mcpLoaded = true
	m.mcpDay = today
	m.mcpCount = 0
	m.mcpLastUnix = nowUnix

	key := m.mcpHMACKeyLocked()
	var (
		fileRec    mcpQuotaRecord
		fileExists bool
		fileValid  bool
		mirRec     mcpQuotaRecord
		mirExists  bool
		mirValid   bool
	)

	if m.dataDir != "" {
		raw, err := os.ReadFile(filepath.Join(m.dataDir, ".mcp_quota"))
		if err == nil {
			fileExists = true
			fileRec, fileValid = parseMCPQuotaWithKey(string(raw), key)
		} else if !os.IsNotExist(err) {
			fileExists = true
			fileValid = false
		}
	}
	if m.quotaMirror != nil && m.quotaMirror.Load != nil {
		if raw, ok := m.quotaMirror.Load("state"); ok {
			mirExists = true
			mirRec, mirValid = parseMCPQuotaWithKey(raw, key)
		}
	}

	if !fileExists && !mirExists {
		return
	}

	// If any existing copy failed integrity verification, fail closed for the current day
	// and re-sign the locked state with the active key so the next UTC day recovers cleanly.
	if (fileExists && !fileValid) || (mirExists && !mirValid) {
		m.mcpCount = limit
		if fileValid && fileRec.day > m.mcpDay {
			m.mcpDay = fileRec.day
		}
		if mirValid && mirRec.day > m.mcpDay {
			m.mcpDay = mirRec.day
		}
		if fileValid && fileRec.lastUnix > m.mcpLastUnix {
			m.mcpLastUnix = fileRec.lastUnix
		}
		if mirValid && mirRec.lastUnix > m.mcpLastUnix {
			m.mcpLastUnix = mirRec.lastUnix
		}
		m.saveMCPQuotaLocked()
		return
	}

	merged := mcpQuotaRecord{}
	switch {
	case fileValid && mirValid:
		merged = mergeMCPQuotaRecords(fileRec, mirRec)
	case fileValid:
		merged = fileRec
	case mirValid:
		merged = mirRec
	}

	m.mcpDay = merged.day
	m.mcpCount = merged.count
	if merged.lastUnix > m.mcpLastUnix {
		m.mcpLastUnix = merged.lastUnix
	}
	// Immediately heal a deleted/missing copy or migrate a legacy v1 record.
	if merged.legacy || !fileExists || (m.quotaMirror != nil && m.quotaMirror.Save != nil && !mirExists) {
		m.saveMCPQuotaLocked()
	}
}

func mergeMCPQuotaRecords(a, b mcpQuotaRecord) mcpQuotaRecord {
	out := a
	if b.day > out.day {
		out.day = b.day
		out.count = b.count
	} else if b.day == out.day && b.count > out.count {
		out.count = b.count
	}
	if b.lastUnix > out.lastUnix {
		out.lastUnix = b.lastUnix
	}
	out.legacy = a.legacy || b.legacy
	return out
}

func (m *Manager) saveMCPQuotaLocked() {
	encoded := formatMCPQuotaWithKey(m.mcpDay, m.mcpCount, m.mcpLastUnix, m.mcpHMACKeyLocked())
	if m.dataDir != "" {
		_ = os.WriteFile(filepath.Join(m.dataDir, ".mcp_quota"), []byte(encoded), 0o600)
	}
	if m.quotaMirror != nil && m.quotaMirror.Save != nil {
		_ = m.quotaMirror.Save("state", encoded)
	}
}

// MCPQuotaSnapshot returns the current local MCP day, consumed count, and daily limit.
func (m *Manager) MCPQuotaSnapshot() (day string, used int, limit int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	limit = m.policy.QuotaLimit(QuotaMCPDailyCalls)
	if limit == UnlimitedQuota {
		return m.now().UTC().Format("2006-01-02"), 0, limit
	}
	nowUnix, today := m.effectiveMCPClockLocked()
	m.loadMCPQuotaLocked(today, nowUnix, limit)
	if m.advanceMCPDayLocked(today, nowUnix) {
		m.saveMCPQuotaLocked()
	}
	return m.mcpDay, m.mcpCount, limit
}

// ReconcileMCPQuota merges authoritative server-reported usage into local state (never lowering usage).
func (m *Manager) ReconcileMCPQuota(serverDay string, serverUsed int) {
	serverDay = strings.TrimSpace(serverDay)
	if serverDay == "" || serverUsed < 0 {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	limit := m.policy.QuotaLimit(QuotaMCPDailyCalls)
	if limit == UnlimitedQuota {
		return
	}
	nowUnix, today := m.effectiveMCPClockLocked()
	m.loadMCPQuotaLocked(today, nowUnix, limit)
	changed := m.advanceMCPDayLocked(today, nowUnix)
	if serverDay > m.mcpDay {
		m.mcpDay = serverDay
		m.mcpCount = serverUsed
		changed = true
	} else if serverDay == m.mcpDay && serverUsed > m.mcpCount {
		m.mcpCount = serverUsed
		changed = true
	}
	if changed {
		m.saveMCPQuotaLocked()
	}
}

func formatMCPQuota(day string, count int) string {
	return formatMCPQuotaWithKey(day, count, 0, []byte(DeviceID()))
}

func formatMCPQuotaWithKey(day string, count int, lastUnix int64, key []byte) string {
	msg := "v2:" + day + ":" + strconv.Itoa(count) + ":" + strconv.FormatInt(lastUnix, 10)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(msg))
	return msg + "." + hex.EncodeToString(mac.Sum(nil))
}

func parseMCPQuota(raw string) (string, int, bool) {
	rec, ok := parseMCPQuotaWithKey(raw, []byte(DeviceID()))
	if !ok {
		return "", 0, false
	}
	return rec.day, rec.count, true
}

func parseMCPQuotaWithKey(raw string, key []byte) (mcpQuotaRecord, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ".")
	if len(parts) != 2 {
		return mcpQuotaRecord{}, false
	}
	msg := parts[0]
	if strings.HasPrefix(msg, "v2:") {
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte(msg))
		if !hmac.Equal([]byte(parts[1]), []byte(hex.EncodeToString(mac.Sum(nil)))) {
			return mcpQuotaRecord{}, false
		}
		fields := strings.Split(msg, ":")
		if len(fields) != 4 || fields[1] == "" {
			return mcpQuotaRecord{}, false
		}
		count, err := strconv.Atoi(fields[2])
		if err != nil || count < 0 {
			return mcpQuotaRecord{}, false
		}
		lastUnix, err := strconv.ParseInt(fields[3], 10, 64)
		if err != nil || lastUnix < 0 {
			return mcpQuotaRecord{}, false
		}
		return mcpQuotaRecord{day: fields[1], count: count, lastUnix: lastUnix}, true
	}
	// Legacy v1 format ("day:count.hmac") signed with DeviceID().
	mac := hmac.New(sha256.New, []byte(DeviceID()))
	mac.Write([]byte(msg))
	if !hmac.Equal([]byte(parts[1]), []byte(hex.EncodeToString(mac.Sum(nil)))) {
		return mcpQuotaRecord{}, false
	}
	day, countText, ok := strings.Cut(msg, ":")
	if !ok || day == "" {
		return mcpQuotaRecord{}, false
	}
	count, err := strconv.Atoi(countText)
	if err != nil || count < 0 {
		return mcpQuotaRecord{}, false
	}
	return mcpQuotaRecord{day: day, count: count, legacy: true}, true
}
