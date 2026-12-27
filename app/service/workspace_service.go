package service

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
	"github.com/jhump/protoreflect/desc/protoparse"
)

func validateProtoContent(name, content string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "spec.proto"
	}
	parser := protoparse.Parser{
		Accessor: protoparse.FileContentsFromMap(map[string]string{
			name: content,
		}),
	}
	if _, err := parser.ParseFiles(name); err != nil {
		return fmt.Errorf("Proto 语法错误：%s", err.Error())
	}
	return nil
}

type sessionArchive struct {
	AppIcons map[string]string      `json:"appIcons,omitempty"`
	Records  []*model.TrafficRecord `json:"records"`
}

type cachedDebugSession struct {
	records     []*model.TrafficRecord
	byID        map[string]*model.TrafficRecord
	blobStore   *storage.BlobStore
	approxBytes int64
}

const (
	maxCachedDebugSessions = 2
	maxHistCacheBytes      = 64 * 1024 * 1024 // 64 MB cap across cached history/parked sessions
)

// WorkspaceService owns local environments, API collections, recent files, and session archives.
type WorkspaceService struct {
	store       *storage.Store
	capture     *capture.Manager
	bus         *eventbus.Bus
	entitlement *entitlement.Manager

	onTrafficReplaced func()

	histCacheMu    sync.RWMutex
	histCache      map[string]*cachedDebugSession
	histCacheOrder []string
	histCacheBytes int64
}

// NewWorkspaceService constructs a WorkspaceService.
func NewWorkspaceService(store *storage.Store, capMgr *capture.Manager, bus *eventbus.Bus) *WorkspaceService {
	return &WorkspaceService{store: store, capture: capMgr, bus: bus}
}

// SetEntitlement attaches the entitlement manager for workspace quota checks.
func (s *WorkspaceService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// SetOnTrafficReplaced registers a callback invoked after live traffic is replaced or cleared from WorkspaceService.
func (s *WorkspaceService) SetOnTrafficReplaced(fn func()) {
	s.onTrafficReplaced = fn
}

// CloseCache closes any open read-only history BlobStores held in the LRU cache.
func (s *WorkspaceService) CloseCache() {
	s.invalidateDebugSessionCache("")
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
	if s.entitlement != nil {
		nonGlobal := 0
		for _, env := range items {
			if !env.IsGlobal {
				nonGlobal++
			}
			varCount := len(env.Items)
			if len(env.Variables) > varCount {
				varCount = len(env.Variables)
			}
			if err := s.entitlement.CheckQuota(entitlement.QuotaEnvVarsPerSet, varCount); err != nil {
				return err
			}
		}
		if err := s.entitlement.CheckQuota(entitlement.QuotaEnvCount, nonGlobal); err != nil {
			return err
		}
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

// ListCollectionFolders returns API collection folder names (including empty ones).
func (s *WorkspaceService) ListCollectionFolders() ([]string, error) {
	folders, err := s.store.LoadCollectionFolders()
	if err != nil {
		return []string{}, err
	}
	items, _ := s.store.LoadCollections()
	seen := make(map[string]struct{}, len(folders)+len(items))
	out := make([]string, 0, len(folders)+len(items))
	add := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" {
			return
		}
		if _, ok := seen[name]; ok {
			return
		}
		seen[name] = struct{}{}
		out = append(out, name)
	}
	for _, f := range folders {
		add(f)
	}
	for _, item := range items {
		add(item.Folder)
	}
	sort.Strings(out)
	return out, nil
}

// CreateCollectionFolder creates an empty API collection folder.
func (s *WorkspaceService) CreateCollectionFolder(name string) ([]string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("集合名称不能为空")
	}
	folders, err := s.ListCollectionFolders()
	if err != nil {
		return nil, err
	}
	for _, f := range folders {
		if strings.EqualFold(f, name) {
			return folders, nil
		}
	}
	folders = append(folders, name)
	sort.Strings(folders)
	if err := s.store.SaveCollectionFolders(folders); err != nil {
		return nil, err
	}
	return folders, nil
}

