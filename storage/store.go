package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"github.com/askable/askable/engine/model"
)

// Store manages persistent configuration, rewrite rules, and preferences on disk.
type Store struct {
	mu      sync.RWMutex
	dataDir string
}

// NewStore creates a Store rooted at dataDir (or ~/.askable if empty).
func NewStore(dataDir string) (*Store, error) {
	if dataDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		dataDir = filepath.Join(home, ".askable")
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, err
	}
	return &Store{dataDir: dataDir}, nil
}

// DataDir returns the root directory used by the store.
func (s *Store) DataDir() string {
	return s.dataDir
}

// LoadPrefs loads persisted preferences or returns defaults on first run.
func (s *Store) LoadPrefs() (model.AppPrefs, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	prefs := model.DefaultPrefs()
	path := filepath.Join(s.dataDir, "prefs.json")
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return prefs, nil
		}
		return prefs, err
	}
	if err := json.Unmarshal(data, &prefs); err != nil {
		return model.DefaultPrefs(), err
	}
	def := model.DefaultPrefs()
	if prefs.ProxyPort <= 0 {
		prefs.ProxyPort = def.ProxyPort
	}
	if prefs.ProxyHost == "" {
		prefs.ProxyHost = def.ProxyHost
	}
	if prefs.ThemeMode == "" {
		prefs.ThemeMode = def.ThemeMode
	}
	if prefs.AccentColor == "" {
		prefs.AccentColor = def.AccentColor
	}
	if prefs.SplitDirection == "" {
		prefs.SplitDirection = def.SplitDirection
	}
	return prefs, nil
}

// SavePrefs atomically writes preferences to disk.
func (s *Store) SavePrefs(prefs model.AppPrefs) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.writeJSONAtomic(filepath.Join(s.dataDir, "prefs.json"), prefs)
}

// LoadRewriteConfig loads rewrite folders and rules, or returns an empty enabled config on first run.
func (s *Store) LoadRewriteConfig() (model.RewriteConfig, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	cfg := model.RewriteConfig{
		GlobalEnabled: true,
		Folders:       []model.RewriteFolder{},
		Rules:         []model.RewriteRule{},
	}
	path := filepath.Join(s.dataDir, "rewrites.json")
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return cfg, nil
		}
		return cfg, err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return cfg, err
	}
	if cfg.Folders == nil {
		cfg.Folders = []model.RewriteFolder{}
	}
	if cfg.Rules == nil {
		cfg.Rules = []model.RewriteRule{}
	}
	return cfg, nil
}

// SaveRewriteConfig atomically persists rewrite folders and rules.
func (s *Store) SaveRewriteConfig(cfg model.RewriteConfig) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.writeJSONAtomic(filepath.Join(s.dataDir, "rewrites.json"), cfg)
}

// LoadBookmarkConfig loads persisted workbench bookmarks or the default folder tree.
func (s *Store) LoadBookmarkConfig() (model.BookmarkConfig, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	cfg := model.DefaultBookmarkConfig()
	path := filepath.Join(s.dataDir, "bookmarks.json")
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return cfg, nil
		}
		return cfg, err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return model.DefaultBookmarkConfig(), err
	}
	cfg.EnsureDefaultFolder()
	if cfg.Folders == nil {
		cfg.Folders = model.DefaultBookmarkConfig().Folders
	}
	for i := range cfg.Folders {
		if cfg.Folders[i].Items == nil {
			cfg.Folders[i].Items = []model.BookmarkItem{}
		}
	}
	return cfg, nil
}

// SaveBookmarkConfig atomically persists workbench bookmark folders and items.
func (s *Store) SaveBookmarkConfig(cfg model.BookmarkConfig) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cfg.EnsureDefaultFolder()
	return s.writeJSONAtomic(filepath.Join(s.dataDir, "bookmarks.json"), cfg)
}

// LoadInterceptionConfig loads persisted interception settings or defaults.
func (s *Store) LoadInterceptionConfig() (model.InterceptionConfig, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	cfg := model.DefaultInterceptionConfig()
	path := filepath.Join(s.dataDir, "interception.json")
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return cfg, nil
		}
		return cfg, err
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return model.DefaultInterceptionConfig(), err
	}
	if cfg.GatewayRules == nil {
		cfg.GatewayRules = []model.GatewayRule{}
	}
	if cfg.MirrorRules == nil {
		cfg.MirrorRules = []model.MirrorRule{}
	}
	if cfg.BreakpointRules == nil {
		cfg.BreakpointRules = []model.BreakpointRule{}
	}
	if cfg.ScriptRules == nil {
		cfg.ScriptRules = []model.ScriptRule{}
	}
	model.EnsureSSLProxyProfiles(&cfg)
	return cfg, nil
}

// SaveInterceptionConfig atomically persists interception configuration.
func (s *Store) SaveInterceptionConfig(cfg model.InterceptionConfig) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.writeJSONAtomic(filepath.Join(s.dataDir, "interception.json"), cfg)
}

func (s *Store) writeJSONAtomic(path string, v any) error {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	return s.writeFileAtomic(path, data, 0o600)
}

func (s *Store) writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	tmpPath := f.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	if err := f.Chmod(perm); err != nil {
		_ = f.Close()
		cleanup()
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		cleanup()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		cleanup()
		return err
	}
	if err := f.Close(); err != nil {
		cleanup()
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		cleanup()
		return err
	}
	return nil
}
