package service

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"os/exec"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/storage"
)

// ScriptService manages Python interception/codec scripts and exposes the runtime environment.
type ScriptService struct {
	store       *storage.Store
	bus         *eventbus.Bus
	proxy       *proxy.Server
	captureMgr  *capture.Manager
	entitlement *entitlement.Manager
}

// SetEntitlement attaches the entitlement manager for script rule quota checks.
func (s *ScriptService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// ScriptEnvironment describes the local Python runtime used by script rules.
type ScriptEnvironment struct {
	PythonPath string `json:"pythonPath"`
	Version    string `json:"version"`
	Available  bool   `json:"available"`
	Message    string `json:"message"`
}

// ScriptValidation is the result of validating Python source.
type ScriptValidation struct {
	OK      bool   `json:"ok"`
	Message string `json:"message"`
}

// ScriptShortCircuitUI summarizes a short-circuit synthetic response for DryRun preview.
type ScriptShortCircuitUI struct {
	StatusCode int               `json:"statusCode"`
	Headers    map[string]string `json:"headers,omitempty"`
	BodyText   string            `json:"bodyText,omitempty"`
}

// ScriptDryRunResult holds the non-destructive output of testing a script against a record.
type ScriptDryRunResult struct {
	OK           bool                   `json:"ok"`
	Error        string                 `json:"error,omitempty"`
	WireModified bool                   `json:"wireModified"`
	WireURL      string                 `json:"wireUrl,omitempty"`
	WireBodyText string                 `json:"wireBodyText,omitempty"`
	ShortCircuit *ScriptShortCircuitUI  `json:"shortCircuit,omitempty"`
	Decoded      *model.DecodedPayload  `json:"decoded,omitempty"`
	Logs         []model.ScriptLogEntry `json:"logs,omitempty"`
}

// NewScriptService constructs a ScriptService.
func NewScriptService(store *storage.Store, bus *eventbus.Bus, proxySrv *proxy.Server, captureMgr *capture.Manager) *ScriptService {
	return &ScriptService{store: store, bus: bus, proxy: proxySrv, captureMgr: captureMgr}
}

// ReloadFromStore reapplies script rules saved on disk.
func (s *ScriptService) ReloadFromStore() error {
	items, err := s.store.LoadScriptRules()
	if err != nil {
		return err
	}
	if items == nil {
		items = []model.ScriptRule{}
	}
	s.syncConfig(items)
	return nil
}

// ListRules returns all persisted script rules.
func (s *ScriptService) ListRules() ([]model.ScriptRule, error) {
	items, err := s.store.LoadScriptRules()
	if err != nil {
		return []model.ScriptRule{}, err
	}
	if items == nil {
		items = []model.ScriptRule{}
	}
	return items, nil
}

// SaveRule inserts or updates a script rule and applies it to the live interception config.
func (s *ScriptService) SaveRule(rule model.ScriptRule) ([]model.ScriptRule, error) {
	items, err := s.store.LoadScriptRules()
	if err != nil {
		return []model.ScriptRule{}, err
	}
	if rule.ID == "" {
		rule.ID = fmt.Sprintf("script_%d", time.Now().UnixMilli())
	}
	rule.Mode = model.NormalizeScriptMode(rule.Mode)
	found := false
	for i := range items {
		if items[i].ID == rule.ID {
			items[i] = rule
			found = true
			break
		}
	}
	if !found {
		items = append(items, rule)
	}
	if s.entitlement != nil {
		if err := s.entitlement.CheckQuota(entitlement.QuotaScriptActiveRules, countEnabledScripts(items)); err != nil {
			return items, err
		}
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].Name < items[j].Name })
	if err := s.store.SaveScriptRules(items); err != nil {
		return items, err
	}
	s.syncConfig(items)
	return items, nil
}

// DeleteRule removes a script rule and updates the live interception config.
func (s *ScriptService) DeleteRule(id string) ([]model.ScriptRule, error) {
	items, err := s.store.LoadScriptRules()
	if err != nil {
		return []model.ScriptRule{}, err
	}
	next := make([]model.ScriptRule, 0, len(items))
	for _, item := range items {
		if item.ID != id {
			next = append(next, item)
		}
	}
	if err := s.store.SaveScriptRules(next); err != nil {
		return next, err
	}
	s.syncConfig(next)
	return next, nil
}

// SetEnabled toggles all script interception without mutating individual rules.
func (s *ScriptService) SetEnabled(enabled bool) (model.InterceptionConfig, error) {
	cfg := s.proxy.Interception().GetConfig()
	cfg.ScriptEnabled = enabled
	s.proxy.Interception().SetConfig(cfg)
	if err := s.store.SaveInterceptionConfig(cfg); err != nil {
		return cfg, err
	}
	s.bus.Emit("interception:updated", cfg)
	return cfg, nil
}

