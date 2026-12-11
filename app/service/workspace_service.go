package service

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/storage"
)

type sessionArchive struct {
	AppIcons map[string]string      `json:"appIcons,omitempty"`
	Records  []*model.TrafficRecord `json:"records"`
}

// WorkspaceService owns local environments, API collections, recent files, and session archives.
type WorkspaceService struct {
	store   *storage.Store
	capture *capture.Manager
	bus     *eventbus.Bus
}

// NewWorkspaceService constructs a WorkspaceService.
func NewWorkspaceService(store *storage.Store, capMgr *capture.Manager, bus *eventbus.Bus) *WorkspaceService {
	return &WorkspaceService{store: store, capture: capMgr, bus: bus}
}

// ListEnvironments returns all local environments.
func (s *WorkspaceService) ListEnvironments() ([]model.Environment, error) {
	items, err := s.store.LoadEnvironments()
	if err != nil {
		return []model.Environment{}, err
	}
	if items == nil {
		items = []model.Environment{}
	}
	return items, nil
}

// SaveEnvironments persists environments and marks exactly one as selected.
func (s *WorkspaceService) SaveEnvironments(items []model.Environment) error {
	if items == nil {
		items = []model.Environment{}
	}
	return s.store.SaveEnvironments(items)
}

// ListCollections returns all saved REST requests.
func (s *WorkspaceService) ListCollections() ([]model.SavedRequest, error) {
	items, err := s.store.LoadCollections()
	if err != nil {
		return []model.SavedRequest{}, err
	}
	if items == nil {
		items = []model.SavedRequest{}
	}
	return items, nil
}

// SaveRequest inserts or updates a request in the local collection.
func (s *WorkspaceService) SaveRequest(req model.SavedRequest) ([]model.SavedRequest, error) {
	items, err := s.store.LoadCollections()
	if err != nil {
		return []model.SavedRequest{}, err
	}
	now := time.Now().UnixMilli()
	if req.ID == "" {
		req.ID = fmt.Sprintf("req_%d", now)
	}
	req.UpdatedAt = now
	if req.CreatedAt == 0 {
		req.CreatedAt = now
	}
	found := false
	for i := range items {
		if items[i].ID == req.ID {
			items[i] = req
			found = true
			break
		}
	}
	if !found {
		items = append(items, req)
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].UpdatedAt > items[j].UpdatedAt })
	return items, s.store.SaveCollections(items)
}

// DeleteRequest removes a request from the local collection.
func (s *WorkspaceService) DeleteRequest(id string) ([]model.SavedRequest, error) {
	items, err := s.store.LoadCollections()
	if err != nil {
		return []model.SavedRequest{}, err
	}
	next := make([]model.SavedRequest, 0, len(items))
	for _, item := range items {
		if item.ID != id {
			next = append(next, item)
		}
	}
	return next, s.store.SaveCollections(next)
}

// ListRecentFiles returns recently opened session files, newest first.
func (s *WorkspaceService) ListRecentFiles() ([]model.RecentFile, error) {
	items, err := s.store.LoadRecentFiles()
	if err != nil {
		return []model.RecentFile{}, err
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].At > items[j].At })
	return items, nil
}

// AddRecentFile records a recent session file.
func (s *WorkspaceService) AddRecentFile(name string) ([]model.RecentFile, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return s.ListRecentFiles()
	}
	items, err := s.store.LoadRecentFiles()
	if err != nil {
		return []model.RecentFile{}, err
	}
	now := time.Now().UnixMilli()
	next := make([]model.RecentFile, 0, len(items)+1)
	for _, item := range items {
		if item.Name != name {
			next = append(next, item)
		}
	}
	next = append([]model.RecentFile{{Name: name, At: now}}, next...)
	if len(next) > 20 {
		next = next[:20]
	}
	return next, s.store.SaveRecentFiles(next)
}

// ClearRecentFiles clears the recent files list.
func (s *WorkspaceService) ClearRecentFiles() error {
	return s.store.SaveRecentFiles([]model.RecentFile{})
}

// ExportSessionContent serializes the current traffic session for download.
func (s *WorkspaceService) ExportSessionContent() (string, error) {
	archive := sessionArchive{
		AppIcons: map[string]string{},
		Records:  s.capture.ExportSnapshot(),
	}
	data, err := json.MarshalIndent(archive, "", "  ")
	if err != nil {
		return "", err
	}
	_, _ = s.AddRecentFile(fmt.Sprintf("session-%d.json", time.Now().UnixMilli()))
	return string(data), nil
}

// ImportSessionContent merges a JSON session archive into the current traffic list.
func (s *WorkspaceService) ImportSessionContent(content string) (int, error) {
	trimmed := strings.TrimSpace(content)
	if trimmed == "" {
		return 0, fmt.Errorf("session content is empty")
	}

	var archive sessionArchive
	if err := json.Unmarshal([]byte(trimmed), &archive); err != nil {
		var records []*model.TrafficRecord
		if arrayErr := json.Unmarshal([]byte(trimmed), &records); arrayErr != nil {
			return 0, fmt.Errorf("invalid session JSON: %w", err)
		}
		archive.Records = records
	}
	if len(archive.Records) == 0 {
		return 0, fmt.Errorf("session contains no traffic records")
	}

	for _, rec := range archive.Records {
		if rec == nil {
			continue
		}
		if rec.AppIcon == "" && archive.AppIcons != nil {
			key := rec.AppID
			if key == "" {
				key = rec.AppName
			}
			rec.AppIcon = archive.AppIcons[key]
		}
		if rec.State == model.StateConnecting || rec.State == model.StateSending || rec.State == model.StateReceiving {
			rec.State = model.StateCompleted
		}
	}
	current := s.capture.ExportSnapshot()
	merged := make([]*model.TrafficRecord, 0, len(current)+len(archive.Records))
	seen := make(map[string]struct{}, len(current))
	for _, rec := range current {
		if rec == nil {
			continue
		}
		seen[rec.ID] = struct{}{}
		merged = append(merged, rec)
	}
	added := 0
	for _, rec := range archive.Records {
		if rec == nil || rec.ID == "" {
			continue
		}
		if _, ok := seen[rec.ID]; ok {
			continue
		}
		seen[rec.ID] = struct{}{}
		merged = append(merged, rec)
		added++
	}
	sort.SliceStable(merged, func(i, j int) bool { return merged[i].Sequence < merged[j].Sequence })
	s.capture.LoadRecords(merged)
	_ = s.store.SaveCapturedTraffic(merged)
	s.bus.NotifyTrafficChanged()
	s.bus.Emit("session:imported", map[string]any{"count": added})
	_, _ = s.AddRecentFile(fmt.Sprintf("imported-%d.json", time.Now().UnixMilli()))
	return added, nil
}

// RecoverSession restores the last autosaved traffic archive from disk.
func (s *WorkspaceService) RecoverSession() (int, error) {
	records, err := s.store.LoadCapturedTraffic()
	if err != nil {
		return 0, err
	}
	if len(records) == 0 {
		return 0, fmt.Errorf("no recoverable session found")
	}
	s.capture.LoadRecords(records)
	s.bus.NotifyTrafficChanged()
	return len(records), nil
}