// RenameCollectionFolder renames an API collection folder, its requests, and its metadata.
func (s *WorkspaceService) RenameCollectionFolder(oldName, newName string) ([]string, error) {
	oldName = strings.TrimSpace(oldName)
	newName = strings.TrimSpace(newName)
	if oldName == "" || newName == "" {
		return nil, fmt.Errorf("集合名称不能为空")
	}
	if oldName == newName {
		return s.ListCollectionFolders()
	}
	folders, err := s.ListCollectionFolders()
	if err != nil {
		return nil, err
	}
	for _, f := range folders {
		if strings.EqualFold(f, newName) && !strings.EqualFold(f, oldName) {
			return nil, fmt.Errorf("集合「%s」已存在", newName)
		}
	}
	nextFolders := make([]string, 0, len(folders))
	replaced := false
	for _, f := range folders {
		if f == oldName || strings.HasPrefix(f, oldName+"/") {
			nextFolders = append(nextFolders, newName+strings.TrimPrefix(f, oldName))
			replaced = true
		} else {
			nextFolders = append(nextFolders, f)
		}
	}
	if !replaced {
		nextFolders = append(nextFolders, newName)
	}
	sort.Strings(nextFolders)
	if err := s.store.SaveCollectionFolders(nextFolders); err != nil {
		return nil, err
	}
	items, err := s.store.LoadCollections()
	if err == nil {
		changed := false
		for i := range items {
			folder := strings.TrimSpace(items[i].Folder)
			if folder == oldName || strings.HasPrefix(folder, oldName+"/") {
				items[i].Folder = newName + strings.TrimPrefix(folder, oldName)
				changed = true
			}
		}
		if changed {
			_ = s.store.SaveCollections(items)
		}
	}
	metas, err := s.store.LoadCollectionMetas()
	if err == nil {
		changedMeta := false
		for key, meta := range metas {
			if key == oldName || strings.HasPrefix(key, oldName+"/") {
				delete(metas, key)
				nextKey := newName + strings.TrimPrefix(key, oldName)
				meta.Name = nextKey
				metas[nextKey] = meta
				changedMeta = true
			}
		}
		if changedMeta {
			_ = s.store.SaveCollectionMetas(metas)
		}
	}
	return nextFolders, nil
}

// DeleteCollectionFolder deletes an API collection folder, its requests, and its metadata.
func (s *WorkspaceService) DeleteCollectionFolder(name string) ([]string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("集合名称不能为空")
	}
	folders, err := s.ListCollectionFolders()
	if err != nil {
		return nil, err
	}
	nextFolders := make([]string, 0, len(folders))
	for _, f := range folders {
		if f != name && !strings.HasPrefix(f, name+"/") {
			nextFolders = append(nextFolders, f)
		}
	}
	if err := s.store.SaveCollectionFolders(nextFolders); err != nil {
		return nil, err
	}
	items, err := s.store.LoadCollections()
	if err == nil {
		nextItems := make([]model.SavedRequest, 0, len(items))
		for _, item := range items {
			folder := strings.TrimSpace(item.Folder)
			if folder != name && !strings.HasPrefix(folder, name+"/") {
				nextItems = append(nextItems, item)
			}
		}
		if len(nextItems) != len(items) {
			_ = s.store.SaveCollections(nextItems)
		}
	}
	metas, err := s.store.LoadCollectionMetas()
	if err == nil {
		changedMeta := false
		for key := range metas {
			if key == name || strings.HasPrefix(key, name+"/") {
				delete(metas, key)
				changedMeta = true
			}
		}
		if changedMeta {
			_ = s.store.SaveCollectionMetas(metas)
		}
	}
	return nextFolders, nil
}

// GetCollectionMeta returns collection-level config for a folder (empty defaults if missing).
func (s *WorkspaceService) GetCollectionMeta(name string) (model.CollectionMeta, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return model.CollectionMeta{}, fmt.Errorf("集合名称不能为空")
	}
	all, err := s.store.LoadCollectionMetas()
	if err != nil {
		return model.CollectionMeta{}, err
	}
	if meta, ok := all[name]; ok {
		if meta.Name == "" {
			meta.Name = name
		}
		if meta.AuthType == "" {
			meta.AuthType = "none"
		}
		return meta, nil
	}
	return model.CollectionMeta{Name: name, AuthType: "none"}, nil
}

// SaveCollectionMeta persists collection-level config for a folder.
func (s *WorkspaceService) SaveCollectionMeta(meta model.CollectionMeta) (model.CollectionMeta, error) {
	meta.Name = strings.TrimSpace(meta.Name)
	if meta.Name == "" {
		return model.CollectionMeta{}, fmt.Errorf("集合名称不能为空")
	}
	if meta.AuthType == "" {
		meta.AuthType = "none"
	}
	meta.UpdatedAt = time.Now().UnixMilli()
	all, err := s.store.LoadCollectionMetas()
	if err != nil {
		return model.CollectionMeta{}, err
	}
	if all == nil {
		all = map[string]model.CollectionMeta{}
	}
	all[meta.Name] = meta
	if err := s.store.SaveCollectionMetas(all); err != nil {
		return model.CollectionMeta{}, err
	}
	return meta, nil
}

