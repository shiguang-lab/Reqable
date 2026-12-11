package capture

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/askable/askable/engine/filter"
	"github.com/askable/askable/engine/model"
)

// Manager stores captured traffic records, manages recording state, and computes Workbench aggregations.
type Manager struct {
	mu          sync.RWMutex
	records     []*model.TrafficRecord
	byID        map[string]*model.TrafficRecord
	seq         atomic.Int64
	recording   atomic.Bool
	maxCapacity int
	onChange    func()
}

// NewManager creates a CaptureManager with a bounded ring capacity (default 50,000 records).
func NewManager(maxCapacity int) *Manager {
	if maxCapacity <= 0 {
		maxCapacity = 50000
	}
	m := &Manager{
		byID:        make(map[string]*model.TrafficRecord),
		maxCapacity: maxCapacity,
	}
	m.recording.Store(true)
	return m
}

// SetOnChange registers a callback invoked whenever records are added, updated, or cleared.
func (m *Manager) SetOnChange(fn func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.onChange = fn
}

// IsRecording reports whether traffic capture is currently recording.
func (m *Manager) IsRecording() bool {
	return m.recording.Load()
}

// SetRecording toggles recording state.
func (m *Manager) SetRecording(enabled bool) {
	m.recording.Store(enabled)
}

// NextID allocates a sequential traffic ID and sequence number.
func (m *Manager) NextID() (string, int64) {
	seq := m.seq.Add(1)
	return fmt.Sprintf("%d", seq), seq
}

// Upsert inserts or updates a captured TrafficRecord if recording is active (or already exists).
func (m *Manager) Upsert(rec *model.TrafficRecord) {
	if rec == nil {
		return
	}
	m.mu.Lock()
	_, exists := m.byID[rec.ID]
	if !exists && !m.recording.Load() {
		m.mu.Unlock()
		return
	}
	if !exists {
		if len(m.records) >= m.maxCapacity {
			evicted := m.records[0]
			m.records = m.records[1:]
			delete(m.byID, evicted.ID)
		}
		m.records = append(m.records, rec)
	}
	m.byID[rec.ID] = rec
	cb := m.onChange
	m.mu.Unlock()

	if cb != nil {
		cb()
	}
}

// LoadRecords restores persisted records into memory without firing onChange notifications,
// advancing sequence numbers past the highest restored sequence/ID.
func (m *Manager) LoadRecords(records []*model.TrafficRecord) {
	if len(records) == 0 {
		return
	}
	if len(records) > m.maxCapacity {
		records = records[len(records)-m.maxCapacity:]
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	var maxSeq int64
	m.records = make([]*model.TrafficRecord, 0, len(records))
	m.byID = make(map[string]*model.TrafficRecord, len(records))
	for _, rec := range records {
		if rec == nil || rec.ID == "" {
			continue
		}
		if _, dup := m.byID[rec.ID]; dup {
			continue
		}
		m.records = append(m.records, rec)
		m.byID[rec.ID] = rec
		if rec.Sequence > maxSeq {
			maxSeq = rec.Sequence
		}
		if n, err := strconv.ParseInt(rec.ID, 10, 64); err == nil && n > maxSeq {
			maxSeq = n
		}
	}
	if cur := m.seq.Load(); maxSeq > cur {
		m.seq.Store(maxSeq)
	}
}

// ExportSnapshot returns a race-free shallow clone slice of all captured records.
func (m *Manager) ExportSnapshot() []*model.TrafficRecord {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]*model.TrafficRecord, 0, len(m.records))
	for _, rec := range m.records {
		if rec == nil {
			continue
		}
		cp := *rec
		cp.ReqHeaders = append([]model.HeaderEntry(nil), rec.ReqHeaders...)
		cp.RespHeaders = append([]model.HeaderEntry(nil), rec.RespHeaders...)
		cp.MatchedRules = append([]model.MatchedRuleRef(nil), rec.MatchedRules...)
		cp.WSFrames = append([]model.WSFrame(nil), rec.WSFrames...)
		out = append(out, &cp)
	}
	return out
}

// GetByID returns a copy-safe pointer to a full TrafficRecord by ID.
func (m *Manager) GetByID(id string) (*model.TrafficRecord, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	rec, ok := m.byID[id]
	return rec, ok
}

// Clear removes all captured traffic records.
func (m *Manager) Clear() {
	m.mu.Lock()
	m.records = nil
	m.byID = make(map[string]*model.TrafficRecord)
	m.seq.Store(0)
	cb := m.onChange
	m.mu.Unlock()

	if cb != nil {
		cb()
	}
}

