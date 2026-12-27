package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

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

// LoadCollectionFolders reads named API collection folders.
func (s *Store) LoadCollectionFolders() ([]string, error) {
	return loadWorkspaceJSON(s, "collection_folders.json", []string{})
}

// SaveCollectionFolders persists named API collection folders.
func (s *Store) SaveCollectionFolders(items []string) error {
	if items == nil {
		items = []string{}
	}
	return saveWorkspaceJSON(s, "collection_folders.json", items)
}

// LoadCollectionMetas reads collection-level metadata keyed by folder name.
func (s *Store) LoadCollectionMetas() (map[string]model.CollectionMeta, error) {
	return loadWorkspaceJSON(s, "collection_meta.json", map[string]model.CollectionMeta{})
}

// SaveCollectionMetas persists collection-level metadata.
func (s *Store) SaveCollectionMetas(items map[string]model.CollectionMeta) error {
	if items == nil {
		items = map[string]model.CollectionMeta{}
	}
	return saveWorkspaceJSON(s, "collection_meta.json", items)
}

// LoadSpecFolders reads named Protobuf specification folders.
func (s *Store) LoadSpecFolders() ([]string, error) {
	return loadWorkspaceJSON(s, "spec_folders.json", []string{})
}

// SaveSpecFolders persists named Protobuf specification folders.
func (s *Store) SaveSpecFolders(items []string) error {
	if items == nil {
		items = []string{}
	}
	return saveWorkspaceJSON(s, "spec_folders.json", items)
}

// LoadSpecs reads saved Protobuf specification files.
func (s *Store) LoadSpecs() ([]model.SavedSpecFile, error) {
	return loadWorkspaceJSON(s, "specs.json", []model.SavedSpecFile{})
}

// SaveSpecs persists Protobuf specification files and mirrors them under dataDir/specs/.
func (s *Store) SaveSpecs(items []model.SavedSpecFile) error {
	if items == nil {
		items = []model.SavedSpecFile{}
	}
	if err := saveWorkspaceJSON(s, "specs.json", items); err != nil {
		return err
	}
	root := filepath.Join(s.dataDir, "specs")
	for _, item := range items {
		folder, err := safeSpecSegment(item.Folder)
		if err != nil {
			continue
		}
		name, err := safeSpecSegment(item.Name)
		if err != nil {
			continue
		}
		dir := filepath.Join(root, folder)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		target := filepath.Join(dir, name)
		if rel, err := filepath.Rel(root, target); err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			continue
		}
		if err := os.WriteFile(target, []byte(item.Content), 0o600); err != nil {
			return err
		}
	}
	folders, _ := s.LoadSpecFolders()
	for _, folder := range folders {
		safe, err := safeSpecSegment(folder)
		if err != nil {
			continue
		}
		_ = os.MkdirAll(filepath.Join(root, safe), 0o755)
	}
	return nil
}

func safeSpecSegment(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" || v == "." || v == ".." {
		return "", errors.New("invalid spec path segment")
	}
	if strings.ContainsAny(v, `/\:`+"\x00") || filepath.IsAbs(v) {
		return "", errors.New("invalid spec path segment")
	}
	return v, nil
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

// LoadRestHistory reads REST API history entries.
func (s *Store) LoadRestHistory() ([]model.RestHistoryEntry, error) {
	return loadWorkspaceJSON(s, "rest_history.json", []model.RestHistoryEntry{})
}

// SaveRestHistory persists REST API history entries.
func (s *Store) SaveRestHistory(items []model.RestHistoryEntry) error {
	if items == nil {
		items = []model.RestHistoryEntry{}
	}
	return saveWorkspaceJSON(s, "rest_history.json", items)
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

// StoredCookie is a serializable HTTP cookie for the REST Cookie Jar.
type StoredCookie struct {
	Name     string `json:"name"`
	Value    string `json:"value"`
	Domain   string `json:"domain"`
	Path     string `json:"path"`
	Expires  int64  `json:"expires,omitempty"` // unix seconds; 0 = session
	Secure   bool   `json:"secure,omitempty"`
	HTTPOnly bool   `json:"httpOnly,omitempty"`
	SameSite string `json:"sameSite,omitempty"`
	HostOnly bool   `json:"hostOnly,omitempty"`
}

// LoadCookies reads the persisted Cookie Jar.
func (s *Store) LoadCookies() ([]StoredCookie, error) {
	return loadWorkspaceJSON(s, "cookies.json", []StoredCookie{})
}

// SaveCookies persists the Cookie Jar.
func (s *Store) SaveCookies(items []StoredCookie) error {
	if items == nil {
		items = []StoredCookie{}
	}
	return saveWorkspaceJSON(s, "cookies.json", items)
}