// CreateSessionFromIDs builds a session archive from selected traffic ids and records it as a recent file.
func (s *WorkspaceService) CreateSessionFromIDs(ids []string) (string, error) {
	if len(ids) == 0 {
		return "", fmt.Errorf("未选择流量记录")
	}
	records := make([]*model.TrafficRecord, 0, len(ids))
	for _, id := range ids {
		if rec, ok := s.capture.GetByID(id); ok && rec != nil {
			records = append(records, rec)
		}
	}
	if len(records) == 0 {
		return "", fmt.Errorf("未找到可导出的流量记录")
	}
	name := fmt.Sprintf("session-%d.json", time.Now().UnixMilli())
	archive := sessionArchive{AppIcons: map[string]string{}, Records: records}
	data, err := json.MarshalIndent(archive, "", "  ")
	if err != nil {
		return "", err
	}
	sessionsDir := filepath.Join(s.store.DataDir(), "sessions")
	if err := os.MkdirAll(sessionsDir, 0o755); err != nil {
		return "", err
	}
	path := filepath.Join(sessionsDir, name)
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return "", err
	}
	items, err := s.store.LoadRecentFiles()
	if err != nil {
		return "", err
	}
	now := time.Now().UnixMilli()
	next := make([]model.RecentFile, 0, len(items)+1)
	for _, item := range items {
		if item.Name != name {
			next = append(next, item)
		}
	}
	next = append([]model.RecentFile{{Name: name, Path: path, At: now}}, next...)
	if len(next) > 20 {
		next = next[:20]
	}
	if err := s.store.SaveRecentFiles(next); err != nil {
		return "", err
	}
	s.bus.Emit("session:created", map[string]any{"name": name, "path": path, "count": len(records)})
	return name, nil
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
		if s.entitlement != nil {
			if err := s.entitlement.CheckQuota(entitlement.QuotaCollectionItems, len(items)+1); err != nil {
				return items, err
			}
			folders := map[string]struct{}{}
			for _, it := range items {
				if f := strings.TrimSpace(it.Folder); f != "" {
					folders[f] = struct{}{}
				}
			}
			if f := strings.TrimSpace(req.Folder); f != "" {
				folders[f] = struct{}{}
			}
			if err := s.entitlement.CheckQuota(entitlement.QuotaCollectionFolders, len(folders)); err != nil {
				return items, err
			}
		}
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

// ListSpecFolders returns Protobuf specification folder names (including empty ones).
func (s *WorkspaceService) ListSpecFolders() ([]string, error) {
	folders, err := s.store.LoadSpecFolders()
	if err != nil {
		return []string{}, err
	}
	items, _ := s.store.LoadSpecs()
	seen := map[string]struct{}{}
	out := make([]string, 0, len(folders)+len(items))
	add := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" {
			return
		}
		key := strings.ToLower(name)
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		out = append(out, name)
	}
	for _, f := range folders {
		add(f)
	}
	for _, item := range items {
		add(item.Folder)
	}
	sort.Strings(out)
	return out, nil
}

// CreateSpecFolder creates an empty Protobuf specification folder under the app data dir.
func (s *WorkspaceService) CreateSpecFolder(name string) ([]string, error) {
	name = strings.TrimSpace(name)
	if err := validateSpecSegment(name); err != nil {
		return nil, fmt.Errorf("规范文件夹名称无效")
	}
	folders, err := s.ListSpecFolders()
	if err != nil {
		return nil, err
	}
	for _, f := range folders {
		if strings.EqualFold(f, name) {
			return folders, nil
		}
	}
	folders = append(folders, name)
	sort.Strings(folders)
	if err := s.store.SaveSpecFolders(folders); err != nil {
		return nil, err
	}
	_ = os.MkdirAll(filepath.Join(s.store.DataDir(), "specs", name), 0o755)
	return folders, nil
}

// ListSpecs returns all saved Protobuf specification files.
func (s *WorkspaceService) ListSpecs() ([]model.SavedSpecFile, error) {
	items, err := s.store.LoadSpecs()
	if err != nil {
		return []model.SavedSpecFile{}, err
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].UpdatedAt > items[j].UpdatedAt })
	return items, nil
}

func validateSpecSegment(raw string) error {
	v := strings.TrimSpace(raw)
	if v == "" || v == "." || v == ".." || strings.ContainsAny(v, `/\:`+"\x00") || filepath.IsAbs(v) {
		return fmt.Errorf("invalid spec path segment")
	}
	return nil
}

// ResolveSpecPath returns the absolute path of a saved Protobuf file under dataDir/specs.
func (s *WorkspaceService) ResolveSpecPath(folder, name string) (string, error) {
	folder = strings.TrimSpace(folder)
	name = strings.TrimSpace(name)
	if err := validateSpecSegment(folder); err != nil {
		return "", fmt.Errorf("规范文件无效")
	}
	if err := validateSpecSegment(name); err != nil {
		return "", fmt.Errorf("规范文件无效")
	}
	root := filepath.Join(s.store.DataDir(), "specs")
	if resolvedRoot, err := filepath.EvalSymlinks(root); err == nil {
		root = resolvedRoot
	}
	path := filepath.Join(root, folder, name)
	if resolvedPath, err := filepath.EvalSymlinks(path); err == nil {
		path = resolvedPath
	}
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("规范文件无效")
	}
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return "", fmt.Errorf("规范文件不存在")
	}
	return path, nil
}

