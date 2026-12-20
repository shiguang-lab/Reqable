package service

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/platform/procinfo"
	"github.com/askable/askable/storage"
)

// TrafficQueryResult combines filtered summaries, total count, and updated Workbench snapshot.
type TrafficQueryResult struct {
	Items              []model.TrafficSummary  `json:"items"`
	RemovedIDs         []string                `json:"removedIds,omitempty"`
	Incremental        bool                    `json:"incremental,omitempty"`
	Version            int64                   `json:"version"`
	TotalCount         int                     `json:"totalCount"`
	FilteredCount      int                     `json:"filteredCount"`
	Workbench          model.WorkbenchSnapshot `json:"workbench"`
	WorkbenchUnchanged bool                    `json:"workbenchUnchanged,omitempty"`
}

// CaptureService exposes traffic capture querying, Workbench aggregation, and record actions.
type CaptureService struct {
	captureMgr  *capture.Manager
	proxySrv    *proxy.Server
	store       *storage.Store
	bus         *eventbus.Bus
	prefs       *model.AppPrefs
	entitlement *entitlement.Manager

	bmMu     sync.RWMutex
	bmCfg    model.BookmarkConfig
	bmCfgVer int64

	bmCountMu        sync.Mutex
	bmCacheStructVer int64
	bmCacheCfgVer    int64
	bmCachedNodes    []model.BookmarkNode

	replayMu    sync.Mutex
	replayPools map[string]*http.Transport
}

// NewCaptureService constructs a CaptureService.
func NewCaptureService(
	captureMgr *capture.Manager,
	proxySrv *proxy.Server,
	store *storage.Store,
	bus *eventbus.Bus,
	prefs *model.AppPrefs,
) *CaptureService {
	cfg, err := store.LoadBookmarkConfig()
	if err != nil {
		cfg = model.DefaultBookmarkConfig()
	}
	cfg.EnsureDefaultFolder()
	return &CaptureService{
		captureMgr: captureMgr,
		proxySrv:   proxySrv,
		store:      store,
		bus:        bus,
		prefs:      prefs,
		bmCfg:      cfg,
	}
}

// SetEntitlement attaches the entitlement manager for capture/export/bookmark guards.
func (s *CaptureService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// QueryTraffic returns filtered TrafficSummary rows alongside real-time Workbench aggregations.
func (s *CaptureService) QueryTraffic(query model.FilterQuery) TrafficQueryResult {
	patterns := s.bookmarkPatternKeys()
	// onlyBookmarked: filter by all bookmark patterns in config
	if query.OnlyBookmarked && len(query.SelectedBookmarks) == 0 {
		query.OnlyBookmarked = false
		if len(patterns) == 0 {
			ver := s.captureMgr.Version()
			var wb model.WorkbenchSnapshot
			wbUnchanged := false
			if !query.OmitWorkbench {
				if query.KnownWorkbenchVer > 0 && query.KnownWorkbenchVer == ver {
					wbUnchanged = true
				} else {
					wb, ver = s.captureMgr.BuildWorkbenchCached(0)
					wb.Bookmarks = s.buildBookmarkNodes()
					stripKnownAppIcons(&wb, query.KnownAppIcons)
				}
			}
			return TrafficQueryResult{
				Items:              []model.TrafficSummary{},
				Version:            ver,
				TotalCount:         s.captureMgr.Count(),
				FilteredCount:      0,
				Workbench:          wb,
				WorkbenchUnchanged: wbUnchanged,
			}
		}
		query.SelectedBookmarks = patterns
	}
	items, removedIDs, incremental, total, ver := s.captureMgr.FilterSummariesDelta(query)
	if len(items) > 0 {
		s.bmMu.RLock()
		cfg := cloneBookmarkConfig(s.bmCfg)
		s.bmMu.RUnlock()
		for i := range items {
			if cfg.MatchesRecord(items[i].Host, items[i].Path) {
				items[i].Bookmarked = true
			}
		}
	}
	var wb model.WorkbenchSnapshot
	wbUnchanged := false
	if !query.OmitWorkbench {
		if query.KnownWorkbenchVer > 0 && query.KnownWorkbenchVer == ver {
			wbUnchanged = true
		} else {
			wb, ver = s.captureMgr.BuildWorkbenchCached(len(items))
			wb.Bookmarks = s.buildBookmarkNodes()
			stripKnownAppIcons(&wb, query.KnownAppIcons)
		}
	}
	return TrafficQueryResult{
		Items:              items,
		RemovedIDs:         removedIDs,
		Incremental:        incremental,
		Version:            ver,
		TotalCount:         total,
		FilteredCount:      len(items),
		Workbench:          wb,
		WorkbenchUnchanged: wbUnchanged,
	}
}

func stripKnownAppIcons(wb *model.WorkbenchSnapshot, known []string) {
	if wb == nil || len(known) == 0 || len(wb.Applications) == 0 {
		return
	}
	set := make(map[string]struct{}, len(known))
	for _, k := range known {
		if k != "" {
			set[k] = struct{}{}
		}
	}
	for i := range wb.Applications {
		app := &wb.Applications[i]
		if _, ok := set[app.AppID]; ok {
			app.AppIcon = ""
		} else if _, ok := set[app.AppName]; ok {
			app.AppIcon = ""
		}
	}
}

// GetRecordDetail fetches a full TrafficRecord including headers, decoded body, raw HTTP, and timing.
func (s *CaptureService) GetRecordDetail(id string) (*model.TrafficRecord, error) {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return nil, fmt.Errorf("traffic record %s not found", id)
	}
	if rec.TLS != nil && rec.TLS.Certificate != nil {
		proxy.BackfillServerCertInfo(rec.TLS.Certificate)
	}
	if rec.ReqRaw == "" {
		rec.ReqRaw = proxy.BuildRecordRawReq(rec)
	}
	if rec.RespRaw == "" {
		rec.RespRaw = proxy.BuildRecordRawResp(rec)
	}
	return rec, nil
}

