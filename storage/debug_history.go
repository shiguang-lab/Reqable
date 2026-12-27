package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
)

const maxDebugHistorySessions = 200

func (s *Store) debugHistoryDir() string {
	return filepath.Join(s.dataDir, "debug_history")
}

func (s *Store) debugHistoryIndexPath() string {
	return filepath.Join(s.debugHistoryDir(), "index.json")
}

func (s *Store) loadDebugHistoryIndexLocked() ([]model.DebugSessionMeta, error) {
	data, err := os.ReadFile(s.debugHistoryIndexPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []model.DebugSessionMeta{}, nil
		}
		return nil, err
	}
	var list []model.DebugSessionMeta
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, fmt.Errorf("corrupt debug history index: %w", err)
	}
	return list, nil
}

func (s *Store) saveDebugHistoryIndexLocked(list []model.DebugSessionMeta) error {
	dir := s.debugHistoryDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	if list == nil {
		list = []model.DebugSessionMeta{}
	}
	data, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	return s.writeFileAtomic(s.debugHistoryIndexPath(), data, 0o600)
}

// DebugSessionPaths returns the incremental WAL and blob file paths for session id.
func (s *Store) DebugSessionPaths(id string) (metaWALPath string, blobPath string) {
	id = filepath.Base(strings.TrimSpace(id))
	sessDir := filepath.Join(s.debugHistoryDir(), id)
	return filepath.Join(sessDir, "meta.jsonl"), filepath.Join(sessDir, "blobs.dat")
}

func (s *Store) removeDebugSessionFilesLocked(id string) {
	_ = os.RemoveAll(filepath.Join(s.debugHistoryDir(), id))
}

func (s *Store) upsertDebugSessionMetaLocked(meta model.DebugSessionMeta) error {
	dir := s.debugHistoryDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	index, err := s.loadDebugHistoryIndexLocked()
	if err != nil {
		return err
	}
	found := false
	for i := range index {
		if index[i].ID == meta.ID {
			index[i] = meta
			found = true
			break
		}
	}
	if !found {
		index = append(index, meta)
	}
	sort.Slice(index, func(i, j int) bool {
		return index[i].StartedAt > index[j].StartedAt
	})
	if len(index) > maxDebugHistorySessions {
		for _, old := range index[maxDebugHistorySessions:] {
			s.removeDebugSessionFilesLocked(old.ID)
		}
		index = index[:maxDebugHistorySessions]
	}
	return s.saveDebugHistoryIndexLocked(index)
}