// removeMatching removes records for which shouldRemove returns true, under a single lock.
func (m *Manager) removeMatching(shouldRemove func(*model.TrafficRecord) bool) {
	m.mu.Lock()
	kept := make([]*model.TrafficRecord, 0, len(m.records))
	newMap := make(map[string]*model.TrafficRecord, len(m.records))
	for _, rec := range m.records {
		if shouldRemove(rec) {
			continue
		}
		kept = append(kept, rec)
		newMap[rec.ID] = rec
	}
	m.records = kept
	m.byID = newMap
	cb := m.onChange
	m.mu.Unlock()

	if cb != nil {
		cb()
	}
}

// ClearByDomain removes captured traffic records matching host (and optional path prefix).
func (m *Manager) ClearByDomain(hostOrPath string) {
	m.removeMatching(func(rec *model.TrafficRecord) bool {
		return strings.EqualFold(rec.Host, hostOrPath) || strings.HasPrefix(rec.Host+rec.Path, hostOrPath)
	})
}

// ClearOthersByDomain removes all records NOT belonging to the specified host or host/path.
func (m *Manager) ClearOthersByDomain(hostOrPath string) {
	m.removeMatching(func(rec *model.TrafficRecord) bool {
		return !(strings.EqualFold(rec.Host, hostOrPath) || strings.HasPrefix(rec.Host+rec.Path, hostOrPath))
	})
}

// ClearByApp removes all records belonging to the specified AppID or AppName.
func (m *Manager) ClearByApp(appKey string) {
	m.removeMatching(func(rec *model.TrafficRecord) bool {
		return strings.EqualFold(rec.AppID, appKey) || strings.EqualFold(rec.AppName, appKey)
	})
}

// ClearOthersByApp removes all records NOT belonging to the specified AppID or AppName.
func (m *Manager) ClearOthersByApp(appKey string) {
	m.removeMatching(func(rec *model.TrafficRecord) bool {
		return !(strings.EqualFold(rec.AppID, appKey) || strings.EqualFold(rec.AppName, appKey))
	})
}

// DeleteByIDs deletes all captured records whose ID is in ids.
func (m *Manager) DeleteByIDs(ids []string) {
	if len(ids) == 0 {
		return
	}
	set := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		set[id] = struct{}{}
	}
	m.removeMatching(func(rec *model.TrafficRecord) bool {
		_, ok := set[rec.ID]
		return ok
	})
}

func (m *Manager) mutateRecord(id string, fn func(*model.TrafficRecord)) (*model.TrafficRecord, bool) {
	m.mu.Lock()
	rec, ok := m.byID[id]
	if ok {
		fn(rec)
	}
	cb := m.onChange
	m.mu.Unlock()
	if ok && cb != nil {
		cb()
	}
	return rec, ok
}

// SetBookmark toggles bookmark status and optional highlight color for a record.
func (m *Manager) SetBookmark(id string, bookmarked bool, color string) (*model.TrafficRecord, bool) {
	return m.mutateRecord(id, func(rec *model.TrafficRecord) {
		rec.Bookmarked = bookmarked
		rec.BookmarkColor = color
	})
}

// SetFavorite toggles whether a record is starred under 收藏 -> 我的收藏.
func (m *Manager) SetFavorite(id string, favorited bool) (*model.TrafficRecord, bool) {
	return m.mutateRecord(id, func(rec *model.TrafficRecord) {
		rec.Favorited = favorited
	})
}

// SetNote updates the user annotation/remark on a traffic record.
func (m *Manager) SetNote(id, note string) (*model.TrafficRecord, bool) {
	return m.mutateRecord(id, func(rec *model.TrafficRecord) {
		rec.Note = note
	})
}

// SetHighlights sets or clears highlight color across one or more record IDs.
func (m *Manager) SetHighlights(ids []string, color string) int {
	if len(ids) == 0 {
		return 0
	}
	m.mu.Lock()
	updated := 0
	for _, id := range ids {
		if rec, ok := m.byID[id]; ok {
			rec.Highlight = color
			updated++
		}
	}
	cb := m.onChange
	m.mu.Unlock()
	if updated > 0 && cb != nil {
		cb()
	}
	return updated
}

// ClearBookmarks clears bookmark flags across all records.
func (m *Manager) ClearBookmarks() {
	m.mu.Lock()
	changed := false
	for _, rec := range m.records {
		if rec.Bookmarked {
			rec.Bookmarked = false
			rec.BookmarkColor = ""
			changed = true
		}
	}
	cb := m.onChange
	m.mu.Unlock()
	if changed && cb != nil {
		cb()
	}
}

