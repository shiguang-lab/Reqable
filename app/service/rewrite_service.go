package service

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/storage"
)

// RewriteService manages CRUD, ordering, folder grouping, and toggle state for Rewrite rules.
type RewriteService struct {
	mu          sync.Mutex
	engine      *rules.RewriteEngine
	store       *storage.Store
	bus         *eventbus.Bus
	prefs       *model.AppPrefs
	entitlement *entitlement.Manager
}

// NewRewriteService constructs a RewriteService.
func NewRewriteService(
	engine *rules.RewriteEngine,
	store *storage.Store,
	bus *eventbus.Bus,
	prefs *model.AppPrefs,
) *RewriteService {
	return &RewriteService{
		engine: engine,
		store:  store,
		bus:    bus,
		prefs:  prefs,
	}
}

// SetEntitlement attaches the entitlement manager for rule quota checks.
func (s *RewriteService) SetEntitlement(mgr *entitlement.Manager) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entitlement = mgr
}

// GetConfig returns the current rewrite folders, rules, and global enabled flag.
func (s *RewriteService) GetConfig() model.RewriteConfig {
	return s.engine.GetConfig()
}

// ReloadFromStore reapplies the rewrite config saved on disk.
func (s *RewriteService) ReloadFromStore() error {
	cfg, err := s.store.LoadRewriteConfig()
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.engine.SetConfig(cfg)
	s.mu.Unlock()
	if s.bus != nil {
		s.bus.Emit("rewrite:updated", cfg)
	}
	return nil
}

// SetGlobalEnabled toggles the master rewrite switch.
func (s *RewriteService) SetGlobalEnabled(enabled bool) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cfg := s.engine.SetGlobalEnabled(enabled)
	sharedPrefsMu.Lock()
	s.prefs.RewriteEnabled = enabled
	snap := *s.prefs
	sharedPrefsMu.Unlock()
	_ = s.store.SavePrefs(snap)
	if err := s.store.SaveRewriteConfig(cfg); err != nil {
		return cfg, err
	}
	s.bus.Emit("rewrite:updated", cfg)
	return cfg, nil
}

// SaveRule creates or updates a RewriteRule and persists the configuration.
func (s *RewriteService) SaveRule(rule model.RewriteRule) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg := s.engine.GetConfig()
	now := time.Now().UnixMilli()
	if strings.TrimSpace(rule.Name) == "" {
		rule.Name = "Untitled Rewrite"
	}
	if rule.ID == "" {
		rule.ID = fmt.Sprintf("rw_%d", now)
		rule.CreatedAt = now
		rule.Order = len(cfg.Rules)
	}
	rule.UpdatedAt = now

	replaced := false
	for i := range cfg.Rules {
		if cfg.Rules[i].ID == rule.ID {
			if rule.CreatedAt == 0 {
				rule.CreatedAt = cfg.Rules[i].CreatedAt
			}
			cfg.Rules[i] = rule
			replaced = true
			break
		}
	}
	if !replaced {
		cfg.Rules = append(cfg.Rules, rule)
	}

	return s.commitLocked(cfg)
}

// DeleteRule removes a rule by ID.
func (s *RewriteService) DeleteRule(ruleID string) (model.RewriteConfig, error) {
	return s.DeleteRules([]string{ruleID})
}

// DeleteRules removes one or more rules by ID (MCP capture_rewrite_delete).
func (s *RewriteService) DeleteRules(ruleIDs []string) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	drop := make(map[string]struct{}, len(ruleIDs))
	for _, id := range ruleIDs {
		id = strings.TrimSpace(id)
		if id != "" {
			drop[id] = struct{}{}
		}
	}
	cfg := s.engine.GetConfig()
	next := make([]model.RewriteRule, 0, len(cfg.Rules))
	for _, r := range cfg.Rules {
		if _, ok := drop[r.ID]; !ok {
			next = append(next, r)
		}
	}
	cfg.Rules = next
	return s.commitLocked(cfg)
}

// GetRuleByID returns a rewrite rule or false when missing (MCP capture_rewrite_get_by_id).
func (s *RewriteService) GetRuleByID(ruleID string) (model.RewriteRule, bool) {
	cfg := s.engine.GetConfig()
	for _, r := range cfg.Rules {
		if r.ID == ruleID {
			return r, true
		}
	}
	return model.RewriteRule{}, false
}

// ToggleRuleEnabled toggles a single rewrite rule on or off.
func (s *RewriteService) ToggleRuleEnabled(ruleID string, enabled bool) (model.RewriteConfig, error) {
	return s.ToggleRulesEnabled([]string{ruleID}, enabled)
}

