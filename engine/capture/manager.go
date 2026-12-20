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

const (
	defaultMaxMemoryBytes int64 = 128 * 1024 * 1024 // 128 MB hot-index cap in RAM
	coldOffloadThreshold  int   = 4 * 1024          // offload cold payloads > 4 KB to BlobStore
)

// PayloadStore persists cold TrafficRecord payloads out of Go heap and serves them via LRU + ReadAt.
type PayloadStore interface {
	Put(p model.ColdPayload) (offset int64, length int64, err error)
	Get(offset, length int64) (model.ColdPayload, bool)
	Reset() error
}

type deleteEvent struct {
	ver int64
	id  string
}

// DirtyExport represents incremental record/delete changes since a prior version.
type DirtyExport struct {
	FullReset  bool
	Upserts    []*model.TrafficRecord
	DeletedIDs []string
	AppIcons   map[string]string
	TotalCount int
	Version    int64
}

// Manager stores captured traffic hot metadata, manages recording state, and computes Workbench aggregations.
type Manager struct {
	mu              sync.RWMutex
	records         []*model.TrafficRecord
	byID            map[string]*model.TrafficRecord
	idxByID         map[string]int
	appIcons        map[string]string
	seq             atomic.Int64
	clearGen        atomic.Int64
	recording       atomic.Bool
	maxCapacity     int
	maxMemoryBytes  int64
	totalBytes      int64
	version         int64
	structVersion   int64
	resetVersion    int64
	clearVersion    int64
	minDeleteLogVer int64
	deletedLog      []deleteEvent
	payloadStore    PayloadStore
	wb              wbState
	wbCacheVer      int64
	wbFlatVer       int64
	wbCacheSnap     model.WorkbenchSnapshot
	onChange        func()
}

// NewManager creates a CaptureManager with a bounded ring capacity (default 50,000 records) and memory budget.
func NewManager(maxCapacity int) *Manager {
	if maxCapacity <= 0 {
		maxCapacity = 50000
	}
	m := &Manager{
		byID:           make(map[string]*model.TrafficRecord),
		idxByID:        make(map[string]int),
		appIcons:       make(map[string]string),
		maxCapacity:    maxCapacity,
		maxMemoryBytes: defaultMaxMemoryBytes,
	}
	m.recording.Store(true)
	m.clearGen.Store(1)
	return m
}

func estimateRecordBytes(rec *model.TrafficRecord) int64 {
	if rec == nil {
		return 0
	}
	n := int64(512 +
		len(rec.URL) +
		len(rec.ReqBody) + len(rec.RespBody) +
		len(rec.ReqBodyText) + len(rec.RespBodyText) +
		len(rec.ReqBodyHex) + len(rec.RespBodyHex) +
		len(rec.ReqRaw) + len(rec.RespRaw))
	for _, h := range rec.ReqHeaders {
		n += int64(len(h.Key) + len(h.Value) + 16)
	}
	for _, h := range rec.RespHeaders {
		n += int64(len(h.Key) + len(h.Value) + 16)
	}
	for _, f := range rec.WSFrames {
		n += int64(len(f.PayloadText) + len(f.PayloadHex) + 64)
	}
	return n
}

func (m *Manager) internAppIconLocked(rec *model.TrafficRecord) {
	if rec == nil || rec.AppIcon == "" {
		return
	}
	key := rec.AppID
	if key == "" {
		key = rec.AppName
	}
	if key == "" {
		return
	}
	if existing, ok := m.appIcons[key]; ok {
		rec.AppIcon = existing
		return
	}
	m.appIcons[key] = rec.AppIcon
}

// SetOnChange registers a callback invoked whenever records are added, updated, or cleared.
func (m *Manager) SetOnChange(fn func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.onChange = fn
}

// SetPayloadStore attaches a disk-backed cold payload store for large request/response bodies.
func (m *Manager) SetPayloadStore(ps PayloadStore) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.payloadStore = ps
}

// Version returns the monotonic mutation version of captured records.
func (m *Manager) Version() int64 {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.version
}