// SaveSpec inserts or updates a Protobuf specification file.
func (s *WorkspaceService) SaveSpec(spec model.SavedSpecFile) ([]model.SavedSpecFile, error) {
	spec.Folder = strings.TrimSpace(spec.Folder)
	spec.Name = strings.TrimSpace(spec.Name)
	if err := validateSpecSegment(spec.Folder); err != nil {
		return nil, fmt.Errorf("规范文件夹名称无效")
	}
	if err := validateSpecSegment(spec.Name); err != nil {
		return nil, fmt.Errorf("规范文件名称无效")
	}
	if !strings.HasSuffix(strings.ToLower(spec.Name), ".proto") {
		spec.Name += ".proto"
	}
	if err := validateProtoContent(spec.Name, spec.Content); err != nil {
		return nil, err
	}
	items, err := s.store.LoadSpecs()
	if err != nil {
		return []model.SavedSpecFile{}, err
	}
	now := time.Now().UnixMilli()
	if spec.ID == "" {
		spec.ID = fmt.Sprintf("spec_%d", now)
	}
	spec.UpdatedAt = now
	if spec.CreatedAt == 0 {
		spec.CreatedAt = now
	}
	found := false
	for i := range items {
		if items[i].ID == spec.ID {
			items[i] = spec
			found = true
			break
		}
	}
	if !found {
		if s.entitlement != nil {
			if err := s.entitlement.CheckQuota(entitlement.QuotaGrpcProtoFiles, len(items)+1); err != nil {
				return items, err
			}
		}
		items = append(items, spec)
	}
	folders, _ := s.store.LoadSpecFolders()
	hasFolder := false
	for _, f := range folders {
		if strings.EqualFold(f, spec.Folder) {
			hasFolder = true
			break
		}
	}
	if !hasFolder {
		folders = append(folders, spec.Folder)
		sort.Strings(folders)
		_ = s.store.SaveSpecFolders(folders)
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].UpdatedAt > items[j].UpdatedAt })
	return items, s.store.SaveSpecs(items)
}

// DeleteSpec removes a Protobuf specification file.
func (s *WorkspaceService) DeleteSpec(id string) ([]model.SavedSpecFile, error) {
	items, err := s.store.LoadSpecs()
	if err != nil {
		return []model.SavedSpecFile{}, err
	}
	var removed *model.SavedSpecFile
	next := make([]model.SavedSpecFile, 0, len(items))
	for i := range items {
		if items[i].ID == id {
			cp := items[i]
			removed = &cp
			continue
		}
		next = append(next, items[i])
	}
	if err := s.store.SaveSpecs(next); err != nil {
		return nil, err
	}
	if removed != nil && validateSpecSegment(removed.Folder) == nil && validateSpecSegment(removed.Name) == nil {
		root := filepath.Join(s.store.DataDir(), "specs")
		target := filepath.Join(root, strings.TrimSpace(removed.Folder), strings.TrimSpace(removed.Name))
		if rel, err := filepath.Rel(root, target); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			_ = os.Remove(target)
		}
	}
	return next, nil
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

const restHistoryLimit = 200

func (s *WorkspaceService) historyRetentionDays() int {
	days := 7
	prefs, err := s.store.LoadPrefs()
	if err == nil && prefs.HistoryRetentionDays != nil {
		days = *prefs.HistoryRetentionDays
	}
	if s.entitlement != nil {
		if limit := s.entitlement.QuotaLimit(entitlement.QuotaHistoryDays); limit >= 0 && (days <= 0 || days > limit) {
			return limit
		}
	}
	return days
}

// ListRestHistory returns REST API history, newest first.
func (s *WorkspaceService) ListRestHistory() ([]model.RestHistoryEntry, error) {
	items, err := s.store.LoadRestHistory()
	if err != nil {
		return []model.RestHistoryEntry{}, err
	}
	if days := s.historyRetentionDays(); days > 0 {
		cutoff := time.Now().AddDate(0, 0, -days).UnixMilli()
		kept := make([]model.RestHistoryEntry, 0, len(items))
		changed := false
		for _, item := range items {
			if item.At > 0 && item.At < cutoff {
				changed = true
				continue
			}
			kept = append(kept, item)
		}
		if changed {
			_ = s.store.SaveRestHistory(kept)
		}
		items = kept
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].At > items[j].At })
	return items, nil
}

// AddRestHistory appends a REST send snapshot to history.
func (s *WorkspaceService) AddRestHistory(entry model.RestHistoryEntry) ([]model.RestHistoryEntry, error) {
	items, err := s.store.LoadRestHistory()
	if err != nil {
		return []model.RestHistoryEntry{}, err
	}
	if strings.TrimSpace(entry.ID) == "" {
		entry.ID = fmt.Sprintf("rh_%d", time.Now().UnixNano())
	}
	if entry.At == 0 {
		entry.At = time.Now().UnixMilli()
	}
	entry.Method = strings.ToUpper(strings.TrimSpace(entry.Method))
	if entry.Method == "" {
		entry.Method = "GET"
	}
	entry.URL = strings.TrimSpace(entry.URL)
	next := append([]model.RestHistoryEntry{entry}, items...)
	if len(next) > restHistoryLimit {
		next = next[:restHistoryLimit]
	}
	if err := s.store.SaveRestHistory(next); err != nil {
		return []model.RestHistoryEntry{}, err
	}
	return next, nil
}