// ClearTraffic clears all captured traffic records.
func (s *CaptureService) ClearTraffic() {
	s.captureMgr.Clear()
}

// ClearDomain clears captured records belonging to the specified host or host/path prefix.
func (s *CaptureService) ClearDomain(hostOrPath string) {
	s.captureMgr.ClearByDomain(hostOrPath)
}

// ClearOthersByDomain clears all records outside the specified host or host/path prefix.
func (s *CaptureService) ClearOthersByDomain(hostOrPath string) {
	s.captureMgr.ClearOthersByDomain(hostOrPath)
}

// ClearByApp clears captured records belonging to the specified application.
func (s *CaptureService) ClearByApp(appKey string) {
	s.captureMgr.ClearByApp(appKey)
}

// ClearOthersByApp clears all records not belonging to the specified application.
func (s *CaptureService) ClearOthersByApp(appKey string) {
	s.captureMgr.ClearOthersByApp(appKey)
}

// DeleteRecords deletes specific captured records by ID.
func (s *CaptureService) DeleteRecords(ids []string) {
	s.captureMgr.DeleteByIDs(ids)
}

// ClearBookmarks clears all items in the default bookmark folder (legacy API).
func (s *CaptureService) ClearBookmarks() {
	_, _ = s.ClearBookmarkFolder(model.DefaultBookmarkFolderID)
}

// ClearFavorites removes favorites from all records.
func (s *CaptureService) ClearFavorites() {
	s.captureMgr.ClearFavorites()
}

// SetRecording enables or pauses traffic recording.
func (s *CaptureService) SetRecording(enabled bool) bool {
	s.captureMgr.SetRecording(enabled)
	s.prefs.Recording = enabled
	_ = s.store.SavePrefs(*s.prefs)
	s.bus.NotifyTrafficChanged()
	return enabled
}

// GetBookmarkConfig returns the persisted workbench bookmark tree.
func (s *CaptureService) GetBookmarkConfig() model.BookmarkConfig {
	s.bmMu.RLock()
	defer s.bmMu.RUnlock()
	return cloneBookmarkConfig(s.bmCfg)
}