// StructVersion returns a monotonic version that bumps only when records are added/removed/cleared
// or when a record's Host/Path changes (allowing bookmark match caches to skip unchanged metadata updates).
func (m *Manager) StructVersion() int64 {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.structVersion
}

func (m *Manager) appendDeleteLogLocked(ver int64, id string) {
	if id == "" {
		return
	}
	m.deletedLog = append(m.deletedLog, deleteEvent{ver: ver, id: id})
	limit := m.maxCapacity
	if limit < 1000 {
		limit = 1000
	}
	if len(m.deletedLog) > limit*2 {
		drop := len(m.deletedLog) - limit
		m.minDeleteLogVer = m.deletedLog[drop-1].ver
		copy(m.deletedLog, m.deletedLog[drop:])
		m.deletedLog = m.deletedLog[:limit]
	}
}

// AckPersistedVersion prunes delete log entries at or below ver once persisted to WAL.
func (m *Manager) AckPersistedVersion(ver int64) {
	if ver <= 0 {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	keep := 0
	for keep < len(m.deletedLog) && m.deletedLog[keep].ver <= ver {
		keep++
	}
	if keep > 0 {
		copy(m.deletedLog, m.deletedLog[keep:])
		m.deletedLog = m.deletedLog[:len(m.deletedLog)-keep]
		if ver > m.minDeleteLogVer {
			m.minDeleteLogVer = ver
		}
	}
}

// Count returns the current number of captured records in memory.
func (m *Manager) Count() int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return len(m.records)
}

// BumpVersion advances version and resetVersion (e.g. when external bookmark config changes).
func (m *Manager) BumpVersion() {
	m.mu.Lock()
	m.version++
	m.resetVersion = m.version
	m.mu.Unlock()
}

func (m *Manager) getPayloadStore() PayloadStore {
	m.mu.RLock()
	ps := m.payloadStore
	m.mu.RUnlock()
	return ps
}

func coldPayloadSize(rec *model.TrafficRecord) int {
	if rec == nil {
		return 0
	}
	n := len(rec.ReqBody) + len(rec.ReqBodyText) + len(rec.ReqBodyHex) +
		len(rec.RespBodyText) + len(rec.RespBodyHex)
	if rec.TLS != nil && rec.TLS.Certificate != nil {
		n += len(rec.TLS.Certificate.PEM)
	}
	for _, f := range rec.WSFrames {
		n += len(f.PayloadText) + len(f.PayloadHex) + 32
	}
	return n
}

func offloadColdPayload(ps PayloadStore, rec *model.TrafficRecord) {
	if ps == nil || rec == nil || rec.BlobLength > 0 || coldPayloadSize(rec) <= coldOffloadThreshold {
		return
	}
	payload := model.ColdPayload{
		ReqBody:      append([]byte(nil), rec.ReqBody...),
		ReqBodyText:  rec.ReqBodyText,
		ReqBodyHex:   rec.ReqBodyHex,
		RespBodyText: rec.RespBodyText,
		RespBodyHex:  rec.RespBodyHex,
		WSFrames:     append([]model.WSFrame(nil), rec.WSFrames...),
	}
	if rec.TLS != nil && rec.TLS.Certificate != nil {
		payload.CertPEM = rec.TLS.Certificate.PEM
	}
	off, length, err := ps.Put(payload)
	if err != nil {
		return
	}
	rec.BlobOffset = off
	rec.BlobLength = length
	rec.ReqBody = nil
	rec.ReqBodyText = ""
	rec.ReqBodyHex = ""
	rec.RespBody = nil
	rec.RespBodyText = ""
	rec.RespBodyHex = ""
	rec.ReqRaw = ""
	rec.RespRaw = ""
	rec.WSFrames = nil
	if rec.TLS != nil && rec.TLS.Certificate != nil {
		rec.TLS.Certificate.PEM = ""
	}
}

