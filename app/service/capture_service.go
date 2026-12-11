package service

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
)

// TrafficQueryResult combines filtered summaries, total count, and updated Workbench snapshot.
type TrafficQueryResult struct {
	Items         []model.TrafficSummary  `json:"items"`
	TotalCount    int                     `json:"totalCount"`
	FilteredCount int                     `json:"filteredCount"`
	Workbench     model.WorkbenchSnapshot `json:"workbench"`
}

// CaptureService exposes traffic capture querying, Workbench aggregation, and record actions.
type CaptureService struct {
	captureMgr *capture.Manager
	proxySrv   *proxy.Server
	store      *storage.Store
	bus        *eventbus.Bus
	prefs      *model.AppPrefs

	bmMu  sync.RWMutex
	bmCfg model.BookmarkConfig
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

// QueryTraffic returns filtered TrafficSummary rows alongside real-time Workbench aggregations.
func (s *CaptureService) QueryTraffic(query model.FilterQuery) TrafficQueryResult {
	patterns := s.bookmarkPatternKeys()
	// onlyBookmarked: filter by all bookmark patterns in config
	if query.OnlyBookmarked && len(query.SelectedBookmarks) == 0 {
		query.OnlyBookmarked = false
		if len(patterns) == 0 {
			wb := s.captureMgr.BuildWorkbench(query)
			wb.Bookmarks = s.buildBookmarkNodes()
			return TrafficQueryResult{
				Items:         []model.TrafficSummary{},
				TotalCount:    wb.TotalCount,
				FilteredCount: 0,
				Workbench:     wb,
			}
		}
		query.SelectedBookmarks = patterns
	}
	items, total := s.captureMgr.FilterSummaries(query)
	s.bmMu.RLock()
	cfg := cloneBookmarkConfig(s.bmCfg)
	s.bmMu.RUnlock()
	for i := range items {
		if cfg.MatchesRecord(items[i].Host, items[i].Path) {
			items[i].Bookmarked = true
		}
	}
	wb := s.captureMgr.BuildWorkbench(query)
	wb.Bookmarks = s.buildBookmarkNodes()
	return TrafficQueryResult{
		Items:         items,
		TotalCount:    total,
		FilteredCount: len(items),
		Workbench:     wb,
	}
}

// GetRecordDetail fetches a full TrafficRecord including headers, decoded body, raw HTTP, and timing.
func (s *CaptureService) GetRecordDetail(id string) (*model.TrafficRecord, error) {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return nil, fmt.Errorf("traffic record %s not found", id)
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
			s.bus.NotifyTrafficChanged()
			return cloneBookmarkConfig(s.bmCfg), nil
		}
	}
	return cloneBookmarkConfig(s.bmCfg), fmt.Errorf("书签分组不存在")
}

// ToggleBookmark adds/removes the record's domain under the default bookmark folder.
func (s *CaptureService) ToggleBookmark(id string, bookmarked bool, _ string) error {
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return fmt.Errorf("record %s not found", id)
	}
	host := strings.TrimSpace(rec.Host)
	if host == "" {
		return fmt.Errorf("记录没有可书签的主机")
	}
	if bookmarked {
		_, err := s.AddBookmark(model.DefaultBookmarkFolderID, host, "")
		return err
	}
	_, err := s.RemoveBookmark(model.DefaultBookmarkFolderID, host, "")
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
	s.bmMu.RLock()
	cfg := cloneBookmarkConfig(s.bmCfg)
	s.bmMu.RUnlock()

	nodes := make([]model.BookmarkNode, 0, len(cfg.Folders))
	for _, f := range cfg.Folders {
		items := make([]model.BookmarkItemNode, 0, len(f.Items))
		for _, it := range f.Items {
			items = append(items, model.BookmarkItemNode{
				ID:    it.ID,
				Name:  it.DisplayName(),
				Host:  it.Host,
				Path:  it.Path,
				Count: s.captureMgr.CountBookmarkMatches(it.Host, it.Path),
			})
		}
		nodes = append(nodes, model.BookmarkNode{
			ID:        f.ID,
			Name:      f.Name,
			IsDefault: f.IsDefault || f.ID == model.DefaultBookmarkFolderID,
			Count:     len(items),
			Items:     items,
		})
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
	rec, ok := s.captureMgr.GetByID(id)
	if !ok {
		return fmt.Errorf("record %s not found", id)
	}
	return s.dispatchHTTPRequest(rec.Method, rec.URL, rec.ReqHeaders, rec.ReqBody)
}

// ReplayEdited sends a modified/composed HTTP request through the active local proxy.
func (s *CaptureService) ReplayEdited(method, rawURL string, headers []model.HeaderEntry, body string) error {
	return s.dispatchHTTPRequest(method, rawURL, headers, []byte(body))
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
	entries := make([]harEntry, 0, len(records))
	for _, rec := range records {
		if rec == nil {
			continue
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

func (s *CaptureService) dispatchHTTPRequest(method, rawURL string, headers []model.HeaderEntry, body []byte) error {
	if method == "" {
		method = http.MethodGet
	}
	req, err := http.NewRequest(strings.ToUpper(method), rawURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	for _, h := range headers {
		if h.Disabled || strings.TrimSpace(h.Key) == "" || strings.EqualFold(h.Key, "Content-Length") {
			continue
		}
		req.Header.Add(h.Key, h.Value)
	}

	client := &http.Client{Timeout: 30 * time.Second}
	if s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
		if proxyURL, pErr := url.Parse("http://" + s.proxySrv.Addr()); pErr == nil {
			client.Transport = &http.Transport{
				Proxy: http.ProxyURL(proxyURL),
			}
		}
	}

	go func() {
		resp, rErr := client.Do(req)
		if rErr == nil && resp != nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
		}
	}()
	return nil
}