// DecodeRecord runs a stateless script rule (inspect / on_demand / mutate) on-demand
// against an already-captured TrafficRecord without altering its wire fields.
func (s *ScriptService) DecodeRecord(recordID, ruleID string) (*model.TrafficRecord, error) {
	if s.captureMgr == nil {
		return nil, fmt.Errorf("capture manager unavailable")
	}
	rec, ok := s.captureMgr.GetByID(recordID)
	if !ok || rec == nil {
		return nil, fmt.Errorf("未找到抓包记录: %s", recordID)
	}
	items, err := s.ListRules()
	if err != nil {
		return nil, err
	}
	var rule *model.ScriptRule
	for i := range items {
		if items[i].ID == ruleID {
			cp := items[i]
			rule = &cp
			break
		}
	}
	if rule == nil {
		return nil, fmt.Errorf("未找到脚本规则: %s", ruleID)
	}
	mode := model.NormalizeScriptMode(rule.Mode)
	if mode == model.ScriptModeMitmCodec {
		return nil, fmt.Errorf("该规则为双轨实时编解码模式（依赖抓包时实时协商密钥），无法对未拦截的历史请求事后解密；请开启规则后重新触发请求")
	}

	runReq := rule.OnRequest || (!rule.OnRequest && !rule.OnResponse)
	runResp := rule.OnResponse && (rec.StatusCode > 0 || len(rec.RespBody) > 0 || rec.RespBodyText != "")

	if runReq {
		hdr := entriesToHTTPHeader(rec.ReqHeaders)
		body := recordBodyBytes(rec.ReqBody, rec.ReqBodyText)
		res, execErr := rules.RunRuleOnSnapshot(*rule, "request", rec.Method, rec.URL, hdr, body, 0, true)
		if len(res.Logs) > 0 {
			rec.ScriptLogs = append(rec.ScriptLogs, res.Logs...)
			s.bus.Emit("script:logs", res.Logs)
		}
		if execErr != nil {
			s.captureMgr.ForceUpsert(rec)
			return rec, execErr
		}
		if res.Decoded != nil {
			rec.ReqDecoded = res.Decoded
		}
		appendUniqueMatchedRules(&rec.MatchedRules, res.MatchedRules)
	}

	if runResp {
		hdr := entriesToHTTPHeader(rec.RespHeaders)
		body := recordBodyBytes(rec.RespBody, rec.RespBodyText)
		res, execErr := rules.RunRuleOnSnapshot(*rule, "response", rec.Method, rec.URL, hdr, body, rec.StatusCode, true)
		if len(res.Logs) > 0 {
			rec.ScriptLogs = append(rec.ScriptLogs, res.Logs...)
			s.bus.Emit("script:logs", res.Logs)
		}
		if execErr != nil {
			s.captureMgr.ForceUpsert(rec)
			return rec, execErr
		}
		if res.Decoded != nil {
			rec.RespDecoded = res.Decoded
		}
		appendUniqueMatchedRules(&rec.MatchedRules, res.MatchedRules)
	}

	rec.UpdatedAt = time.Now()
	s.captureMgr.ForceUpsert(rec)
	if rec.ReqRaw == "" {
		rec.ReqRaw = proxy.BuildRecordRawReq(rec)
	}
	if rec.RespRaw == "" {
		rec.RespRaw = proxy.BuildRecordRawResp(rec)
	}
	return rec, nil
}