func hydrateFromStore(ps PayloadStore, rec *model.TrafficRecord) {
	if ps == nil || rec == nil || rec.BlobLength <= 0 {
		return
	}
	p, ok := ps.Get(rec.BlobOffset, rec.BlobLength)
	if !ok {
		return
	}
	if len(p.ReqBody) > 0 {
		rec.ReqBody = p.ReqBody
	}
	if p.ReqBodyText != "" {
		rec.ReqBodyText = p.ReqBodyText
	}
	if p.ReqBodyHex != "" {
		rec.ReqBodyHex = p.ReqBodyHex
	}
	if p.RespBodyText != "" {
		rec.RespBodyText = p.RespBodyText
	}
	if p.RespBodyHex != "" {
		rec.RespBodyHex = p.RespBodyHex
	}
	if len(p.WSFrames) > 0 {
		rec.WSFrames = p.WSFrames
	}
	if p.CertPEM != "" && rec.TLS != nil && rec.TLS.Certificate != nil {
		rec.TLS.Certificate.PEM = p.CertPEM
	}
}

func makeBodyLoader(ps PayloadStore) filter.BodyLoader {
	if ps == nil {
		return nil
	}
	return func(rec *model.TrafficRecord) (string, string) {
		if rec == nil || rec.BlobLength <= 0 {
			return rec.ReqBodyText, rec.RespBodyText
		}
		p, ok := ps.Get(rec.BlobOffset, rec.BlobLength)
		if !ok {
			return rec.ReqBodyText, rec.RespBodyText
		}
		return p.ReqBodyText, p.RespBodyText
	}
}

// HydrateRecord returns a copy of rec with any offloaded cold payload restored from BlobStore.
func (m *Manager) HydrateRecord(rec *model.TrafficRecord) *model.TrafficRecord {
	if rec == nil {
		return nil
	}
	cp := cloneRecord(rec)
	if cp.BlobLength > 0 {
		hydrateFromStore(m.getPayloadStore(), cp)
	}
	return cp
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
	id, seq, _ := m.NextIDWithGen()
	return id, seq
}

// NextIDWithGen allocates a sequential traffic ID, sequence number, and the active Clear generation.
// Callers attach ClearGen onto the created TrafficRecord so in-flight requests started before Clear()
// cannot re-insert stale rows after the capture list is cleared.
func (m *Manager) NextIDWithGen() (string, int64, int64) {
	m.mu.RLock()
	gen := m.clearGen.Load()
	seq := m.seq.Add(1)
	m.mu.RUnlock()
	return fmt.Sprintf("%d", seq), seq, gen
}

func cloneRecord(rec *model.TrafficRecord) *model.TrafficRecord {
	if rec == nil {
		return nil
	}
	cp := *rec
	cp.ReqHeaders = append([]model.HeaderEntry(nil), rec.ReqHeaders...)
	cp.RespHeaders = append([]model.HeaderEntry(nil), rec.RespHeaders...)
	cp.MatchedRules = append([]model.MatchedRuleRef(nil), rec.MatchedRules...)
	cp.ReqDecoded = cloneDecodedPayload(rec.ReqDecoded)
	cp.RespDecoded = cloneDecodedPayload(rec.RespDecoded)
	cp.ScriptLogs = append([]model.ScriptLogEntry(nil), rec.ScriptLogs...)
	cp.WSFrames = append([]model.WSFrame(nil), rec.WSFrames...)
	if rec.Connection != nil {
		connCp := *rec.Connection
		cp.Connection = &connCp
	}
	if rec.TLS != nil {
		tlsCp := *rec.TLS
		tlsCp.ClientALPN = append([]string(nil), rec.TLS.ClientALPN...)
		tlsCp.ClientCipherSuites = append([]string(nil), rec.TLS.ClientCipherSuites...)
		if rec.TLS.Certificate != nil {
			certCp := *rec.TLS.Certificate
			certCp.DNSNames = append([]string(nil), rec.TLS.Certificate.DNSNames...)
			tlsCp.Certificate = &certCp
		}
		cp.TLS = &tlsCp
	}
	return &cp
}