// AddBookmark adds a domain or path bookmark under the folder (default folder when empty).
// path empty → 添加域名; otherwise 添加路径.
func (s *CaptureService) AddBookmark(folderID, host, path string) (model.BookmarkConfig, error) {
	host = strings.TrimSpace(host)
	path = model.NormalizeBookmarkPath(path)
	if host == "" {
		return s.GetBookmarkConfig(), fmt.Errorf("书签主机不能为空")
	}
	if folderID == "" {
		folderID = model.DefaultBookmarkFolderID
	}
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	s.bmCfg.EnsureDefaultFolder()
	if _, _, _, ok := s.bmCfg.FindItemByPattern(folderID, host, path); ok {
		return cloneBookmarkConfig(s.bmCfg), nil
	}
	fi := -1
	for i, f := range s.bmCfg.Folders {
		if f.ID == folderID {
			fi = i
			break
		}
	}
	if fi < 0 {
		return cloneBookmarkConfig(s.bmCfg), fmt.Errorf("书签分组不存在")
	}
	if s.entitlement != nil {
		total := 0
		for _, f := range s.bmCfg.Folders {
			total += len(f.Items)
		}
		if err := s.entitlement.CheckQuota(entitlement.QuotaBookmarks, total+1); err != nil {
			return cloneBookmarkConfig(s.bmCfg), err
		}
	}
	item := model.BookmarkItem{
		ID:   model.NewBookmarkItemID(),
		Host: host,
		Path: path,
	}
	item.Name = item.DisplayName()
	s.bmCfg.Folders[fi].Items = append(s.bmCfg.Folders[fi].Items, item)
	if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
		return cloneBookmarkConfig(s.bmCfg), err
	}
	s.bmCfgVer++
	s.captureMgr.BumpVersion()
	s.bus.NotifyTrafficChanged()
	return cloneBookmarkConfig(s.bmCfg), nil
}

// AddBookmarkHost adds a domain-only bookmark (兼容旧调用).
func (s *CaptureService) AddBookmarkHost(folderID, host string) (model.BookmarkConfig, error) {
	return s.AddBookmark(folderID, host, "")
}

// RemoveBookmark removes a domain/path bookmark from the folder (empty folderID = any).
func (s *CaptureService) RemoveBookmark(folderID, host, path string) (model.BookmarkConfig, error) {
	host = strings.TrimSpace(host)
	path = model.NormalizeBookmarkPath(path)
	if host == "" {
		return s.GetBookmarkConfig(), fmt.Errorf("书签主机不能为空")
	}
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	fi, ii, _, ok := s.bmCfg.FindItemByPattern(folderID, host, path)
	if !ok {
		return cloneBookmarkConfig(s.bmCfg), nil
	}
	items := s.bmCfg.Folders[fi].Items
	s.bmCfg.Folders[fi].Items = append(items[:ii], items[ii+1:]...)
	if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
		return cloneBookmarkConfig(s.bmCfg), err
	}
	s.bmCfgVer++
	s.captureMgr.BumpVersion()
	s.bus.NotifyTrafficChanged()
	return cloneBookmarkConfig(s.bmCfg), nil
}

// RemoveBookmarkHost removes a domain-only bookmark (兼容旧调用).
func (s *CaptureService) RemoveBookmarkHost(folderID, host string) (model.BookmarkConfig, error) {
	return s.RemoveBookmark(folderID, host, "")
}

// RenameBookmarkItem renames a bookmark item pattern (host[/path]).
func (s *CaptureService) RenameBookmarkItem(itemID, pattern string) (model.BookmarkConfig, error) {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return s.GetBookmarkConfig(), fmt.Errorf("书签不能为空")
	}
	host := pattern
	path := ""
	if i := strings.Index(pattern, "/"); i >= 0 {
		host = pattern[:i]
		path = model.NormalizeBookmarkPath(pattern[i:])
	}
	if strings.TrimSpace(host) == "" {
		return s.GetBookmarkConfig(), fmt.Errorf("书签主机不能为空")
	}
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	fi, ii, _, ok := s.bmCfg.FindItem(itemID)
	if !ok {
		return cloneBookmarkConfig(s.bmCfg), fmt.Errorf("书签不存在")
	}
	s.bmCfg.Folders[fi].Items[ii].Host = host
	s.bmCfg.Folders[fi].Items[ii].Path = path
	s.bmCfg.Folders[fi].Items[ii].Name = s.bmCfg.Folders[fi].Items[ii].DisplayName()
	if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
		return cloneBookmarkConfig(s.bmCfg), err
	}
	s.bmCfgVer++
	s.captureMgr.BumpVersion()
	s.bus.NotifyTrafficChanged()
	return cloneBookmarkConfig(s.bmCfg), nil
}

// DeleteBookmarkItem deletes a bookmark item by id.
func (s *CaptureService) DeleteBookmarkItem(itemID string) (model.BookmarkConfig, error) {
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	fi, ii, _, ok := s.bmCfg.FindItem(itemID)
	if !ok {
		return cloneBookmarkConfig(s.bmCfg), nil
	}
	items := s.bmCfg.Folders[fi].Items
	s.bmCfg.Folders[fi].Items = append(items[:ii], items[ii+1:]...)
	if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
		return cloneBookmarkConfig(s.bmCfg), err
	}
	s.bmCfgVer++
	s.captureMgr.BumpVersion()
	s.bus.NotifyTrafficChanged()
	return cloneBookmarkConfig(s.bmCfg), nil
}