// DeleteRestHistory removes one history entry by id.
func (s *WorkspaceService) DeleteRestHistory(id string) ([]model.RestHistoryEntry, error) {
	id = strings.TrimSpace(id)
	items, err := s.store.LoadRestHistory()
	if err != nil {
		return []model.RestHistoryEntry{}, err
	}
	if id == "" {
		sort.SliceStable(items, func(i, j int) bool { return items[i].At > items[j].At })
		return items, nil
	}
	next := make([]model.RestHistoryEntry, 0, len(items))
	for _, item := range items {
		if item.ID != id {
			next = append(next, item)
		}
	}
	if err := s.store.SaveRestHistory(next); err != nil {
		return []model.RestHistoryEntry{}, err
	}
	sort.SliceStable(next, func(i, j int) bool { return next[i].At > next[j].At })
	return next, nil
}

// ClearRestHistory clears all REST API history.
func (s *WorkspaceService) ClearRestHistory() error {
	return s.store.SaveRestHistory([]model.RestHistoryEntry{})
}

// DebugSessionPayload contains the TrafficSummary rows and full records for a debug history session.
type DebugSessionPayload struct {
	Items   []model.TrafficSummary `json:"items"`
	Records []*model.TrafficRecord `json:"records"`
}

// ListDebugHistory returns persisted debug capture sessions newest first, respecting retention.
func (s *WorkspaceService) ListDebugHistory() ([]model.DebugSessionMeta, error) {
	items, err := s.store.ListDebugSessions(s.historyRetentionDays())
	if err != nil {
		return []model.DebugSessionMeta{}, err
	}
	return items, nil
}

func estimateSessionBytes(records []*model.TrafficRecord) int64 {
	var total int64
	for _, rec := range records {
		if rec == nil {
			continue
		}
		total += int64(512 + len(rec.URL) + len(rec.ReqBody) + len(rec.ReqBodyText) + len(rec.ReqBodyHex) + len(rec.RespBodyText) + len(rec.RespBodyHex) + len(rec.ReqRaw) + len(rec.RespRaw))
		for _, f := range rec.WSFrames {
			total += int64(len(f.PayloadText) + len(f.PayloadHex) + 64)
		}
		if rec.TLS != nil && rec.TLS.Certificate != nil {
			total += int64(len(rec.TLS.Certificate.PEM))
		}
		for _, h := range rec.ReqHeaders {
			total += int64(len(h.Key) + len(h.Value) + 16)
		}
		for _, h := range rec.RespHeaders {
			total += int64(len(h.Key) + len(h.Value) + 16)
		}
	}
	return total
}

func (s *WorkspaceService) putDebugSessionCache(id string, records []*model.TrafficRecord, blobStore *storage.BlobStore) (*cachedDebugSession, bool) {
	byID := make(map[string]*model.TrafficRecord, len(records))
	for _, rec := range records {
		if rec != nil && rec.ID != "" {
			byID[rec.ID] = rec
		}
	}
	sz := estimateSessionBytes(records)
	entry := &cachedDebugSession{
		records:     records,
		byID:        byID,
		blobStore:   blobStore,
		approxBytes: sz,
	}

	s.histCacheMu.Lock()
	if sz > maxHistCacheBytes {
		s.histCacheMu.Unlock()
		return entry, false
	}
	if s.histCache == nil {
		s.histCache = make(map[string]*cachedDebugSession)
	}
	var toClose []*storage.BlobStore
	if old, exists := s.histCache[id]; exists {
		s.histCacheBytes -= old.approxBytes
		if old.blobStore != nil && old.blobStore != blobStore {
			toClose = append(toClose, old.blobStore)
		}
		// Move existing key to tail for true LRU eviction.
		for i, k := range s.histCacheOrder {
			if k == id {
				s.histCacheOrder = append(s.histCacheOrder[:i], s.histCacheOrder[i+1:]...)
				break
			}
		}
		s.histCacheOrder = append(s.histCacheOrder, id)
	} else {
		s.histCacheOrder = append(s.histCacheOrder, id)
	}
	s.histCache[id] = entry
	s.histCacheBytes += sz
	for (len(s.histCacheOrder) > maxCachedDebugSessions || s.histCacheBytes > maxHistCacheBytes) && len(s.histCacheOrder) > 1 {
		evict := s.histCacheOrder[0]
		s.histCacheOrder = s.histCacheOrder[1:]
		if old, ok := s.histCache[evict]; ok {
			s.histCacheBytes -= old.approxBytes
			if old.blobStore != nil && old.blobStore != blobStore {
				toClose = append(toClose, old.blobStore)
			}
			delete(s.histCache, evict)
		}
	}
	s.histCacheMu.Unlock()

	for _, bs := range toClose {
		_ = bs.Close()
	}
	return entry, true
}

