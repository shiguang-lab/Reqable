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
// If ~/.askable is missing but legacy ~/.reqable-go exists, the old directory is renamed.
func NewStore(dataDir string) (*Store, error) {
	if dataDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		dataDir = filepath.Join(home, ".askable")
		legacy := filepath.Join(home, ".reqable-go")
		if _, err := os.Stat(dataDir); errors.Is(err, os.ErrNotExist) {
			if _, err := os.Stat(legacy); err == nil {
				if err := os.Rename(legacy, dataDir); err != nil {
					dataDir = legacy
				}
			}
		}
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
	if prefs.ProxyPort <= 0 {
		prefs.ProxyPort = 9000
	}
	if prefs.ProxyHost == "" {
		prefs.ProxyHost = "127.0.0.1"
	}
	if prefs.ThemeMode == "" {
		prefs.ThemeMode = "dark"
	}
	if prefs.AccentColor == "" {
		prefs.AccentColor = "#F97316"
	}
	if prefs.SplitDirection == "" {
		prefs.SplitDirection = "vertical"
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
	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmpPath, path)
}