// ToggleRulesEnabled enables or disables multiple rewrite rules (MCP capture_rewrite_set_item_enabled).
func (s *RewriteService) ToggleRulesEnabled(ruleIDs []string, enabled bool) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	want := make(map[string]struct{}, len(ruleIDs))
	for _, id := range ruleIDs {
		id = strings.TrimSpace(id)
		if id != "" {
			want[id] = struct{}{}
		}
	}
	cfg := s.engine.GetConfig()
	now := time.Now().UnixMilli()
	for i := range cfg.Rules {
		if _, ok := want[cfg.Rules[i].ID]; ok {
			cfg.Rules[i].IsEnabled = enabled
			cfg.Rules[i].UpdatedAt = now
		}
	}
	return s.commitLocked(cfg)
}

// DuplicateRule clones an existing rewrite rule.
func (s *RewriteService) DuplicateRule(ruleID string) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg := s.engine.GetConfig()
	now := time.Now().UnixMilli()
	for _, r := range cfg.Rules {
		if r.ID == ruleID {
			cp := r
			cp.ID = fmt.Sprintf("rw_%d", now)
			cp.Name = r.Name + " (Copy)"
			cp.Order = len(cfg.Rules)
			cp.CreatedAt = now
			cp.UpdatedAt = now
			cfg.Rules = append(cfg.Rules, cp)
			break
		}
	}
	return s.commitLocked(cfg)
}

// SaveFolder creates or renames a RewriteFolder.
func (s *RewriteService) SaveFolder(folder model.RewriteFolder) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg := s.engine.GetConfig()
	if strings.TrimSpace(folder.Name) == "" {
		folder.Name = "New Folder"
	}
	if folder.ID == "" {
		folder.ID = fmt.Sprintf("rwf_%d", time.Now().UnixMilli())
		folder.IsEnabled = true
		folder.Order = len(cfg.Folders)
	}
	replaced := false
	for i := range cfg.Folders {
		if cfg.Folders[i].ID == folder.ID {
			cfg.Folders[i] = folder
			replaced = true
			break
		}
	}
	if !replaced {
		cfg.Folders = append(cfg.Folders, folder)
	}
	return s.commitLocked(cfg)
}

// ToggleFolderEnabled enables or disables all rules within a folder.
func (s *RewriteService) ToggleFolderEnabled(folderID string, enabled bool) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cfg := s.engine.GetConfig()
	for i := range cfg.Folders {
		if cfg.Folders[i].ID == folderID {
			cfg.Folders[i].IsEnabled = enabled
			break
		}
	}
	return s.commitLocked(cfg)
}

// DeleteFolder removes a folder and moves its rules to root level.
func (s *RewriteService) DeleteFolder(folderID string) (model.RewriteConfig, error) {
	return s.DeleteFolders([]string{folderID})
}

// DeleteFolders removes one or more folders and moves their rules to root (MCP capture_rewrite_delete_folder).
func (s *RewriteService) DeleteFolders(folderIDs []string) (model.RewriteConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	drop := make(map[string]struct{}, len(folderIDs))
	for _, id := range folderIDs {
		id = strings.TrimSpace(id)
		if id != "" {
			drop[id] = struct{}{}
		}
	}
	cfg := s.engine.GetConfig()
	folders := make([]model.RewriteFolder, 0, len(cfg.Folders))
	for _, f := range cfg.Folders {
		if _, ok := drop[f.ID]; !ok {
			folders = append(folders, f)
		}
	}
	cfg.Folders = folders
	for i := range cfg.Rules {
		if _, ok := drop[cfg.Rules[i].FolderID]; ok {
			cfg.Rules[i].FolderID = ""
		}
	}
	return s.commitLocked(cfg)
}

// MCPRewriteConfig is the tree-shaped rewrite config returned by GET /capture/rewrite.
type MCPRewriteConfig struct {
	Rewrites  []MCPRewriteEntry `json:"rewrites"`
	IsEnabled bool              `json:"isEnabled"`
}

// MCPRewriteEntry is either a top-level rule or a folder with nested rules.
type MCPRewriteEntry struct {
	ID        string               `json:"id"`
	Name      string               `json:"name"`
	Method    string               `json:"method,omitempty"`
	URL       string               `json:"url,omitempty"`
	Wildcard  *bool                `json:"wildcard,omitempty"`
	Action    *model.RewriteAction `json:"action,omitempty"`
	IsEnabled *bool                `json:"isEnabled,omitempty"`
	Items     []model.RewriteRule  `json:"items,omitempty"`
	Collapsed *bool                `json:"collapsed,omitempty"`
}