// CreateBookmarkFolder creates a new bookmark folder (官方「添加书签」弹窗内新建分组).
func (s *CaptureService) CreateBookmarkFolder(name string) (model.BookmarkConfig, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return s.GetBookmarkConfig(), fmt.Errorf("分组名称不能为空")
	}
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	s.bmCfg.EnsureDefaultFolder()
	for _, f := range s.bmCfg.Folders {
		if strings.EqualFold(strings.TrimSpace(f.Name), name) {
			return cloneBookmarkConfig(s.bmCfg), fmt.Errorf("分组已存在")
		}
	}
	folder := model.BookmarkFolder{
		ID:    model.NewBookmarkFolderID(),
		Name:  name,
		Items: []model.BookmarkItem{},
	}
	s.bmCfg.Folders = append(s.bmCfg.Folders, folder)
	if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
		return cloneBookmarkConfig(s.bmCfg), err
	}
	s.bmCfgVer++
	s.captureMgr.BumpVersion()
	s.bus.NotifyTrafficChanged()
	return cloneBookmarkConfig(s.bmCfg), nil
}

// ClearBookmarkFolder removes all items under a folder.
func (s *CaptureService) ClearBookmarkFolder(folderID string) (model.BookmarkConfig, error) {
	if folderID == "" {
		folderID = model.DefaultBookmarkFolderID
	}
	s.bmMu.Lock()
	defer s.bmMu.Unlock()
	for i, f := range s.bmCfg.Folders {
		if f.ID == folderID {
			s.bmCfg.Folders[i].Items = []model.BookmarkItem{}
			if err := s.store.SaveBookmarkConfig(s.bmCfg); err != nil {
				return cloneBookmarkConfig(s.bmCfg), err
			}
			s.bmCfgVer++
			s.captureMgr.BumpVersion()
			s.bus.NotifyTrafficChanged()
			return cloneBookmarkConfig(s.bmCfg), nil
		}
	}
	return cloneBookmarkConfig(s.bmCfg), fmt.Errorf("书签分组不存在")
}

// ToggleBookmark adds/removes the record's domain under the specified bookmark folder (or default folder).
func (s *CaptureService) ToggleBookmark(id string, bookmarked bool, folderID string) error {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return fmt.Errorf("record %s not found", id)
	}
	host := strings.TrimSpace(rec.Host)
	if host == "" {
		return fmt.Errorf("记录没有可书签的主机")
	}
	targetFolder := model.DefaultBookmarkFolderID
	if trimmed := strings.TrimSpace(folderID); trimmed != "" && !strings.HasPrefix(trimmed, "#") {
		s.bmMu.RLock()
		for _, f := range s.bmCfg.Folders {
			if f.ID == trimmed {
				targetFolder = trimmed
				break
			}
		}
		s.bmMu.RUnlock()
	}
	if bookmarked {
		_, err := s.AddBookmark(targetFolder, host, "")
		return err
	}
	_, err := s.RemoveBookmark(targetFolder, host, "")
	return err
}

func (s *CaptureService) bookmarkPatternKeys() []string {
	s.bmMu.RLock()
	defer s.bmMu.RUnlock()
	keys := make([]string, 0)
	for _, f := range s.bmCfg.Folders {
		for _, it := range f.Items {
			if k := it.PatternKey(); k != "" {
				keys = append(keys, k)
			}
		}
	}
	return keys
}

func (s *CaptureService) buildBookmarkNodes() []model.BookmarkNode {
	structVer := s.captureMgr.StructVersion()
	s.bmMu.RLock()
	cfg := cloneBookmarkConfig(s.bmCfg)
	cfgVer := s.bmCfgVer
	s.bmMu.RUnlock()

	s.bmCountMu.Lock()
	if s.bmCachedNodes != nil && s.bmCacheStructVer == structVer && s.bmCacheCfgVer == cfgVer {
		cached := s.bmCachedNodes
		s.bmCountMu.Unlock()
		return cached
	}
	s.bmCountMu.Unlock()

	totalItems := 0
	for _, f := range cfg.Folders {
		totalItems += len(f.Items)
	}
	flat := make([]model.BookmarkItem, 0, totalItems)
	for _, f := range cfg.Folders {
		flat = append(flat, f.Items...)
	}
	counts := s.captureMgr.CountBookmarksBatch(flat)

	nodes := make([]model.BookmarkNode, 0, len(cfg.Folders))
	offset := 0
	for _, f := range cfg.Folders {
		items := make([]model.BookmarkItemNode, 0, len(f.Items))
		for _, it := range f.Items {
			items = append(items, model.BookmarkItemNode{
				ID:    it.ID,
				Name:  it.DisplayName(),
				Host:  it.Host,
				Path:  it.Path,
				Count: counts[offset],
			})
			offset++
		}
		nodes = append(nodes, model.BookmarkNode{
			ID:        f.ID,
			Name:      f.Name,
			IsDefault: f.IsDefault || f.ID == model.DefaultBookmarkFolderID,
			Count:     len(items),
			Items:     items,
		})
	}

	if s.captureMgr.StructVersion() == structVer {
		s.bmCountMu.Lock()
		if s.bmCacheStructVer <= structVer && s.bmCacheCfgVer <= cfgVer {
			s.bmCacheStructVer = structVer
			s.bmCacheCfgVer = cfgVer
			s.bmCachedNodes = nodes
		}
		s.bmCountMu.Unlock()
	}
	return nodes
}