func cloneDecodedPayload(in *model.DecodedPayload) *model.DecodedPayload {
	if in == nil {
		return nil
	}
	out := *in
	out.Queries = append([]model.QueryEntry(nil), in.Queries...)
	out.Headers = append([]model.HeaderEntry(nil), in.Headers...)
	if in.Metadata != nil {
		out.Metadata = make(map[string]string, len(in.Metadata))
		for k, v := range in.Metadata {
			out.Metadata[k] = v
		}
	}
	return &out
}

// Upsert inserts or updates a captured TrafficRecord if recording is active (or already exists).
func (m *Manager) Upsert(rec *model.TrafficRecord) {
	m.upsert(rec, false)
}

// ForceUpsert inserts or updates a record even when recording is paused.
// Used for synthetic rows such as Askable-originated replays that must always appear.
func (m *Manager) ForceUpsert(rec *model.TrafficRecord) {
	m.upsert(rec, true)
}

func (m *Manager) upsert(rec *model.TrafficRecord, force bool) {
	if rec == nil {
		return
	}
	if rec.ClearGen > 0 && rec.ClearGen != m.clearGen.Load() {
		return
	}
	if !force && !m.recording.Load() {
		m.mu.RLock()
		_, exists := m.idxByID[rec.ID]
		m.mu.RUnlock()
		if !exists {
			return
		}
	}
	snap := cloneRecord(rec)
	ps := m.getPayloadStore()
	offloadColdPayload(ps, snap)

	m.mu.Lock()
	if snap.ClearGen > 0 && snap.ClearGen != m.clearGen.Load() {
		m.mu.Unlock()
		return
	}
	idx, exists := m.idxByID[snap.ID]
	if !exists && !force && !m.recording.Load() {
		m.mu.Unlock()
		return
	}
	m.version++
	snap.SyncVersion = m.version
	m.internAppIconLocked(snap)
	newBytes := estimateRecordBytes(snap)
	if !exists {
		m.structVersion++
		m.idxByID[snap.ID] = len(m.records)
		m.records = append(m.records, snap)
		m.totalBytes += newBytes
		m.wb.addRecord(snap)
	} else {
		oldRec := m.records[idx]
		oldBytes := estimateRecordBytes(oldRec)
		if oldRec == nil || oldRec.Host != snap.Host || oldRec.Path != snap.Path {
			m.structVersion++
		}
		if oldRec != nil && !workbenchRelevantEqual(oldRec, snap) {
			m.wb.removeRecord(oldRec)
			m.wb.addRecord(snap)
		}
		m.records[idx] = snap
		m.totalBytes += newBytes - oldBytes
	}
	m.byID[snap.ID] = snap

	// Evict oldest records when exceeding record capacity or memory budget.
	evict := 0
	for len(m.records)-evict > m.maxCapacity || (len(m.records)-evict > 1 && m.totalBytes > m.maxMemoryBytes) {
		evicted := m.records[evict]
		delete(m.byID, evicted.ID)
		delete(m.idxByID, evicted.ID)
		m.totalBytes -= estimateRecordBytes(evicted)
		m.structVersion++
		m.appendDeleteLogLocked(m.version, evicted.ID)
		m.wb.removeRecord(evicted)
		evict++
	}
	if evict > 0 {
		m.resetVersion = m.version
		if m.totalBytes < 0 {
			m.totalBytes = 0
		}
		remain := len(m.records) - evict
		copy(m.records, m.records[evict:])
		for i := remain; i < len(m.records); i++ {
			m.records[i] = nil
		}
		m.records = m.records[:remain]
		for i, r := range m.records {
			m.idxByID[r.ID] = i
		}
	}
	cb := m.onChange
	m.mu.Unlock()

	if cb != nil {
		cb()
	}
}

// LoadRecords restores persisted records into memory without firing onChange notifications,
// advancing sequence numbers past the highest restored sequence/ID.
func (m *Manager) LoadRecords(records []*model.TrafficRecord) {
	m.LoadRecordsWithBlobs(records, false)
}

