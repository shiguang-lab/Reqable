package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"github.com/askable/askable/engine/model"
)

func loadWorkspaceJSON[T any](s *Store, name string, fallback T) (T, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	data, err := os.ReadFile(filepath.Join(s.dataDir, name))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fallback, nil
		}
		return fallback, err
	}
	out := fallback
	if err := json.Unmarshal(data, &out); err != nil {
		return fallback, err
	}
	return out, nil
}

func saveWorkspaceJSON(s *Store, name string, v any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.writeJSONAtomic(filepath.Join(s.dataDir, name), v)
}

// LoadEnvironments reads the local environment variable list.
func (s *Store) LoadEnvironments() ([]model.Environment, error) {
	return loadWorkspaceJSON(s, "environments.json", []model.Environment{})
}

// SaveEnvironments persists the local environment variable list.
func (s *Store) SaveEnvironments(items []model.Environment) error {
	if items == nil {
		items = []model.Environment{}
	}
	return saveWorkspaceJSON(s, "environments.json", items)
}

// LoadCollections reads saved REST requests.
func (s *Store) LoadCollections() ([]model.SavedRequest, error) {
	return loadWorkspaceJSON(s, "collections.json", []model.SavedRequest{})
}

// SaveCollections persists saved REST requests.
func (s *Store) SaveCollections(items []model.SavedRequest) error {
	if items == nil {
		items = []model.SavedRequest{}
	}
	return saveWorkspaceJSON(s, "collections.json", items)
}

// LoadRecentFiles reads the recent session file list.
func (s *Store) LoadRecentFiles() ([]model.RecentFile, error) {
	return loadWorkspaceJSON(s, "recent.json", []model.RecentFile{})
}

// SaveRecentFiles persists the recent session file list.
func (s *Store) SaveRecentFiles(items []model.RecentFile) error {
	if items == nil {
		items = []model.RecentFile{}
	}
	return saveWorkspaceJSON(s, "recent.json", items)
}

// LoadScriptRules reads persisted Python script rules.
func (s *Store) LoadScriptRules() ([]model.ScriptRule, error) {
	return loadWorkspaceJSON(s, "scripts.json", []model.ScriptRule{})
}

// SaveScriptRules persists Python script rules.
func (s *Store) SaveScriptRules(items []model.ScriptRule) error {
	if items == nil {
		items = []model.ScriptRule{}
	}
	return saveWorkspaceJSON(s, "scripts.json", items)
}