// UpsertDebugSessionMeta updates index metadata for a debug history session (directory or archive).
func (s *Store) UpsertDebugSessionMeta(meta model.DebugSessionMeta) error {
	if strings.TrimSpace(meta.ID) == "" {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.upsertDebugSessionMetaLocked(meta)
}

// SaveDebugSession persists or updates a debug capture session snapshot using indexed meta+blob storage.
func (s *Store) SaveDebugSession(meta model.DebugSessionMeta, records []*model.TrafficRecord) error {
	return s.SaveDebugSessionIndexed(meta, records, nil)
}

// SaveDebugSessionIndexed persists a debug capture session in <id>/meta.jsonl + <id>/blobs.dat
// without compressing everything into one monolithic gzip archive.
func (s *Store) SaveDebugSessionIndexed(meta model.DebugSessionMeta, records []*model.TrafficRecord, hydrate func(*model.TrafficRecord) *model.TrafficRecord) error {
	id := filepath.Base(strings.TrimSpace(meta.ID))
	if id == "" || id == "." || len(records) == 0 {
		return nil
	}
	meta.ID = id
	if len(records) > MaxWALPersistedRecords {
		records = records[len(records)-MaxWALPersistedRecords:]
	}
	meta.RecordCount = len(records)

	metaPath, blobPath := s.DebugSessionPaths(id)
	tmpBlobPath := blobPath + ".tmp"
	bs, err := OpenBlobStore(tmpBlobPath, true)
	if err != nil {
		return err
	}
	tmpMetaPath := metaPath + ".tmp"
	wal, err := OpenCaptureWAL(tmpMetaPath)
	if err != nil {
		_ = bs.Close()
		_ = os.Remove(tmpBlobPath)
		return err
	}

	appIcons := make(map[string]string)
	walRecs := make([]*model.TrafficRecord, 0, len(records))
	for _, rec := range records {
		if rec == nil || rec.ID == "" {
			continue
		}
		src := rec
		if hydrate != nil && rec.BlobLength > 0 {
			if h := hydrate(rec); h != nil {
				src = h
			}
		}
		cp := *src
		cp.BlobOffset = 0
		cp.BlobLength = 0
		if iconKey := RecordIconKey(&cp); iconKey != "" && cp.AppIcon != "" {
			if _, exists := appIcons[iconKey]; !exists {
				appIcons[iconKey] = cp.AppIcon
			}
		}
		if coldSize := len(cp.ReqBody) + len(cp.ReqBodyText) + len(cp.ReqBodyHex) + len(cp.RespBodyText) + len(cp.RespBodyHex) + len(cp.WSFrames)*128; coldSize > 4*1024 || (cp.TLS != nil && cp.TLS.Certificate != nil && len(cp.TLS.Certificate.PEM) > 4*1024) {
			cold := model.ColdPayload{
				ReqBody:      append([]byte(nil), cp.ReqBody...),
				ReqBodyText:  cp.ReqBodyText,
				ReqBodyHex:   cp.ReqBodyHex,
				RespBodyText: cp.RespBodyText,
				RespBodyHex:  cp.RespBodyHex,
				WSFrames:     append([]model.WSFrame(nil), cp.WSFrames...),
			}
			if cp.TLS != nil && cp.TLS.Certificate != nil {
				cold.CertPEM = cp.TLS.Certificate.PEM
			}
			if off, length, putErr := bs.Put(cold); putErr == nil {
				cp.BlobOffset = off
				cp.BlobLength = length
				cp.ReqBody = nil
				cp.ReqBodyText = ""
				cp.ReqBodyHex = ""
				cp.RespBody = nil
				cp.RespBodyText = ""
				cp.RespBodyHex = ""
				cp.ReqRaw = ""
				cp.RespRaw = ""
				cp.WSFrames = nil
				if cp.TLS != nil && cp.TLS.Certificate != nil {
					certCp := *cp.TLS.Certificate
					certCp.PEM = ""
					tlsCp := *cp.TLS
					tlsCp.Certificate = &certCp
					cp.TLS = &tlsCp
				}
			}
		}
		walRecs = append(walRecs, &cp)
	}
	err = wal.Compact(walRecs, appIcons)
	_ = wal.Close()
	_ = bs.Close()
	if err != nil {
		_ = os.Remove(tmpBlobPath)
		_ = os.Remove(tmpMetaPath)
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	bakBlobPath := blobPath + ".bak"
	hadPrevBlob := false
	if _, statErr := os.Stat(blobPath); statErr == nil {
		if err := os.Rename(blobPath, bakBlobPath); err == nil {
			hadPrevBlob = true
		}
	}
	if err := os.Rename(tmpBlobPath, blobPath); err != nil {
		if hadPrevBlob {
			_ = os.Rename(bakBlobPath, blobPath)
		}
		_ = os.Remove(tmpBlobPath)
		_ = os.Remove(tmpMetaPath)
		return err
	}
	if err := os.Rename(tmpMetaPath, metaPath); err != nil {
		_ = os.Remove(blobPath)
		if hadPrevBlob {
			_ = os.Rename(bakBlobPath, blobPath)
		}
		_ = os.Remove(tmpMetaPath)
		return err
	}
	if hadPrevBlob {
		_ = os.Remove(bakBlobPath)
	}
	return s.upsertDebugSessionMetaLocked(meta)
}

// ListDebugSessions returns debug session metadata newest-first, pruning entries older than retentionDays (when > 0).
func (s *Store) ListDebugSessions(retentionDays int) ([]model.DebugSessionMeta, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	index, err := s.loadDebugHistoryIndexLocked()
	if err != nil {
		return []model.DebugSessionMeta{}, err
	}
	if retentionDays > 0 {
		cutoff := time.Now().AddDate(0, 0, -retentionDays).UnixMilli()
		kept := make([]model.DebugSessionMeta, 0, len(index))
		changed := false
		for _, item := range index {
			if item.StartedAt > 0 && item.StartedAt < cutoff {
				s.removeDebugSessionFilesLocked(item.ID)
				changed = true
				continue
			}
			kept = append(kept, item)
		}
		if changed {
			_ = s.saveDebugHistoryIndexLocked(kept)
		}
		index = kept
	}
	sort.Slice(index, func(i, j int) bool {
		return index[i].StartedAt > index[j].StartedAt
	})
	return index, nil
}

// DebugSessionMeta returns index metadata for one persisted debug session.
func (s *Store) DebugSessionMeta(id string) (model.DebugSessionMeta, bool, error) {
	id = filepath.Base(strings.TrimSpace(id))
	if id == "" || id == "." {
		return model.DebugSessionMeta{}, false, errors.New("invalid session id")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadDebugHistoryIndexLocked()
	if err != nil {
		return model.DebugSessionMeta{}, false, err
	}
	for _, item := range index {
		if item.ID == id {
			return item, true, nil
		}
	}
	return model.DebugSessionMeta{}, false, nil
}

// LoadDebugSessionIndex loads the lightweight record metadata and optional read-only BlobStore
// for a persisted debug history session without unpacking cold payloads upfront.
// Callers must close the returned BlobStore (when non-nil) once evicted/done.
func (s *Store) LoadDebugSessionIndex(id string) ([]*model.TrafficRecord, *BlobStore, error) {
	id = filepath.Base(strings.TrimSpace(id))
	if id == "" || id == "." {
		return nil, nil, errors.New("invalid session id")
	}

	metaPath, blobPath := s.DebugSessionPaths(id)
	records, _, _, err := ReadWALFile(metaPath)
	if err != nil {
		return nil, nil, err
	}
	if len(records) == 0 {
		s.mu.RLock()
		_, statErr := os.Stat(metaPath)
		s.mu.RUnlock()
		if statErr != nil {
			return nil, nil, statErr
		}
	}
	var bs *BlobStore
	if ro, roErr := NewReadOnlyBlobStore(blobPath); roErr == nil {
		bs = ro
	}
	return records, bs, nil
}

// HydrateDebugRecord applies any offloaded cold payload stored in bs to rec (in-place on a clone).
func HydrateDebugRecord(rec *model.TrafficRecord, bs *BlobStore) *model.TrafficRecord {
	if rec == nil {
		return nil
	}
	if bs == nil || rec.BlobLength <= 0 {
		return rec
	}
	p, ok := bs.Get(rec.BlobOffset, rec.BlobLength)
	if !ok {
		return rec
	}
	cp := *rec
	if len(p.ReqBody) > 0 {
		cp.ReqBody = p.ReqBody
	}
	if p.ReqBodyText != "" {
		cp.ReqBodyText = p.ReqBodyText
	}
	if p.ReqBodyHex != "" {
		cp.ReqBodyHex = p.ReqBodyHex
	}
	if p.RespBodyText != "" {
		cp.RespBodyText = p.RespBodyText
	}
	if p.RespBodyHex != "" {
		cp.RespBodyHex = p.RespBodyHex
	}
	if len(p.WSFrames) > 0 {
		cp.WSFrames = p.WSFrames
	}
	if p.CertPEM != "" && cp.TLS != nil && cp.TLS.Certificate != nil {
		certCp := *cp.TLS.Certificate
		certCp.PEM = p.CertPEM
		tlsCp := *cp.TLS
		tlsCp.Certificate = &certCp
		cp.TLS = &tlsCp
	}
	return &cp
}

// LoadDebugSession loads the full hydrated traffic records for a persisted debug history session,
// supporting both indexed (<id>/meta.jsonl + blobs.dat) and legacy (<id>.json.gz) formats.
func (s *Store) LoadDebugSession(id string) ([]*model.TrafficRecord, error) {
	records, bs, err := s.LoadDebugSessionIndex(id)
	if err != nil {
		return nil, err
	}
	if bs == nil {
		return records, nil
	}
	defer bs.Close()
	for i, rec := range records {
		if rec != nil && rec.BlobLength > 0 {
			records[i] = HydrateDebugRecord(rec, bs)
		}
	}
	return records, nil
}

// DeleteDebugSession removes one debug history session by ID.
func (s *Store) DeleteDebugSession(id string) error {
	id = filepath.Base(strings.TrimSpace(id))
	if id == "" || id == "." {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	s.removeDebugSessionFilesLocked(id)
	index, err := s.loadDebugHistoryIndexLocked()
	if err != nil {
		return err
	}
	next := make([]model.DebugSessionMeta, 0, len(index))
	for _, item := range index {
		if item.ID != id {
			next = append(next, item)
		}
	}
	return s.saveDebugHistoryIndexLocked(next)
}

// ClearDebugSessions removes all persisted debug history sessions.
func (s *Store) ClearDebugSessions() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	dir := s.debugHistoryDir()
	entries, err := os.ReadDir(dir)
	if err == nil {
		for _, ent := range entries {
			if ent.IsDir() {
				_ = os.RemoveAll(filepath.Join(dir, ent.Name()))
			} else {
				_ = os.Remove(filepath.Join(dir, ent.Name()))
			}
		}
	}
	return s.saveDebugHistoryIndexLocked([]model.DebugSessionMeta{})
}