func (s *WorkspaceService) invalidateDebugSessionCache(id string) {
	var toClose []*storage.BlobStore
	s.histCacheMu.Lock()
	if id == "" {
		for _, old := range s.histCache {
			if old != nil && old.blobStore != nil {
				toClose = append(toClose, old.blobStore)
			}
		}
		s.histCache = nil
		s.histCacheOrder = nil
		s.histCacheBytes = 0
		s.histCacheMu.Unlock()
		for _, bs := range toClose {
			_ = bs.Close()
		}
		return
	}
	if old, ok := s.histCache[id]; ok {
		s.histCacheBytes -= old.approxBytes
		if old.blobStore != nil {
			toClose = append(toClose, old.blobStore)
		}
		delete(s.histCache, id)
	}
	next := s.histCacheOrder[:0]
	for _, k := range s.histCacheOrder {
		if k != id {
			next = append(next, k)
		}
	}
	s.histCacheOrder = next
	s.histCacheMu.Unlock()

	for _, bs := range toClose {
		_ = bs.Close()
	}
}

func (s *WorkspaceService) debugSessionWithinRetention(id string) error {
	if s.store == nil {
		return nil
	}
	meta, ok, err := s.store.DebugSessionMeta(id)
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("debug session %s not found", id)
	}
	days := s.historyRetentionDays()
	if days > 0 && meta.StartedAt > 0 && meta.StartedAt < time.Now().AddDate(0, 0, -days).UnixMilli() {
		return fmt.Errorf("ERR_QUOTA_EXCEEDED:%s:%d", entitlement.QuotaHistoryDays, days)
	}
	return nil
}

func (s *WorkspaceService) getOrLoadDebugSession(id string, refresh bool) (*cachedDebugSession, bool, error) {
	if err := s.debugSessionWithinRetention(id); err != nil {
		return nil, false, err
	}
	if !refresh {
		s.histCacheMu.RLock()
		entry := s.histCache[id]
		s.histCacheMu.RUnlock()
		if entry != nil {
			return entry, true, nil
		}
	}
	records, bs, err := s.store.LoadDebugSessionIndex(id)
	if err != nil {
		return nil, false, err
	}
	entry, cached := s.putDebugSessionCache(id, records, bs)
	return entry, cached, nil
}

func fillRecordRawOnDemand(rec *model.TrafficRecord) *model.TrafficRecord {
	if rec == nil {
		return nil
	}
	cp := *rec
	if cp.ReqRaw == "" {
		cp.ReqRaw = proxy.BuildRecordRawReq(&cp)
	}
	if cp.RespRaw == "" {
		cp.RespRaw = proxy.BuildRecordRawResp(&cp)
	}
	return &cp
}

// LoadDebugHistorySessionItems loads only lightweight TrafficSummary rows for a persisted debug session.
func (s *WorkspaceService) LoadDebugHistorySessionItems(id string) ([]model.TrafficSummary, error) {
	entry, cached, err := s.getOrLoadDebugSession(id, true)
	if err != nil {
		return []model.TrafficSummary{}, err
	}
	if !cached && entry.blobStore != nil {
		defer entry.blobStore.Close()
	}
	items := make([]model.TrafficSummary, 0, len(entry.records))
	for _, rec := range entry.records {
		if rec == nil {
			continue
		}
		items = append(items, rec.ToSummaryWithHeaderKeys(nil))
	}
	return items, nil
}

// LoadDebugHistoryRecord returns a single full TrafficRecord from a persisted debug session,
// hydrating offloaded cold payloads on demand.
func (s *WorkspaceService) LoadDebugHistoryRecord(sessionID string, recordID string) (*model.TrafficRecord, error) {
	if recordID == "" {
		return nil, nil
	}
	entry, cached, err := s.getOrLoadDebugSession(sessionID, false)
	if err != nil {
		return nil, err
	}
	if !cached && entry.blobStore != nil {
		defer entry.blobStore.Close()
	}
	if rec, ok := entry.byID[recordID]; ok {
		hydrated := storage.HydrateDebugRecord(rec, entry.blobStore)
		return fillRecordRawOnDemand(hydrated), nil
	}
	return nil, nil
}

// ParkedSessionResult summarizes a backend-stored session tab without transferring full records to the frontend.
type ParkedSessionResult struct {
	SessionID string                 `json:"sessionId"`
	Items     []model.TrafficSummary `json:"items"`
}

func (s *WorkspaceService) parkedSessionsDir() string {
	return filepath.Join(s.store.DataDir(), "parked_sessions")
}

func (s *WorkspaceService) parkedSessionPath(sessionID string) string {
	safe := filepath.Base(strings.TrimSpace(sessionID))
	return filepath.Join(s.parkedSessionsDir(), safe+".json.gz")
}