// LoadRecordsWithBlobs restores persisted records into memory. When preserveExistingBlobs is true,
// the attached PayloadStore is kept intact so pre-existing WAL (BlobOffset, BlobLength) pairs stay valid.
func (m *Manager) LoadRecordsWithBlobs(records []*model.TrafficRecord, preserveExistingBlobs bool) {
	if len(records) == 0 {
		return
	}
	if len(records) > m.maxCapacity {
		records = records[len(records)-m.maxCapacity:]
	}
	ps := m.getPayloadStore()
	if ps != nil && !preserveExistingBlobs {
		_ = ps.Reset()
	}

	prepared := make([]*model.TrafficRecord, 0, len(records))
	seen := make(map[string]struct{}, len(records))
	var maxSeq int64
	for _, rec := range records {
		if rec == nil || rec.ID == "" {
			continue
		}
		if _, dup := seen[rec.ID]; dup {
			continue
		}
		seen[rec.ID] = struct{}{}
		snap := cloneRecord(rec)
		if !preserveExistingBlobs {
			snap.BlobOffset = 0
			snap.BlobLength = 0
		}
		offloadColdPayload(ps, snap)
		prepared = append(prepared, snap)
		if rec.Sequence > maxSeq {
			maxSeq = rec.Sequence
		}
		if n, err := strconv.ParseInt(rec.ID, 10, 64); err == nil && n > maxSeq {
			maxSeq = n
		}
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	m.version++
	m.structVersion++
	m.resetVersion = m.version
	m.clearVersion = m.version
	m.deletedLog = nil
	m.minDeleteLogVer = 0
	m.wb.reset()
	m.wbCacheVer = 0
	m.wbFlatVer = 0
	var totalBytes int64
	m.records = make([]*model.TrafficRecord, 0, len(prepared))
	m.byID = make(map[string]*model.TrafficRecord, len(prepared))
	m.idxByID = make(map[string]int, len(prepared))
	for _, snap := range prepared {
		m.internAppIconLocked(snap)
		snap.SyncVersion = m.version
		totalBytes += estimateRecordBytes(snap)
		m.idxByID[snap.ID] = len(m.records)
		m.records = append(m.records, snap)
		m.byID[snap.ID] = snap
	}
	m.totalBytes = totalBytes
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

// GetByID returns a copy-safe pointer to a full TrafficRecord by ID, hydrating offloaded cold fields.
func (m *Manager) GetByID(id string) (*model.TrafficRecord, bool) {
	m.mu.RLock()
	rec, ok := m.byID[id]
	var cp *model.TrafficRecord
	if ok {
		cp = cloneRecord(rec)
	}
	ps := m.payloadStore
	m.mu.RUnlock()
	if !ok {
		return nil, false
	}
	hydrateFromStore(ps, cp)
	return cp, true
}

// ExportDirtySince returns records updated or deleted since sinceVer for incremental WAL persistence.
func (m *Manager) ExportDirtySince(sinceVer int64) DirtyExport {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.version == sinceVer && sinceVer > 0 {
		return DirtyExport{TotalCount: len(m.records), Version: m.version}
	}

	copyIcons := func(recs []*model.TrafficRecord) map[string]string {
		icons := make(map[string]string)
		for _, rec := range recs {
			if rec == nil {
				continue
			}
			key := rec.AppID
			if key == "" {
				key = rec.AppName
			}
			if key == "" {
				continue
			}
			if rec.AppIcon != "" {
				icons[key] = rec.AppIcon
			} else if icon, ok := m.appIcons[key]; ok {
				icons[key] = icon
			}
		}
		return icons
	}

	fullSnapshot := func() DirtyExport {
		out := make([]*model.TrafficRecord, 0, len(m.records))
		for _, rec := range m.records {
			if rec != nil {
				out = append(out, cloneRecord(rec))
			}
		}
		return DirtyExport{
			FullReset:  true,
			Upserts:    out,
			AppIcons:   copyIcons(out),
			TotalCount: len(m.records),
			Version:    m.version,
		}
	}

	if sinceVer <= 0 || sinceVer < m.clearVersion || sinceVer < m.minDeleteLogVer {
		return fullSnapshot()
	}

	upserts := make([]*model.TrafficRecord, 0)
	upsertedSet := make(map[string]struct{})
	for _, rec := range m.records {
		if rec != nil && rec.SyncVersion > sinceVer {
			upserts = append(upserts, cloneRecord(rec))
			upsertedSet[rec.ID] = struct{}{}
		}
	}
	var deletedIDs []string
	for _, ev := range m.deletedLog {
		if ev.ver > sinceVer {
			if _, ok := upsertedSet[ev.id]; !ok {
				deletedIDs = append(deletedIDs, ev.id)
			}
		}
	}
	return DirtyExport{
		FullReset:  false,
		Upserts:    upserts,
		DeletedIDs: deletedIDs,
		AppIcons:   copyIcons(upserts),
		TotalCount: len(m.records),
		Version:    m.version,
	}
}

// Clear removes all captured traffic records.
func (m *Manager) Clear() {
	m.mu.Lock()
	m.records = nil
	m.byID = make(map[string]*model.TrafficRecord)
	m.idxByID = make(map[string]int)
	m.totalBytes = 0
	m.version++
	m.structVersion++
	m.resetVersion = m.version
	m.clearVersion = m.version
	m.deletedLog = nil
	m.minDeleteLogVer = 0
	m.wb.reset()
	m.wbCacheVer = 0
	m.wbFlatVer = 0
	m.clearGen.Add(1)
	m.seq.Store(0)
	if m.payloadStore != nil {
		_ = m.payloadStore.Reset()
	}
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
	newIdx := make(map[string]int, len(m.records))
	var removedIDs []string
	var totalBytes int64
	removed := false
	for _, rec := range m.records {
		if shouldRemove(rec) {
			removed = true
			if rec != nil {
				removedIDs = append(removedIDs, rec.ID)
			}
			continue
		}
		newIdx[rec.ID] = len(kept)
		kept = append(kept, rec)
		newMap[rec.ID] = rec
		totalBytes += estimateRecordBytes(rec)
	}
	m.records = kept
	m.byID = newMap
	m.idxByID = newIdx
	m.totalBytes = totalBytes
	if removed {
		m.version++
		m.structVersion++
		m.resetVersion = m.version
		for _, id := range removedIDs {
			m.appendDeleteLogLocked(m.version, id)
		}
		m.wb.reset()
		m.wbCacheVer = 0
		m.wbFlatVer = 0
	}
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
		m.version++
		rec.SyncVersion = m.version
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
		if rec.Favorited != favorited {
			rec.Favorited = favorited
			if m.wb.inited {
				if favorited {
					m.wb.favoriteCount++
				} else if m.wb.favoriteCount > 0 {
					m.wb.favoriteCount--
				}
				m.wb.contentVer++
			}
		}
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
	m.version++
	ver := m.version
	for _, id := range ids {
		if rec, ok := m.byID[id]; ok {
			rec.Highlight = color
			rec.SyncVersion = ver
			updated++
		}
	}
	if updated == 0 {
		m.version--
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
	nextVer := m.version + 1
	for _, rec := range m.records {
		if rec.Bookmarked {
			rec.Bookmarked = false
			rec.BookmarkColor = ""
			rec.SyncVersion = nextVer
			changed = true
		}
	}
	if changed {
		m.version = nextVer
		if m.wb.inited {
			m.wb.favoriteCount = 0
			m.wb.contentVer++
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
	nextVer := m.version + 1
	for _, rec := range m.records {
		if rec.Favorited {
			rec.Favorited = false
			rec.SyncVersion = nextVer
			changed = true
		}
	}
	if changed {
		m.version = nextVer
		if m.wb.inited {
			m.wb.favoriteCount = 0
			m.wb.contentVer++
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
	items, _, _, total, _ := m.FilterSummariesDelta(model.FilterQuery{
		SchemeFilter:      query.SchemeFilter,
		ProtocolFilter:    query.ProtocolFilter,
		MediaFilters:      query.MediaFilters,
		StatusGroups:      query.StatusGroups,
		OnlyBookmarked:    query.OnlyBookmarked,
		OnlyFavorited:     query.OnlyFavorited,
		OnlyRewritten:     query.OnlyRewritten,
		SelectedBookmarks: query.SelectedBookmarks,
		SelectedDevices:   query.SelectedDevices,
		SelectedApps:      query.SelectedApps,
		SelectedDomains:   query.SelectedDomains,
		Conditions:        query.Conditions,
		QuickKeyword:      query.QuickKeyword,
		HeaderKeys:        query.HeaderKeys,
	})
	return items, total
}

// FilterSummariesDelta returns either full matching summaries or only records updated after SinceVersion.
func (m *Manager) FilterSummariesDelta(query model.FilterQuery) (items []model.TrafficSummary, removedIDs []string, incremental bool, total int, version int64) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	version = m.version
	total = len(m.records)
	if query.SinceVersion > 0 && query.SinceVersion == version {
		return []model.TrafficSummary{}, nil, true, total, version
	}

	loader := makeBodyLoader(m.payloadStore)
	if query.SinceVersion > 0 && query.SinceVersion >= m.resetVersion {
		items = make([]model.TrafficSummary, 0)
		for _, rec := range m.records {
			if rec.SyncVersion <= query.SinceVersion {
				continue
			}
			if filter.MatchRecordWithBody(rec, query, loader) {
				items = append(items, rec.ToSummaryWithHeaderKeys(query.HeaderKeys))
			} else {
				removedIDs = append(removedIDs, rec.ID)
			}
		}
		return items, removedIDs, true, total, version
	}

	items = make([]model.TrafficSummary, 0, len(m.records))
	for _, rec := range m.records {
		if filter.MatchRecordWithBody(rec, query, loader) {
			items = append(items, rec.ToSummaryWithHeaderKeys(query.HeaderKeys))
		}
	}
	return items, nil, false, total, version
}

// BuildWorkbenchCached returns an incrementally maintained WorkbenchSnapshot,
// avoiding full scans or Trie rebuilds when structural/workbench metadata has not changed.
func (m *Manager) BuildWorkbenchCached(filteredCount int) (model.WorkbenchSnapshot, int64) {
	m.mu.RLock()
	if m.wb.inited && m.wbFlatVer == m.wb.contentVer && m.wbCacheVer > 0 {
		snap := m.wbCacheSnap
		snap.FilteredCount = filteredCount
		ver := m.version
		m.mu.RUnlock()
		return snap, ver
	}
	m.mu.RUnlock()

	m.mu.Lock()
	if !m.wb.inited {
		m.wb.buildFrom(m.records)
	}
	snap := m.wb.snapshot(len(m.records))
	m.wbCacheSnap = snap
	m.wbFlatVer = m.wb.contentVer
	m.wbCacheVer = m.version
	ver := m.version
	m.mu.Unlock()

	snap.FilteredCount = filteredCount
	return snap, ver
}

// BuildWorkbench aggregates Bookmarks, Applications, and Domain path trees across all captured records.
func (m *Manager) BuildWorkbench(query model.FilterQuery) model.WorkbenchSnapshot {
	filteredCount := 0
	m.mu.RLock()
	loader := makeBodyLoader(m.payloadStore)
	for _, rec := range m.records {
		if filter.MatchRecordWithBody(rec, query, loader) {
			filteredCount++
		}
	}
	m.mu.RUnlock()

	snap, _ := m.BuildWorkbenchCached(filteredCount)
	return snap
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
	counts := m.CountBookmarksBatch([]model.BookmarkItem{{Host: host, Path: path}})
	if len(counts) == 0 {
		return 0
	}
	return counts[0]
}

// CountBookmarksBatch counts matches for all provided bookmark items in a single pass.
func (m *Manager) CountBookmarksBatch(items []model.BookmarkItem) []int {
	counts := make([]int, len(items))
	if len(items) == 0 {
		return counts
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, rec := range m.records {
		if rec == nil {
			continue
		}
		for i := range items {
			if items[i].Matches(rec.Host, rec.Path) {
				counts[i]++
			}
		}
	}
	return counts
}

type pathTrieNode struct {
	segment       string
	pathPrefix    string
	count         int
	leafCount     int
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
		cur.leafCount++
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
