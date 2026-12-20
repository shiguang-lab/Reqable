package rules

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const maxScriptStoreEntries = 4096

// ScriptStoreEntry represents one persisted value inside the cross-request script KV store.
type ScriptStoreEntry struct {
	Key         string `json:"key"`
	Value       any    `json:"value"`
	UpdatedAtMs int64  `json:"updatedAtMs"`
	ExpiresAtMs int64  `json:"expiresAtMs,omitempty"`
}

// ScriptStoreOp represents an atomic mutation emitted by a Python script execution.
type ScriptStoreOp struct {
	Op         string `json:"op"` // "set" | "delete"
	Key        string `json:"key"`
	Value      any    `json:"value,omitempty"`
	TTLSeconds int64  `json:"ttlSeconds,omitempty"`
}

// ScriptKVStore provides thread-safe, optionally persisted cross-request key-value state for scripts.
type ScriptKVStore struct {
	mu       sync.RWMutex
	filePath string
	entries  map[string]ScriptStoreEntry
}

// NewScriptKVStore creates an in-memory ScriptKVStore, optionally backed by diskPath.
func NewScriptKVStore(diskPath string) *ScriptKVStore {
	s := &ScriptKVStore{
		filePath: diskPath,
		entries:  make(map[string]ScriptStoreEntry),
	}
	if diskPath != "" {
		s.loadFromDisk()
	}
	return s
}

var (
	defaultScriptStoreOnce sync.Once
	defaultScriptStoreInst *ScriptKVStore
)

// DefaultScriptKVStore returns the process-wide script KV store shared across capture/REST scripts.
func DefaultScriptKVStore() *ScriptKVStore {
	defaultScriptStoreOnce.Do(func() {
		defaultScriptStoreInst = NewScriptKVStore("")
	})
	return defaultScriptStoreInst
}

// SetDataDir configures the persistence file path for the default script KV store and loads existing state.
func (s *ScriptKVStore) SetDataDir(dataDir string) {
	if s == nil || dataDir == "" {
		return
	}
	s.mu.Lock()
	s.filePath = filepath.Join(dataDir, "script_store.json")
	s.mu.Unlock()
	s.loadFromDisk()
}

func (s *ScriptKVStore) loadFromDisk() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.filePath == "" {
		return
	}
	data, err := os.ReadFile(s.filePath)
	if err != nil || len(data) == 0 {
		return
	}
	var loaded []ScriptStoreEntry
	if err := json.Unmarshal(data, &loaded); err != nil {
		return
	}
	nowMs := time.Now().UnixMilli()
	s.entries = make(map[string]ScriptStoreEntry, len(loaded))
	for _, entry := range loaded {
		if entry.Key == "" {
			continue
		}
		if entry.ExpiresAtMs > 0 && entry.ExpiresAtMs <= nowMs {
			continue
		}
		s.entries[entry.Key] = entry
	}
}

func (s *ScriptKVStore) saveLocked() {
	if s.filePath == "" {
		return
	}
	list := make([]ScriptStoreEntry, 0, len(s.entries))
	for _, e := range s.entries {
		list = append(list, e)
	}
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(s.filePath), 0o755); err != nil {
		return
	}
	tmp := s.filePath + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return
	}
	_ = os.Rename(tmp, s.filePath)
}

func (s *ScriptKVStore) pruneExpiredLocked(nowMs int64) {
	for k, e := range s.entries {
		if e.ExpiresAtMs > 0 && e.ExpiresAtMs <= nowMs {
			delete(s.entries, k)
		}
	}
}

// Snapshot returns a clean key -> value map of all non-expired entries.
func (s *ScriptKVStore) Snapshot() map[string]any {
	if s == nil {
		return map[string]any{}
	}
	nowMs := time.Now().UnixMilli()
	s.mu.RLock()
	out := make(map[string]any, len(s.entries))
	for k, e := range s.entries {
		if e.ExpiresAtMs > 0 && e.ExpiresAtMs <= nowMs {
			continue
		}
		out[k] = e.Value
	}
	s.mu.RUnlock()
	return out
}

// ApplyOps applies a batch of atomic set/delete mutations and persists them if configured.
func (s *ScriptKVStore) ApplyOps(ops []ScriptStoreOp) {
	if s == nil || len(ops) == 0 {
		return
	}
	nowMs := time.Now().UnixMilli()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneExpiredLocked(nowMs)
	changed := false
	for _, op := range ops {
		if op.Key == "" {
			continue
		}
		switch op.Op {
		case "delete":
			if _, ok := s.entries[op.Key]; ok {
				delete(s.entries, op.Key)
				changed = true
			}
		case "set":
			if len(s.entries) >= maxScriptStoreEntries {
				if _, exists := s.entries[op.Key]; !exists {
					// Evict the oldest entry to enforce bounded growth.
					var oldestKey string
					var oldestTs int64
					for k, e := range s.entries {
						if oldestKey == "" || e.UpdatedAtMs < oldestTs {
							oldestKey = k
							oldestTs = e.UpdatedAtMs
						}
					}
					if oldestKey != "" {
						delete(s.entries, oldestKey)
					}
				}
			}
			var exp int64
			if op.TTLSeconds > 0 {
				exp = nowMs + op.TTLSeconds*1000
			}
			s.entries[op.Key] = ScriptStoreEntry{
				Key:         op.Key,
				Value:       op.Value,
				UpdatedAtMs: nowMs,
				ExpiresAtMs: exp,
			}
			changed = true
		}
	}
	if changed {
		s.saveLocked()
	}
}

// Entries returns all non-expired entries for UI inspection.
func (s *ScriptKVStore) Entries() []ScriptStoreEntry {
	if s == nil {
		return []ScriptStoreEntry{}
	}
	nowMs := time.Now().UnixMilli()
	s.mu.RLock()
	out := make([]ScriptStoreEntry, 0, len(s.entries))
	for _, e := range s.entries {
		if e.ExpiresAtMs > 0 && e.ExpiresAtMs <= nowMs {
			continue
		}
		out = append(out, e)
	}
	s.mu.RUnlock()
	return out
}

// Clear removes all persisted script KV entries.
func (s *ScriptKVStore) Clear() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = make(map[string]ScriptStoreEntry)
	s.saveLocked()
}