func (s *WorkspaceService) saveParkedSessionRecords(sessionID string, records []*model.TrafficRecord, hydrate func(*model.TrafficRecord) *model.TrafficRecord) error {
	if err := os.MkdirAll(s.parkedSessionsDir(), 0o755); err != nil {
		return err
	}
	compressed, err := storage.MarshalCompactCaptureWithHydrate(records, hydrate)
	if err != nil {
		return err
	}
	path := s.parkedSessionPath(sessionID)
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, compressed, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (s *WorkspaceService) loadParkedSessionRecords(sessionID string) ([]*model.TrafficRecord, error) {
	cacheKey := "parked:" + sessionID
	s.histCacheMu.RLock()
	entry := s.histCache[cacheKey]
	s.histCacheMu.RUnlock()
	if entry != nil {
		return entry.records, nil
	}
	data, err := os.ReadFile(s.parkedSessionPath(sessionID))
	if err != nil {
		return nil, err
	}
	records, err := storage.UnmarshalCompactCapture(data)
	if err != nil {
		return nil, err
	}
	s.putDebugSessionCache(cacheKey, records, nil)
	return records, nil
}

// CreateParkedSession snapshots selected live capture IDs on the backend and returns only lightweight summaries.
func (s *WorkspaceService) CreateParkedSession(ids []string) (ParkedSessionResult, error) {
	if len(ids) == 0 {
		return ParkedSessionResult{}, fmt.Errorf("未选择流量记录")
	}
	records := make([]*model.TrafficRecord, 0, len(ids))
	items := make([]model.TrafficSummary, 0, len(ids))
	for _, id := range ids {
		if rec, ok := s.capture.GetByID(id); ok && rec != nil {
			records = append(records, rec)
			items = append(items, rec.ToSummaryWithHeaderKeys(nil))
		}
	}
	if len(records) == 0 {
		return ParkedSessionResult{}, fmt.Errorf("未找到可导出的流量记录")
	}
	sessionID := fmt.Sprintf("session_%d", time.Now().UnixNano())
	if err := s.saveParkedSessionRecords(sessionID, records, nil); err != nil {
		return ParkedSessionResult{}, err
	}
	s.putDebugSessionCache("parked:"+sessionID, records, nil)
	return ParkedSessionResult{SessionID: sessionID, Items: items}, nil
}

// LoadParkedSessionRecord returns a single full TrafficRecord from a parked session tab.
func (s *WorkspaceService) LoadParkedSessionRecord(sessionID string, recordID string) (*model.TrafficRecord, error) {
	if sessionID == "" || recordID == "" {
		return nil, nil
	}
	if _, err := s.loadParkedSessionRecords(sessionID); err != nil {
		return nil, err
	}
	cacheKey := "parked:" + sessionID
	s.histCacheMu.RLock()
	entry := s.histCache[cacheKey]
	s.histCacheMu.RUnlock()
	if entry != nil {
		if rec, ok := entry.byID[recordID]; ok {
			return fillRecordRawOnDemand(rec), nil
		}
	}
	return nil, nil
}

// DeleteParkedSession removes a parked session archive and evicts its cache when its tab closes.
func (s *WorkspaceService) DeleteParkedSession(sessionID string) error {
	if strings.TrimSpace(sessionID) == "" {
		return nil
	}
	s.invalidateDebugSessionCache("parked:" + sessionID)
	_ = os.Remove(s.parkedSessionPath(sessionID))
	return nil
}

// ActivateParkedSession swaps a parked or debug-history session into the live capture list on the backend,
// parking the previous live traffic (if any) without sending full records through frontend IPC.
func (s *WorkspaceService) ActivateParkedSession(parkedSessionID string, historySessionID string) (ParkedSessionResult, error) {
	var targetRecords []*model.TrafficRecord
	var err error
	if parkedSessionID != "" {
		targetRecords, err = s.loadParkedSessionRecords(parkedSessionID)
	} else if historySessionID != "" {
		if err := s.debugSessionWithinRetention(historySessionID); err != nil {
			return ParkedSessionResult{}, err
		}
		targetRecords, err = s.store.LoadDebugSession(historySessionID)
	} else {
		return ParkedSessionResult{}, fmt.Errorf("session id is empty")
	}
	if err != nil {
		return ParkedSessionResult{}, err
	}
	if len(targetRecords) == 0 {
		return ParkedSessionResult{}, fmt.Errorf("会话没有可激活的记录")
	}

	var parkedResult ParkedSessionResult
	live := s.capture.ExportSnapshot()
	if len(live) > 0 {
		parkID := fmt.Sprintf("session_%d_park", time.Now().UnixNano())
		if err := s.saveParkedSessionRecords(parkID, live, s.capture.HydrateRecord); err != nil {
			return ParkedSessionResult{}, err
		}
		parkItems := make([]model.TrafficSummary, 0, len(live))
		for _, rec := range live {
			if rec != nil {
				parkItems = append(parkItems, rec.ToSummaryWithHeaderKeys(nil))
			}
		}
		parkedResult = ParkedSessionResult{SessionID: parkID, Items: parkItems}
	}

	for _, rec := range targetRecords {
		if rec == nil {
			continue
		}
		if rec.State == model.StateConnecting || rec.State == model.StateSending || rec.State == model.StateReceiving {
			rec.State = model.StateCompleted
		}
	}
	s.capture.Clear()
	s.capture.LoadRecords(targetRecords)
	if s.onTrafficReplaced != nil {
		s.onTrafficReplaced()
	} else if compressed, err := storage.MarshalCompactCaptureWithHydrate(targetRecords, s.capture.HydrateRecord); err == nil {
		_ = s.store.SaveCapturedTrafficBytes(compressed)
	}
	s.bus.NotifyTrafficChanged()
	if parkedSessionID != "" {
		_ = s.DeleteParkedSession(parkedSessionID)
	}
	return parkedResult, nil
}

// LoadDebugHistorySession loads all summaries and full records for a persisted debug session.
func (s *WorkspaceService) LoadDebugHistorySession(id string) (DebugSessionPayload, error) {
	entry, cached, err := s.getOrLoadDebugSession(id, true)
	if err != nil {
		return DebugSessionPayload{Items: []model.TrafficSummary{}, Records: []*model.TrafficRecord{}}, err
	}
	if !cached && entry.blobStore != nil {
		defer entry.blobStore.Close()
	}
	items := make([]model.TrafficSummary, 0, len(entry.records))
	records := make([]*model.TrafficRecord, 0, len(entry.records))
	for _, rec := range entry.records {
		if rec == nil {
			continue
		}
		items = append(items, rec.ToSummary())
		if entry.blobStore != nil && rec.BlobLength > 0 {
			records = append(records, storage.HydrateDebugRecord(rec, entry.blobStore))
		} else {
			records = append(records, rec)
		}
	}
	return DebugSessionPayload{Items: items, Records: records}, nil
}

// DeleteDebugHistorySession deletes one debug history session and returns the updated list.
func (s *WorkspaceService) DeleteDebugHistorySession(id string) ([]model.DebugSessionMeta, error) {
	s.invalidateDebugSessionCache(id)
	if err := s.store.DeleteDebugSession(id); err != nil {
		return []model.DebugSessionMeta{}, err
	}
	return s.ListDebugHistory()
}

// ClearDebugHistory removes all persisted debug history sessions.
func (s *WorkspaceService) ClearDebugHistory() error {
	s.invalidateDebugSessionCache("")
	return s.store.ClearDebugSessions()
}

// ClearAllCache clears debug history, REST history, and live captured traffic without removing collections or environments.
func (s *WorkspaceService) ClearAllCache() error {
	s.invalidateDebugSessionCache("")
	_ = os.RemoveAll(s.parkedSessionsDir())
	_ = s.store.ClearDebugSessions()
	_ = s.store.SaveRestHistory([]model.RestHistoryEntry{})
	if s.capture != nil {
		s.capture.Clear()
		if s.onTrafficReplaced != nil {
			s.onTrafficReplaced()
		} else {
			_ = s.store.SaveCapturedTraffic(nil)
		}
		s.bus.NotifyTrafficChanged()
	}
	return nil
}

// ExportSessionContent serializes the current traffic session for download.
func (s *WorkspaceService) ExportSessionContent() (string, error) {
	raw := s.capture.ExportSnapshot()
	hydrated := make([]*model.TrafficRecord, 0, len(raw))
	for _, rec := range raw {
		if rec == nil {
			continue
		}
		if rec.BlobLength > 0 {
			rec = s.capture.HydrateRecord(rec)
		}
		hydrated = append(hydrated, rec)
	}
	archive := sessionArchive{
		AppIcons: map[string]string{},
		Records:  hydrated,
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
		if rec.BlobLength > 0 {
			rec = s.capture.HydrateRecord(rec)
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
	if s.onTrafficReplaced != nil {
		s.onTrafficReplaced()
	}
	s.bus.NotifyTrafficChanged()
	s.bus.Emit("session:imported", map[string]any{"count": added})
	_, _ = s.AddRecentFile(fmt.Sprintf("imported-%d.json", time.Now().UnixMilli()))
	return added, nil
}

// RecoverSession restores the last autosaved traffic WAL from disk.
func (s *WorkspaceService) RecoverSession() (int, error) {
	records, _, _, err := storage.ReadWALFile(s.store.LiveWALPath())
	if err != nil {
		return 0, err
	}
	if len(records) == 0 {
		return 0, fmt.Errorf("no recoverable session found")
	}
	s.capture.LoadRecordsWithBlobs(records, true)
	s.bus.NotifyTrafficChanged()
	return len(records), nil
}