func cloneBookmarkConfig(cfg model.BookmarkConfig) model.BookmarkConfig {
	out := model.BookmarkConfig{Folders: make([]model.BookmarkFolder, len(cfg.Folders))}
	for i, f := range cfg.Folders {
		items := make([]model.BookmarkItem, len(f.Items))
		copy(items, f.Items)
		out.Folders[i] = model.BookmarkFolder{
			ID:        f.ID,
			Name:      f.Name,
			IsDefault: f.IsDefault,
			Items:     items,
		}
	}
	return out
}

// ToggleFavorite sets or clears favorite state on a record.
func (s *CaptureService) ToggleFavorite(id string, favorited bool) error {
	if _, ok := s.captureMgr.SetFavorite(id, favorited); !ok {
		return fmt.Errorf("record %s not found", id)
	}
	return nil
}

// SetHighlight assigns or clears a highlight color on one or more records.
func (s *CaptureService) SetHighlight(ids []string, color string) {
	s.captureMgr.SetHighlights(ids, color)
}

// SetNote updates the user note on a captured record.
func (s *CaptureService) SetNote(id, note string) error {
	if _, ok := s.captureMgr.SetNote(id, note); !ok {
		return fmt.Errorf("record %s not found", id)
	}
	return nil
}

// GenerateCURL exports a captured record as a cURL command.
func (s *CaptureService) GenerateCURL(id string) (string, error) {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return "", fmt.Errorf("record %s not found", id)
	}
	return proxy.GenerateCURL(rec), nil
}

// ReplayRecord replays a captured request through the active local proxy (so rewrites & capture apply).
func (s *CaptureService) ReplayRecord(id string) error {
	return s.ReplayRecordOptions(id, "debug", false)
}

// ReplayRecordOptions replays a captured request with proxy / connection-pool controls
// used by the official「重发选项」dialog.
// proxyMode: "system" | "debug" | "none" (跟随系统 / 跟随调试 / 不使用).
func (s *CaptureService) ReplayRecordOptions(id string, proxyMode string, performanceMode bool) error {
	return s.ReplayBatch([]string{id}, proxyMode, performanceMode, 1, 0, 0)
}

