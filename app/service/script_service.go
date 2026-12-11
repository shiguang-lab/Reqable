package service

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"sort"
	"strings"
	"time"

	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
)

// ScriptService manages Python interception scripts and exposes the runtime environment.
type ScriptService struct {
	store *storage.Store
	bus   *eventbus.Bus
	proxy *proxy.Server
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

// NewScriptService constructs a ScriptService.
func NewScriptService(store *storage.Store, bus *eventbus.Bus, proxySrv *proxy.Server) *ScriptService {
	return &ScriptService{store: store, bus: bus, proxy: proxySrv}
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

// Validate checks Python syntax without executing user code.
func (s *ScriptService) Validate(code string) ScriptValidation {
	path, err := exec.LookPath("python3")
	if err != nil || path == "" {
		return ScriptValidation{Message: "未找到 python3，请安装 Python 3 后再运行脚本规则"}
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
	path, err := exec.LookPath("python3")
	if err != nil || path == "" {
		return ScriptEnvironment{Message: "Python 3 不可用；脚本规则已保存但不会执行"}
	}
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
		Message:    "脚本规则通过 python3 在本地进程执行，输入输出为 JSON 上下文",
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