// ClearFavorites clears favorite flags across all records.
func (m *Manager) ClearFavorites() {
	m.mu.Lock()
	changed := false
	for _, rec := range m.records {
		if rec.Favorited {
			rec.Favorited = false
			changed = true
		}
	}
	cb := m.onChange
	m.mu.Unlock()
	if changed && cb != nil {
		cb()
	}
}

// FilterSummaries returns lightweight TrafficSummary items matching query, plus total count.
func (m *Manager) FilterSummaries(query model.FilterQuery) ([]model.TrafficSummary, int) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]model.TrafficSummary, 0, len(m.records))
	for _, rec := range m.records {
		if filter.MatchRecord(rec, query) {
			out = append(out, rec.ToSummary())
		}
	}
	return out, len(m.records)
}

// BuildWorkbench aggregates Bookmarks, Applications, and Domain path trees across all captured records.
func (m *Manager) BuildWorkbench(query model.FilterQuery) model.WorkbenchSnapshot {
	m.mu.RLock()
	defer m.mu.RUnlock()

	deviceCounts := make(map[string]*model.DeviceNode)
	appCounts := make(map[string]*model.AppNode)
	domainCounts := make(map[string]*model.DomainNode)
	domainTries := make(map[string]*pathTrieNode)
	deviceAppSet := make(map[string]map[string]struct{})
	appHostSet := make(map[string]map[string]struct{})

	bookmarkedCount := 0
	favoriteCount := 0
	filteredCount := 0

	for _, rec := range m.records {
		if filter.MatchRecord(rec, query) {
			filteredCount++
		}
		if rec.Bookmarked {
			bookmarkedCount++
		}
		if rec.Favorited {
			favoriteCount++
		}

		deviceKey := rec.DeviceLabel()
		if node, ok := deviceCounts[deviceKey]; ok {
			node.Count++
		} else {
			deviceCounts[deviceKey] = &model.DeviceNode{
				ID:    deviceKey,
				Name:  deviceKey,
				Count: 1,
			}
		}

		appKey := rec.AppID
		if appKey == "" {
			appKey = rec.AppName
		}
		if appKey == "" {
			appKey = "unknown"
		}
		appName := rec.AppName
		if appName == "" {
			appName = "Unknown"
		}
		if node, ok := appCounts[appKey]; ok {
			node.Count++
			if node.AppIcon == "" && rec.AppIcon != "" {
				node.AppIcon = rec.AppIcon
			}
		} else {
			appCounts[appKey] = &model.AppNode{
				AppID:   appKey,
				AppName: appName,
				AppIcon: rec.AppIcon,
				Count:   1,
			}
		}

		if _, ok := deviceAppSet[deviceKey]; !ok {
			deviceAppSet[deviceKey] = make(map[string]struct{})
		}
		deviceAppSet[deviceKey][appKey] = struct{}{}
		if appName != "" && appName != appKey {
			deviceAppSet[deviceKey][appName] = struct{}{}
		}

		host := rec.Host
		if host != "" {
			if dn, ok := domainCounts[host]; ok {
				dn.Count++
			} else {
				domainCounts[host] = &model.DomainNode{
					Host:   host,
					Scheme: rec.Scheme,
					Count:  1,
				}
				domainTries[host] = &pathTrieNode{
					children: make(map[string]*pathTrieNode),
				}
			}
			insertPathIntoTrie(domainTries[host], rec.Path, rec.MediaCategory)

			if _, ok := appHostSet[appKey]; !ok {
				appHostSet[appKey] = make(map[string]struct{})
			}
			appHostSet[appKey][host] = struct{}{}
			if appName != "" && appName != appKey {
				if _, ok := appHostSet[appName]; !ok {
					appHostSet[appName] = make(map[string]struct{})
				}
				appHostSet[appName][host] = struct{}{}
			}
		}
	}

	devices := make([]model.DeviceNode, 0, len(deviceCounts))
	for _, d := range deviceCounts {
		devices = append(devices, *d)
	}
	sort.Slice(devices, func(i, j int) bool {
		// 本机固定靠前，其余按名称
		if devices[i].ID == "本机" {
			return true
		}
		if devices[j].ID == "本机" {
			return false
		}
		return strings.ToLower(devices[i].Name) < strings.ToLower(devices[j].Name)
	})

	apps := make([]model.AppNode, 0, len(appCounts))
	for _, a := range appCounts {
		apps = append(apps, *a)
	}
	sort.Slice(apps, func(i, j int) bool {
		if apps[i].Count != apps[j].Count {
			return apps[i].Count > apps[j].Count
		}
		return strings.ToLower(apps[i].AppName) < strings.ToLower(apps[j].AppName)
	})

	domains := make([]model.DomainNode, 0, len(domainCounts))
	for host, dn := range domainCounts {
		if root := domainTries[host]; root != nil && len(root.children) > 0 {
			dn.Children = flattenPathTrie(host, root)
		}
		domains = append(domains, *dn)
	}
	sort.Slice(domains, func(i, j int) bool {
		return strings.ToLower(domains[i].Host) < strings.ToLower(domains[j].Host)
	})

	_ = bookmarkedCount // legacy record flag; workbench bookmarks come from BookmarkConfig

	deviceApps := make(map[string][]string, len(deviceAppSet))
	for device, set := range deviceAppSet {
		list := make([]string, 0, len(set))
		for app := range set {
			list = append(list, app)
		}
		sort.Strings(list)
		deviceApps[device] = list
	}
	appHosts := make(map[string][]string, len(appHostSet))
	for app, set := range appHostSet {
		list := make([]string, 0, len(set))
		for host := range set {
			list = append(list, host)
		}
		sort.Strings(list)
		appHosts[app] = list
	}

	return model.WorkbenchSnapshot{
		Bookmarks:     nil, // filled by CaptureService from persisted BookmarkConfig
		Devices:       devices,
		Applications:  apps,
		Domains:       domains,
		DeviceApps:    deviceApps,
		AppHosts:      appHosts,
		TotalCount:    len(m.records),
		FilteredCount: filteredCount,
		FavoriteCount: favoriteCount,
	}
}