// DryRun tests unsaved script code against a captured TrafficRecord (or sample payload)
// without modifying the record or live proxy traffic.
func (s *ScriptService) DryRun(code, stage, modeStr, recordID string) ScriptDryRunResult {
	if strings.TrimSpace(code) == "" {
		return ScriptDryRunResult{Error: "脚本代码不能为空"}
	}
	if stage != "response" {
		stage = "request"
	}
	mode := model.NormalizeScriptMode(model.ScriptMode(modeStr))
	method := "POST"
	rawURL := "https://example.com/api/demo"
	hdrs := http.Header{"Content-Type": []string{"application/json"}}
	body := []byte(`{"demo":"hello"}`)
	status := 0
	if stage == "response" {
		status = 200
	}

	if recordID != "" && s.captureMgr != nil {
		if rec, ok := s.captureMgr.GetByID(recordID); ok && rec != nil {
			method = rec.Method
			rawURL = rec.URL
			if stage == "request" {
				hdrs = entriesToHTTPHeader(rec.ReqHeaders)
				body = recordBodyBytes(rec.ReqBody, rec.ReqBodyText)
			} else {
				hdrs = entriesToHTTPHeader(rec.RespHeaders)
				body = recordBodyBytes(rec.RespBody, rec.RespBodyText)
				status = rec.StatusCode
			}
		}
	}

	rule := model.ScriptRule{
		ID:         "dry_run",
		Name:       "试跑预览",
		Method:     method,
		URL:        rawURL,
		Enabled:    true,
		OnRequest:  stage == "request",
		OnResponse: stage == "response",
		Mode:       mode,
		Code:       code,
	}
	forceRO := mode == model.ScriptModeInspect || mode == model.ScriptModeOnDemand
	res, err := rules.RunRuleOnSnapshot(rule, stage, method, rawURL, hdrs, body, status, forceRO)
	out := ScriptDryRunResult{
		OK:           err == nil,
		WireModified: res.WireModified,
		Decoded:      res.Decoded,
		Logs:         res.Logs,
	}
	if err != nil {
		out.Error = err.Error()
		return out
	}
	if utf8.Valid(res.Body) {
		out.WireBodyText = string(res.Body)
	} else {
		out.WireBodyText = fmt.Sprintf("<binary %d bytes>", len(res.Body))
	}
	if res.ShortCircuit != nil {
		scHdrs := make(map[string]string, len(res.ShortCircuit.Headers))
		for k, v := range res.ShortCircuit.Headers {
			if len(v) > 0 {
				scHdrs[k] = v[0]
			}
		}
		scBody := ""
		if utf8.Valid(res.ShortCircuit.Body) {
			scBody = string(res.ShortCircuit.Body)
		} else {
			scBody = fmt.Sprintf("<binary %d bytes>", len(res.ShortCircuit.Body))
		}
		out.ShortCircuit = &ScriptShortCircuitUI{
			StatusCode: res.ShortCircuit.StatusCode,
			Headers:    scHdrs,
			BodyText:   scBody,
		}
	}
	return out
}

// ListStoreEntries returns all persisted cross-request script KV store entries.
func (s *ScriptService) ListStoreEntries() []rules.ScriptStoreEntry {
	return rules.DefaultScriptKVStore().Entries()
}

// ClearStore clears all persisted cross-request script KV store entries.
func (s *ScriptService) ClearStore() []rules.ScriptStoreEntry {
	rules.DefaultScriptKVStore().Clear()
	return []rules.ScriptStoreEntry{}
}

// Validate checks Python syntax without executing user code.
func (s *ScriptService) Validate(code string) ScriptValidation {
	path := rules.ResolvePythonExecutable()
	if _, err := exec.LookPath(path); err != nil {
		return ScriptValidation{Message: "未找到 Python，请安装 Python 3 后再运行脚本规则"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, "-c", "import sys\ncompile(sys.stdin.read(), '<askable>', 'exec')\n")
	cmd.Stdin = strings.NewReader(code)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return ScriptValidation{Message: strings.TrimSpace(out.String())}
	}
	return ScriptValidation{OK: true, Message: "语法检查通过"}
}

// Environment reports the local Python runtime used by script rules.
func (s *ScriptService) Environment() ScriptEnvironment {
	path := rules.ResolvePythonExecutable()
	if _, err := exec.LookPath(path); err != nil {
		return ScriptEnvironment{Message: "Python 不可用；脚本规则已保存但不会执行"}
	}
	rules.SetPythonExecutable(path)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, path, "--version").CombinedOutput()
	if err != nil {
		return ScriptEnvironment{PythonPath: path, Message: "无法获取 Python 版本"}
	}
	return ScriptEnvironment{
		PythonPath: path,
		Version:    strings.TrimSpace(string(out)),
		Available:  true,
		Message:    "脚本规则通过本地 Python 进程执行，支持双轨解码展示与持久化 KV 状态",
	}
}

func (s *ScriptService) syncConfig(items []model.ScriptRule) {
	if s.proxy == nil {
		return
	}
	cfg := s.proxy.Interception().GetConfig()
	cfg.ScriptRules = items
	if items == nil {
		cfg.ScriptRules = []model.ScriptRule{}
	}
	s.proxy.Interception().SetConfig(cfg)
	_ = s.store.SaveInterceptionConfig(cfg)
	s.bus.Emit("interception:updated", cfg)
}

func entriesToHTTPHeader(entries []model.HeaderEntry) http.Header {
	hdr := make(http.Header)
	for _, h := range entries {
		if !h.Disabled && strings.TrimSpace(h.Key) != "" {
			hdr.Add(h.Key, h.Value)
		}
	}
	return hdr
}

func recordBodyBytes(raw []byte, text string) []byte {
	if len(raw) > 0 {
		return raw
	}
	if text != "" {
		return []byte(text)
	}
	return nil
}

func appendUniqueMatchedRules(dst *[]model.MatchedRuleRef, add []model.MatchedRuleRef) {
	for _, item := range add {
		exists := false
		for _, cur := range *dst {
			if cur.RuleID == item.RuleID && cur.Stage == item.Stage && cur.Summary == item.Summary {
				exists = true
				break
			}
		}
		if !exists {
			*dst = append(*dst, item)
		}
	}
}