// ReplayBatch replays captured requests with optional delay, interval, and repeat count.
// A single immediate replay stays available on Free. Repeated or timed replay requires Pro.
func (s *CaptureService) ReplayBatch(ids []string, proxyMode string, performanceMode bool, times int, delayMs int, intervalMs int) error {
	if times <= 0 {
		times = 1
	}
	if times > 1000 || delayMs < 0 || intervalMs < 0 {
		return fmt.Errorf("invalid replay schedule")
	}
	if s.entitlement != nil {
		if performanceMode {
			if err := s.entitlement.RequireFeature(entitlement.FeatureReplayPerf); err != nil {
				return err
			}
		}
		if times > 1 || delayMs > 0 || intervalMs > 0 {
			if err := s.entitlement.RequireFeature(entitlement.FeatureReplayLoop); err != nil {
				return err
			}
		}
	}
	if delayMs > 0 {
		time.Sleep(time.Duration(delayMs) * time.Millisecond)
	}
	for i := 0; i < times; i++ {
		if i > 0 && intervalMs > 0 {
			time.Sleep(time.Duration(intervalMs) * time.Millisecond)
		}
		for _, id := range ids {
			if err := s.replayOne(id, proxyMode, performanceMode); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *CaptureService) replayOne(id string, proxyMode string, performanceMode bool) error {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return fmt.Errorf("record %s not found", id)
	}
	return s.dispatchHTTPRequest(rec.Method, rec.URL, rec.ReqHeaders, rec.ReqBody, proxyMode, performanceMode)
}

// CheckCompareLimit rejects compare sets larger than the current plan allows.
func (s *CaptureService) CheckCompareLimit(count int) error {
	if s.entitlement == nil {
		return nil
	}
	return s.entitlement.CheckQuota(entitlement.QuotaDiffMaxItems, count)
}

// ReplayEdited sends a modified/composed HTTP request through the active local proxy.
func (s *CaptureService) ReplayEdited(method, rawURL string, headers []model.HeaderEntry, body string) error {
	return s.dispatchHTTPRequest(method, rawURL, headers, []byte(body), "debug", false)
}

type harArchive struct {
	Log harLog `json:"log"`
}

type harLog struct {
	Version string     `json:"version"`
	Creator harCreator `json:"creator"`
	Pages   []any      `json:"pages,omitempty"`
	Entries []harEntry `json:"entries"`
}

type harCreator struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

type harEntry struct {
	StartedDateTime string      `json:"startedDateTime"`
	Time            float64     `json:"time"`
	Request         harRequest  `json:"request"`
	Response        harResponse `json:"response"`
}

type harRequest struct {
	Method      string       `json:"method"`
	URL         string       `json:"url"`
	HTTPVersion string       `json:"httpVersion"`
	Headers     []harHeader  `json:"headers"`
	QueryString []harQuery   `json:"queryString"`
	PostData    *harPostData `json:"postData,omitempty"`
}

type harResponse struct {
	Status      int         `json:"status"`
	StatusText  string      `json:"statusText"`
	HTTPVersion string      `json:"httpVersion"`
	Headers     []harHeader `json:"headers"`
	Content     harContent  `json:"content"`
}

type harHeader struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type harQuery struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type harPostData struct {
	MimeType string `json:"mimeType"`
	Text     string `json:"text"`
}

type harContent struct {
	Size     int64  `json:"size"`
	MimeType string `json:"mimeType"`
	Text     string `json:"text,omitempty"`
}

// ExportHAR serializes selected traffic records (or all records) as a HAR 1.2 archive.
func (s *CaptureService) ExportHAR(ids []string) (string, error) {
	var records []*model.TrafficRecord
	if len(ids) == 0 {
		records = s.captureMgr.ExportSnapshot()
	} else {
		for _, id := range ids {
			if rec, ok := s.captureMgr.GetByID(id); ok {
				records = append(records, rec)
			}
		}
	}
	if s.entitlement != nil {
		if err := s.entitlement.CheckQuota(entitlement.QuotaExportHARMax, len(records)); err != nil {
			return "", err
		}
	}
	entries := make([]harEntry, 0, len(records))
	for _, rec := range records {
		if rec == nil {
			continue
		}
		if rec.BlobLength > 0 {
			rec = s.captureMgr.HydrateRecord(rec)
		}
		entry := harEntry{
			StartedDateTime: time.UnixMilli(rec.Timing.StartMs).UTC().Format(time.RFC3339Nano),
			Time:            rec.Timing.TotalMs,
			Request: harRequest{
				Method:      rec.Method,
				URL:         rec.URL,
				HTTPVersion: rec.Protocol,
				Headers:     toHARHeaders(rec.ReqHeaders),
				QueryString: parseHARQuery(rec.RawQuery),
			},
			Response: harResponse{
				Status:      rec.StatusCode,
				StatusText:  rec.StatusText,
				HTTPVersion: rec.Protocol,
				Headers:     toHARHeaders(rec.RespHeaders),
				Content: harContent{
					Size:     rec.RespBodySize,
					MimeType: rec.ContentType,
					Text:     rec.RespBodyText,
				},
			},
		}
		if rec.ReqBodyText != "" {
			entry.Request.PostData = &harPostData{MimeType: rec.ReqContentType, Text: rec.ReqBodyText}
		}
		entries = append(entries, entry)
	}
	data, err := json.MarshalIndent(harArchive{Log: harLog{
		Version: "1.2",
		Creator: harCreator{Name: "Askable", Version: "1.0"},
		Entries: entries,
	}}, "", "  ")
	return string(data), err
}

func toHARHeaders(headers []model.HeaderEntry) []harHeader {
	out := make([]harHeader, 0, len(headers))
	for _, h := range headers {
		if h.Disabled {
			continue
		}
		out = append(out, harHeader{Name: h.Key, Value: h.Value})
	}
	return out
}

func parseHARQuery(raw string) []harQuery {
	if raw == "" {
		return []harQuery{}
	}
	parts := strings.Split(raw, "&")
	out := make([]harQuery, 0, len(parts))
	for _, part := range parts {
		kv := strings.SplitN(part, "=", 2)
		value := ""
		if len(kv) == 2 {
			value, _ = url.QueryUnescape(kv[1])
		}
		key, _ := url.QueryUnescape(kv[0])
		out = append(out, harQuery{Name: key, Value: value})
	}
	return out
}

func normalizeReplayProxyMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "system", "sys", "跟随系统":
		return "system"
	case "none", "off", "不使用", "无代理":
		return "none"
	default:
		return "debug"
	}
}