// HostTrafficCounts returns how many captured records belong to each host.
func (m *Manager) HostTrafficCounts() map[string]int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make(map[string]int)
	for _, rec := range m.records {
		if rec.Host == "" {
			continue
		}
		out[rec.Host]++
	}
	return out
}

// CountBookmarkMatches returns how many records match a bookmark host/path pattern.
func (m *Manager) CountBookmarkMatches(host, path string) int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	item := model.BookmarkItem{Host: host, Path: path}
	n := 0
	for _, rec := range m.records {
		if item.Matches(rec.Host, rec.Path) {
			n++
		}
	}
	return n
}

type pathTrieNode struct {
	segment       string
	pathPrefix    string
	count         int
	isLeaf        bool
	mediaCategory model.MediaCategory
	children      map[string]*pathTrieNode
}

func insertPathIntoTrie(root *pathTrieNode, rawPath string, media model.MediaCategory) {
	trimmed := strings.Trim(rawPath, "/")
	if trimmed == "" {
		return
	}
	parts := strings.Split(trimmed, "/")
	cur := root
	prefix := ""
	const maxTreeDepth = 10
	for i, part := range parts {
		if part == "" {
			continue
		}
		if i >= maxTreeDepth-1 && i < len(parts)-1 {
			part = strings.Join(parts[i:], "/")
		}
		prefix += "/" + part
		child, ok := cur.children[part]
		if !ok {
			child = &pathTrieNode{
				segment:    part,
				pathPrefix: prefix,
				children:   make(map[string]*pathTrieNode),
			}
			cur.children[part] = child
		}
		child.count++
		cur = child
		if i >= maxTreeDepth-1 {
			break
		}
	}
	if cur != root {
		cur.isLeaf = true
		if media != "" {
			cur.mediaCategory = media
		}
	}
}

func flattenPathTrie(host string, node *pathTrieNode) []model.DomainPathNode {
	if node == nil || len(node.children) == 0 {
		return nil
	}
	out := make([]model.DomainPathNode, 0, len(node.children))
	for _, child := range node.children {
		children := flattenPathTrie(host, child)
		out = append(out, model.DomainPathNode{
			Key:           host + child.pathPrefix,
			Segment:       child.segment,
			PathPrefix:    child.pathPrefix,
			Count:         child.count,
			IsLeaf:        child.isLeaf && len(children) == 0,
			MediaCategory: child.mediaCategory,
			Children:      children,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		iDir := len(out[i].Children) > 0
		jDir := len(out[j].Children) > 0
		if iDir != jDir {
			return iDir
		}
		return strings.ToLower(out[i].Segment) < strings.ToLower(out[j].Segment)
	})
	return out
}