// BuildMCPConfig returns the official MCP/HTTP shape for rewrite configuration.
func (s *RewriteService) BuildMCPConfig() MCPRewriteConfig {
	cfg := s.engine.GetConfig()
	out := MCPRewriteConfig{
		Rewrites:  make([]MCPRewriteEntry, 0, len(cfg.Folders)+len(cfg.Rules)),
		IsEnabled: cfg.GlobalEnabled,
	}
	for _, folder := range cfg.Folders {
		items := make([]model.RewriteRule, 0)
		for _, r := range cfg.Rules {
			if r.FolderID == folder.ID {
				items = append(items, r)
			}
		}
		collapsed := false
		enabled := folder.IsEnabled
		out.Rewrites = append(out.Rewrites, MCPRewriteEntry{
			ID:        folder.ID,
			Name:      folder.Name,
			IsEnabled: &enabled,
			Items:     items,
			Collapsed: &collapsed,
		})
	}
	for _, r := range cfg.Rules {
		if r.FolderID != "" {
			continue
		}
		wc := r.Wildcard
		en := r.IsEnabled
		action := r.Action
		out.Rewrites = append(out.Rewrites, MCPRewriteEntry{
			ID:        r.ID,
			Name:      r.Name,
			Method:    r.Method,
			URL:       r.URL,
			Wildcard:  &wc,
			Action:    &action,
			IsEnabled: &en,
		})
	}
	return out
}

// MCPFolderView is the create-folder response shape expected by MCP.
type MCPFolderView struct {
	ID    string              `json:"id"`
	Name  string              `json:"name"`
	Items []model.RewriteRule `json:"items"`
}

func (s *RewriteService) ValidateExternalRule(rule model.RewriteRule) error {
	if rule.Action.Body.Type != model.RewriteBodyBinary {
		return nil
	}
	payload := strings.TrimSpace(rule.Action.Body.Payload)
	if payload == "" {
		return nil
	}
	if s.store == nil || strings.TrimSpace(s.store.DataDir()) == "" {
		return fmt.Errorf("external rewrite rules may not reference local binary files")
	}
	allowedRoot := filepath.Clean(filepath.Join(s.store.DataDir(), "rewrite-bodies"))
	if resolvedRoot, err := filepath.EvalSymlinks(allowedRoot); err == nil {
		allowedRoot = resolvedRoot
	}
	absPayload, err := filepath.Abs(payload)
	if err != nil {
		return fmt.Errorf("invalid rewrite body file path")
	}
	resolvedPayload, err := filepath.EvalSymlinks(absPayload)
	if err != nil {
		return fmt.Errorf("external rewrite body file must exist inside rewrite-bodies")
	}
	rel, err := filepath.Rel(allowedRoot, resolvedPayload)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("external rewrite rules may only reference files inside rewrite-bodies")
	}
	return nil
}

// StageRewriteBodyFile persists a dropped body file inside the app data directory
// and returns the resulting local path for RewriteBodyBinary rules.
func (s *RewriteService) StageRewriteBodyFile(fileName string, contentBase64 string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(contentBase64))
	if err != nil {
		return "", fmt.Errorf("invalid base64 payload: %w", err)
	}
	base := filepath.Base(strings.TrimSpace(fileName))
	if base == "" || base == "." || base == string(filepath.Separator) {
		base = "body.bin"
	}
	root := os.TempDir()
	if s.store != nil && strings.TrimSpace(s.store.DataDir()) != "" {
		root = s.store.DataDir()
	}
	dir := filepath.Join(root, "rewrite-bodies")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	target := filepath.Join(dir, fmt.Sprintf("%d-%s", time.Now().UnixMilli(), base))
	if err := os.WriteFile(target, raw, 0o644); err != nil {
		return "", err
	}
	return target, nil
}

func (s *RewriteService) commitLocked(cfg model.RewriteConfig) (model.RewriteConfig, error) {
	if s.entitlement != nil {
		enabled := 0
		for _, r := range cfg.Rules {
			if r.IsEnabled {
				enabled++
			}
		}
		if err := s.entitlement.CheckQuota(entitlement.QuotaRewriteActiveRules, enabled); err != nil {
			return s.engine.GetConfig(), err
		}
	}
	s.engine.SetConfig(cfg)
	if err := s.store.SaveRewriteConfig(cfg); err != nil {
		return cfg, err
	}
	s.bus.Emit("rewrite:updated", cfg)
	return cfg, nil
}