func (s *CaptureService) dispatchHTTPRequest(method, rawURL string, headers []model.HeaderEntry, body []byte, proxyMode string, performanceMode bool) error {
	if method == "" {
		method = http.MethodGet
	}
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return fmt.Errorf("replay url is empty")
	}
	proxyMode = normalizeReplayProxyMode(proxyMode)

	var bodyReader io.Reader
	if len(body) > 0 && !strings.EqualFold(method, http.MethodGet) && !strings.EqualFold(method, http.MethodHead) {
		bodyReader = bytes.NewReader(body)
	}
	req, err := http.NewRequest(strings.ToUpper(method), rawURL, bodyReader)
	if err != nil {
		return err
	}
	for _, h := range headers {
		key := strings.TrimSpace(h.Key)
		if h.Disabled || key == "" || isReplayHopHeader(key) {
			continue
		}
		req.Header.Add(key, h.Value)
	}

	followDebug := proxyMode == "debug" && s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != ""
	// Only the local debug proxy can land a natural capture row.
	capturedByProxy := followDebug && s.captureMgr != nil && s.captureMgr.IsRecording()
	tr := s.replayTransport(proxyMode, performanceMode)
	client := &http.Client{
		Transport: tr,
		Timeout:   30 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	start := time.Now()
	resp, rErr := client.Do(req)
	if rErr != nil {
		if !capturedByProxy {
			s.injectReplayRecord(req, headers, body, nil, nil, start, rErr)
		}
		return rErr
	}
	respBody, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !capturedByProxy {
		s.injectReplayRecord(req, headers, body, resp, respBody, start, nil)
	}
	return nil
}

func (s *CaptureService) injectReplayRecord(
	req *http.Request,
	reqHeaders []model.HeaderEntry,
	reqBody []byte,
	resp *http.Response,
	respBody []byte,
	start time.Time,
	reqErr error,
) {
	if s.captureMgr == nil || req == nil || req.URL == nil {
		return
	}
	id, seq, gen := s.captureMgr.NextIDWithGen()
	u := req.URL
	host := u.Hostname()
	port := u.Port()
	scheme := u.Scheme
	if port == "" {
		if scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	path := u.EscapedPath()
	if path == "" {
		path = "/"
	}
	now := time.Now()
	totalMs := float64(now.Sub(start).Microseconds()) / 1000.0

	reqCT := ""
	for _, h := range reqHeaders {
		if strings.EqualFold(h.Key, "Content-Type") && !h.Disabled {
			reqCT = h.Value
			break
		}
	}
	reqText, reqHex, reqBin := proxy.DecodeBodyForInspect(reqBody, "", reqCT)

	rec := &model.TrafficRecord{
		ID:             id,
		Sequence:       seq,
		ClearGen:       gen,
		Method:         req.Method,
		Scheme:         scheme,
		Host:           host,
		Port:           port,
		Path:           path,
		RawQuery:       u.RawQuery,
		URL:            u.String(),
		Protocol:       "HTTP/1.1",
		State:          model.StateCompleted,
		ReqHeaders:     append([]model.HeaderEntry(nil), reqHeaders...),
		ReqBody:        append([]byte(nil), reqBody...),
		ReqBodyText:    reqText,
		ReqBodyHex:     reqHex,
		ReqBodySize:    int64(len(reqBody)),
		ReqIsBinary:    reqBin,
		ReqContentType: reqCT,
		Source:         "replay",
		Device:         "本机",
		Timing: model.TimingInfo{
			StartMs:     start.UnixMilli(),
			TotalMs:     totalMs,
			ReqStartUs:  start.UnixMicro(),
			ReqEndUs:    start.UnixMicro(),
			RespStartUs: now.UnixMicro(),
			RespEndUs:   now.UnixMicro(),
		},
		CreatedAt: start,
		UpdatedAt: now,
	}
	self := procinfo.Self()
	rec.AppName = self.AppName
	rec.AppID = self.AppID
	rec.AppPath = self.AppPath
	rec.AppIcon = self.AppIcon
	rec.PID = self.PID

	if reqErr != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = reqErr.Error()
		rec.MediaCategory = model.MediaUnknown
	} else if resp != nil {
		rec.StatusCode = resp.StatusCode
		rec.StatusText = resp.Status
		rec.Protocol = resp.Proto
		respCT := resp.Header.Get("Content-Type")
		respCE := resp.Header.Get("Content-Encoding")
		respText, respHex, respBin := proxy.DecodeBodyForInspect(respBody, respCE, respCT)
		rec.ContentType = respCT
		rec.MediaCategory = model.ClassifyMediaCategory(respCT, resp.Proto, path)
		rec.RespHeaders = headerMapToEntries(resp.Header)
		rec.RespBody = append([]byte(nil), respBody...)
		rec.RespBodyText = respText
		rec.RespBodyHex = respHex
		rec.RespBodySize = int64(len(respBody))
		rec.RespIsBinary = respBin
	}
	s.captureMgr.ForceUpsert(rec)
}

func headerMapToEntries(h http.Header) []model.HeaderEntry {
	out := make([]model.HeaderEntry, 0, len(h))
	for k, vals := range h {
		for _, v := range vals {
			out = append(out, model.HeaderEntry{Key: k, Value: v})
		}
	}
	return out
}

func isReplayHopHeader(key string) bool {
	switch strings.ToLower(key) {
	case "content-length", "host", "connection", "keep-alive", "proxy-connection",
		"transfer-encoding", "upgrade", "te", "trailer", "proxy-authenticate",
		"proxy-authorization":
		return true
	default:
		return false
	}
}

func (s *CaptureService) replayTransport(proxyMode string, performanceMode bool) *http.Transport {
	proxyMode = normalizeReplayProxyMode(proxyMode)
	if performanceMode {
		key := proxyMode
		if proxyMode == "debug" && s.proxySrv != nil {
			key += "|" + s.proxySrv.Addr()
		}
		s.replayMu.Lock()
		defer s.replayMu.Unlock()
		if s.replayPools == nil {
			s.replayPools = make(map[string]*http.Transport)
		}
		tr, ok := s.replayPools[key]
		if !ok {
			tr = s.newReplayTransport(proxyMode)
			s.replayPools[key] = tr
		}
		return tr
	}
	return s.newReplayTransport(proxyMode)
}

func (s *CaptureService) applyReplayProxy(tr *http.Transport, proxyMode string) {
	if tr == nil {
		return
	}
	switch normalizeReplayProxyMode(proxyMode) {
	case "system":
		tr.Proxy = http.ProxyFromEnvironment
	case "debug":
		if s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
			if proxyURL := localProxyURL(s.proxySrv.Addr()); proxyURL != nil {
				tr.Proxy = http.ProxyURL(proxyURL)
				return
			}
		}
		tr.Proxy = nil
	default: // none
		tr.Proxy = nil
	}
}

func (s *CaptureService) newReplayTransport(proxyMode string) *http.Transport {
	proxyMode = normalizeReplayProxyMode(proxyMode)
	tr := &http.Transport{
		Proxy:               nil,
		ForceAttemptHTTP2:   true,
		MaxIdleConns:        64,
		MaxIdleConnsPerHost: 16,
		IdleConnTimeout:     90 * time.Second,
		TLSClientConfig:     &tls.Config{InsecureSkipVerify: true},
	}
	s.applyReplayProxy(tr, proxyMode)
	if proxyMode == "debug" && s.proxySrv != nil {
		if certMgr := s.proxySrv.CertManager(); certMgr != nil {
			pool, _ := x509.SystemCertPool()
			if pool == nil {
				pool = x509.NewCertPool()
			}
			pool.AppendCertsFromPEM(certMgr.CACertPEM())
			tr.TLSClientConfig = &tls.Config{
				RootCAs:            pool,
				InsecureSkipVerify: true,
			}
		}
	}
	return tr
}

func localProxyURL(addr string) *url.URL {
	host, port, err := net.SplitHostPort(strings.TrimSpace(addr))
	if err != nil {
		u, _ := url.Parse("http://" + strings.TrimSpace(addr))
		return u
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	u, _ := url.Parse("http://" + net.JoinHostPort(host, port))
	return u
}
