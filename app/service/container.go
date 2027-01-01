package service

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
	"github.com/askable/askable/platform/procinfo"
	"github.com/askable/askable/platform/sysproxy"
	"github.com/askable/askable/storage"
)

// Container wires together all core engines, storage, platform adapters, and UI services.
type Container struct {
	Store     *storage.Store
	BlobStore *storage.BlobStore
	LiveWAL   *storage.CaptureWAL
	Bus       *eventbus.Bus
	CertMgr   *cert.Manager
	SysProxy  sysproxy.Manager
	Capture   *capture.Manager
	Rewrite   *rules.RewriteEngine
	ProxySrv  *proxy.Server
	Prefs     *model.AppPrefs

	ProxyService       *ProxyService
	CaptureService     *CaptureService
	RewriteService     *RewriteService
	SettingsService    *SettingsService
	RestService        *RestService
	WorkspaceService   *WorkspaceService
	ScriptService      *ScriptService
	PlatformService    *PlatformService
	ToolboxService     *ToolboxService
	ReportService      *ReportService
	DeviceService      *DeviceService
	MCPService         *MCPService
	AuthService        *AuthService
	CloudService       *CloudService
	Entitlement        *entitlement.Manager
	EntitlementService *EntitlementService

	saveMu                  sync.Mutex
	flushMu                 sync.Mutex
	saveTimer               *time.Timer
	savePending             bool
	lastPersistedVer        int64
	activeDebugSessionID    string
	activeDebugSessionStart int64
	activeDebugSessionEnd   int64
	activeDebugWAL          *storage.CaptureWAL
	activeDebugBlobs        *storage.BlobStore
	copiedDebugBlobs        map[int64][2]int64
}

// ContainerOptions controls optional background loops initialized by NewContainerWithOptions.
type ContainerOptions struct {
	DisableAuthAutoRefresh bool
}

// NewContainer initializes the application backend container rooted at dataDir.
func NewContainer(dataDir string) (*Container, error) {
	return NewContainerWithOptions(dataDir, ContainerOptions{})
}

// NewContainerWithOptions initializes the application backend container with optional flags.
func NewContainerWithOptions(dataDir string, opts ContainerOptions) (*Container, error) {
	store, err := storage.NewStore(dataDir)
	if err != nil {
		return nil, err
	}
	prefs, err := store.LoadPrefs()
	if err != nil {
		return nil, err
	}
	rwCfg, err := store.LoadRewriteConfig()
	if err != nil {
		return nil, err
	}
	rwCfg.GlobalEnabled = prefs.RewriteEnabled

	icCfg, err := store.LoadInterceptionConfig()
	if err != nil {
		return nil, err
	}
	scriptRules, err := store.LoadScriptRules()
	if err != nil {
		return nil, err
	}
	icCfg.ScriptRules = scriptRules
	if icCfg.ScriptRules == nil {
		icCfg.ScriptRules = []model.ScriptRule{}
	}

	certMgr, err := cert.NewManager(filepath.Join(store.DataDir(), "ca"))
	if err != nil {
		return nil, err
	}

	bus := eventbus.NewBus()
	sysProxyMgr := sysproxy.NewManager()
	procRes := procinfo.NewResolver()
	capMgr := capture.NewManager(50000)
	blobStore, blobErr := storage.OpenBlobStore(store.LiveBlobPath(), false)
	if blobErr == nil {
		capMgr.SetPayloadStore(blobStore)
	}
	liveWAL, walErr := storage.OpenCaptureWAL(store.LiveWALPath())
	loadedFromWAL := false
	if walErr == nil {
		if savedRecords, _, loadErr := liveWAL.Load(); loadErr == nil && len(savedRecords) > 0 {
			capMgr.LoadRecordsWithBlobs(savedRecords, true)
			loadedFromWAL = true
		}
	}
	_ = store.RemoveLegacyCapturedTraffic()
	capMgr.SetRecording(prefs.Recording)

	rwEngine := rules.NewRewriteEngine(rwCfg)
	proxySrv := proxy.NewServer(proxy.Config{
		CertManager:   certMgr,
		ProcResolver:  procRes,
		CaptureMgr:    capMgr,
		RewriteEngine: rwEngine,
	})
	proxySrv.Interception().SetConfig(icCfg)
	proxy.SetDNSCacheEnabled(!icCfg.DNSCacheDisabled)
	proxySrv.Interception().SetCallbacks(
		func(hit model.BreakpointHit) {
			bus.Emit("breakpoint:paused", hit)
		},
		func(hitID string) {
			bus.Emit("breakpoint:resolved", hitID)
		},
	)
	if len(prefs.SSLBypassHosts) > 0 {
		proxySrv.SetBypassHosts(prefs.SSLBypassHosts)
	}
	prefsPtr := &prefs
	proxySvc := NewProxyService(proxySrv, sysProxyMgr, certMgr, store, bus, prefsPtr, func() (bool, bool) {
		return capMgr.IsRecording(), rwEngine.GetConfig().GlobalEnabled
	})
	proxySrv.SetOnStateChange(func(_ bool, _ string) {
		bus.Emit("proxy:state", proxySvc.GetStatus())
	})

	capSvc := NewCaptureService(capMgr, proxySrv, store, bus, prefsPtr)
	rwSvc := NewRewriteService(rwEngine, store, bus, prefsPtr)
	localAPI := &LocalAPI{Rewrite: rwSvc}
	proxySrv.SetLocalAPIHandler(localAPI.Serve)
	setSvc := NewSettingsService(store, bus, prefsPtr)
	restSvc := NewRestService(proxySrv, bus, store, capMgr)
	workspaceSvc := NewWorkspaceService(store, capMgr, bus)
	rules.DefaultScriptKVStore().SetDataDir(store.DataDir())
	scriptSvc := NewScriptService(store, bus, proxySrv, capMgr)
	proxySrv.SetOnScriptLogs(func(logs []model.ScriptLogEntry) {
		bus.Emit("script:logs", logs)
	})
	_ = scriptSvc.Environment() // resolve & pin Python path for live script rules
	platformSvc := NewPlatformService(certMgr)
	toolboxSvc := NewToolboxService()
	reportSvc := NewReportService(bus)
	deviceSvc := NewDeviceService(store, bus, prefsPtr, proxySrv, proxySvc)
	authSvc := NewAuthService(store, bus, nil)
	entMgr := entitlement.NewManager(store.DataDir())
	if !isUnderTempDir(store.DataDir()) {
		sum := sha256.Sum256([]byte(filepath.Clean(store.DataDir())))
		prefix := "quota-" + hex.EncodeToString(sum[:6])
		entMgr.SetQuotaMirror(entitlement.QuotaMirror{
			Load: func(name string) (string, bool) {
				return storage.LoadQuotaMirror(prefix + "-" + name)
			},
			Save: func(name, value string) bool {
				return storage.SaveQuotaMirror(prefix+"-"+name, value)
			},
		})
	}
	entSvc := NewEntitlementService(entMgr, bus, rwEngine, proxySrv, workspaceSvc, authSvc)
	localAPI.Entitlement = entMgr
	localAPI.Settings = setSvc
	setSvc.SetEntitlement(entMgr)
	rwSvc.SetEntitlement(entMgr)
	scriptSvc.SetEntitlement(entMgr)
	proxySvc.SetEntitlement(entMgr)
	reportSvc.SetEntitlement(entMgr)
	capSvc.SetEntitlement(entMgr)
	workspaceSvc.SetEntitlement(entMgr)
	restSvc.SetEntitlement(entMgr)
	toolboxSvc.SetEntitlement(entMgr)
	platformSvc.SetEntitlement(entMgr)
	cloudSvc := NewCloudService(store, authSvc, setSvc, entMgr, rwSvc, scriptSvc, proxySrv, bus)
	platformSvc.SetCloud(cloudSvc)

	proxySrv.Interception().SetClampFunc(func(cfg model.InterceptionConfig) model.InterceptionConfig {
		return entitlement.ClampInterceptionConfig(cfg, entMgr.Policy())
	})

	c := &Container{
		Store:              store,
		BlobStore:          blobStore,
		LiveWAL:            liveWAL,
		Bus:                bus,
		CertMgr:            certMgr,
		SysProxy:           sysProxyMgr,
		Capture:            capMgr,
		Rewrite:            rwEngine,
		ProxySrv:           proxySrv,
		Prefs:              prefsPtr,
		ProxyService:       proxySvc,
		CaptureService:     capSvc,
		RewriteService:     rwSvc,
		SettingsService:    setSvc,
		RestService:        restSvc,
		WorkspaceService:   workspaceSvc,
		ScriptService:      scriptSvc,
		PlatformService:    platformSvc,
		ToolboxService:     toolboxSvc,
		ReportService:      reportSvc,
		DeviceService:      deviceSvc,
		AuthService:        authSvc,
		CloudService:       cloudSvc,
		Entitlement:        entMgr,
		EntitlementService: entSvc,
		copiedDebugBlobs:   make(map[int64][2]int64),
	}
	c.reapplyEntitlements()
	authSvc.SetEntitlementManager(entMgr, func() {
		c.reapplyEntitlements()
		if c.CloudService != nil {
			c.CloudService.ReconcileMCPQuotaAsync()
		}
	})
	if !opts.DisableAuthAutoRefresh {
		authSvc.StartAutoRefresh()
	}
	// Start the proxy only after entitlement clamps and the saved license are applied.
	if prefs.ProxyEnabled || prefs.AutoStartProxy {
		_, _ = proxySvc.Start()
	}
	proxySvc.applyReverseProxies()
	deviceSvc.Start()
	setSvc.SetOnChange(func() {
		deviceSvc.ApplyPrefs()
		proxySvc.ApplyBindPrefs()
		proxySvc.applyReverseProxies()
	})
	if loadedFromWAL {
		c.lastPersistedVer = capMgr.Version()
	}
	workspaceSvc.SetOnTrafficReplaced(func() {
		c.flushMu.Lock()
		c.lastPersistedVer = 0
		c.flushMu.Unlock()
		c.saveMu.Lock()
		c.savePending = true
		c.saveMu.Unlock()
		c.flushCaptureSave()
	})
	capMgr.SetOnChange(func() {
		bus.NotifyTrafficChanged()
		c.scheduleCaptureSave()
	})
	if saved := capMgr.ExportSnapshot(); len(saved) > 0 {
		c.syncInitialDebugHistory(saved)
	}
	go cloudSvc.StartupReport()
	return c, nil
}

func recordTimeRange(records []*model.TrafficRecord) (firstAt, lastAt int64) {
	for _, r := range records {
		if r == nil {
			continue
		}
		created := r.CreatedAt.UnixMilli()
		if created > 0 && (firstAt == 0 || created < firstAt) {
			firstAt = created
		}
		ended := r.UpdatedAt.UnixMilli()
		if ended <= 0 && created > 0 {
			ended = created + int64(r.Timing.TotalMs)
		}
		if ended > lastAt {
			lastAt = ended
		}
	}
	now := time.Now().UnixMilli()
	if firstAt <= 0 {
		firstAt = now
	}
	if lastAt < firstAt {
		lastAt = firstAt
	}
	return firstAt, lastAt
}

func (c *Container) closeActiveDebugLocked() {
	if c.activeDebugWAL != nil {
		_ = c.activeDebugWAL.Close()
		c.activeDebugWAL = nil
	}
	if c.activeDebugBlobs != nil {
		_ = c.activeDebugBlobs.Close()
		c.activeDebugBlobs = nil
	}
	c.copiedDebugBlobs = make(map[int64][2]int64)
}

func (c *Container) syncInitialDebugHistory(records []*model.TrafficRecord) {
	if c.Store == nil || len(records) == 0 {
		return
	}
	c.flushMu.Lock()
	defer c.flushMu.Unlock()

	firstAt, lastAt := recordTimeRange(records)
	sessID := fmt.Sprintf("sess_%d", firstAt)
	c.saveMu.Lock()
	c.activeDebugSessionID = sessID
	c.activeDebugSessionStart = firstAt
	c.activeDebugSessionEnd = lastAt
	c.saveMu.Unlock()

	meta := model.DebugSessionMeta{
		ID:          sessID,
		StartedAt:   firstAt,
		EndedAt:     lastAt,
		DurationMs:  max(0, lastAt-firstAt),
		RecordCount: min(len(records), storage.MaxWALPersistedRecords),
	}
	if len(records) > storage.MaxWALPersistedRecords {
		records = records[len(records)-storage.MaxWALPersistedRecords:]
	}

	metaPath, blobPath := c.Store.DebugSessionPaths(sessID)
	bs, err := storage.OpenBlobStore(blobPath, true)
	if err != nil {
		return
	}
	wal, err := storage.OpenCaptureWAL(metaPath)
	if err != nil {
		_ = bs.Close()
		return
	}

	mapped := c.copyRecordsToDebugBlobs(records, bs)
	if err := wal.Compact(mapped, nil); err != nil {
		_ = wal.Close()
		_ = bs.Close()
		return
	}
	c.closeActiveDebugLocked()
	c.activeDebugWAL = wal
	c.activeDebugBlobs = bs
	_ = c.Store.UpsertDebugSessionMeta(meta)
	if c.Bus != nil {
		c.Bus.Emit("history:debugUpdated", nil)
	}
}

func (c *Container) copyRecordsToDebugBlobs(records []*model.TrafficRecord, dst *storage.BlobStore) []*model.TrafficRecord {
	out := make([]*model.TrafficRecord, 0, len(records))
	for _, rec := range records {
		if rec == nil {
			continue
		}
		cp := *rec
		if rec.BlobLength > 0 && dst != nil {
			if pair, ok := c.copiedDebugBlobs[rec.BlobOffset]; ok {
				cp.BlobOffset = pair[0]
				cp.BlobLength = pair[1]
			} else if c.BlobStore != nil {
				if raw, err := c.BlobStore.ReadRaw(rec.BlobOffset, rec.BlobLength); err == nil {
					if hOff, hLen, putErr := dst.PutRaw(raw); putErr == nil {
						c.copiedDebugBlobs[rec.BlobOffset] = [2]int64{hOff, hLen}
						cp.BlobOffset = hOff
						cp.BlobLength = hLen
					} else {
						cp.BlobOffset = 0
						cp.BlobLength = 0
					}
				} else {
					cp.BlobOffset = 0
					cp.BlobLength = 0
				}
			}
		} else {
			cp.BlobOffset = 0
			cp.BlobLength = 0
		}
		out = append(out, &cp)
	}
	return out
}

func (c *Container) syncDebugHistoryDirtyLocked(dirty capture.DirtyExport) {
	if c.Store == nil || dirty.TotalCount == 0 {
		return
	}
	batchFirst, batchLast := recordTimeRange(dirty.Upserts)

	c.saveMu.Lock()
	if c.activeDebugSessionID == "" {
		c.activeDebugSessionID = fmt.Sprintf("sess_%d", batchFirst)
		c.activeDebugSessionStart = batchFirst
		c.activeDebugSessionEnd = batchLast
	} else {
		if batchFirst < c.activeDebugSessionStart && len(dirty.Upserts) > 0 {
			c.activeDebugSessionStart = batchFirst
		}
		if batchLast > c.activeDebugSessionEnd {
			c.activeDebugSessionEnd = batchLast
		}
	}
	sessID := c.activeDebugSessionID
	startedAt := c.activeDebugSessionStart
	endedAt := c.activeDebugSessionEnd
	c.saveMu.Unlock()

	if endedAt < startedAt {
		endedAt = startedAt
	}

	if dirty.FullReset || c.activeDebugWAL == nil || c.activeDebugBlobs == nil {
		c.closeActiveDebugLocked()
		metaPath, blobPath := c.Store.DebugSessionPaths(sessID)
		bs, err := storage.OpenBlobStore(blobPath, dirty.FullReset)
		if err != nil {
			return
		}
		wal, err := storage.OpenCaptureWAL(metaPath)
		if err != nil {
			_ = bs.Close()
			return
		}
		c.activeDebugBlobs = bs
		c.activeDebugWAL = wal
	}

	if dirty.FullReset {
		mapped := c.copyRecordsToDebugBlobs(dirty.Upserts, c.activeDebugBlobs)
		_ = c.activeDebugWAL.Compact(mapped, dirty.AppIcons)
	} else {
		if len(dirty.DeletedIDs) > 0 {
			_ = c.activeDebugWAL.AppendDeletes(dirty.DeletedIDs)
		}
		if len(dirty.Upserts) > 0 {
			mapped := c.copyRecordsToDebugBlobs(dirty.Upserts, c.activeDebugBlobs)
			_ = c.activeDebugWAL.AppendUpserts(mapped, dirty.AppIcons)
		}
		if c.activeDebugWAL.ShouldCompact(dirty.TotalCount) {
			snap := c.Capture.ExportSnapshot()
			mapped := c.copyRecordsToDebugBlobs(snap, c.activeDebugBlobs)
			_ = c.activeDebugWAL.Compact(mapped, nil)
		}
	}

	meta := model.DebugSessionMeta{
		ID:          sessID,
		StartedAt:   startedAt,
		EndedAt:     endedAt,
		DurationMs:  endedAt - startedAt,
		RecordCount: min(dirty.TotalCount, storage.MaxWALPersistedRecords),
	}
	_ = c.Store.UpsertDebugSessionMeta(meta)
	if c.Bus != nil {
		c.Bus.Emit("history:debugUpdated", nil)
	}
}

func (c *Container) scheduleCaptureSave() {
	c.saveMu.Lock()
	defer c.saveMu.Unlock()
	c.savePending = true
	if c.saveTimer != nil {
		// Throttle autosaves rather than resetting indefinitely or firing every 400ms.
		return
	}
	c.saveTimer = time.AfterFunc(5*time.Second, func() {
		c.flushCaptureSave()
	})
}

func (c *Container) flushCaptureSave() {
	c.flushMu.Lock()
	defer c.flushMu.Unlock()

	c.saveMu.Lock()
	if c.saveTimer != nil {
		c.saveTimer.Stop()
		c.saveTimer = nil
	}
	pending := c.savePending
	c.savePending = false
	c.saveMu.Unlock()

	if !pending || c.Store == nil || c.Capture == nil {
		return
	}
	if c.ProxySrv != nil && c.ProxySrv.Interception().GetConfig().IncognitoMode {
		return
	}

	dirty := c.Capture.ExportDirtySince(c.lastPersistedVer)
	if dirty.TotalCount == 0 {
		var walErr error
		if c.LiveWAL != nil {
			walErr = c.LiveWAL.Reset()
		}
		if walErr != nil {
			return
		}
		_ = c.Store.RemoveLegacyCapturedTraffic()
		c.Capture.AckPersistedVersion(dirty.Version)
		c.lastPersistedVer = dirty.Version
		c.closeActiveDebugLocked()
		c.saveMu.Lock()
		c.activeDebugSessionID = ""
		c.activeDebugSessionStart = 0
		c.activeDebugSessionEnd = 0
		c.saveMu.Unlock()
		return
	}

	if dirty.Version == c.lastPersistedVer && !dirty.FullReset {
		return
	}

	var walErr error
	if c.LiveWAL != nil {
		if dirty.FullReset {
			if err := c.LiveWAL.Compact(dirty.Upserts, dirty.AppIcons); err != nil {
				walErr = err
			} else {
				_ = c.Store.RemoveLegacyCapturedTraffic()
			}
		} else {
			if len(dirty.DeletedIDs) > 0 {
				if err := c.LiveWAL.AppendDeletes(dirty.DeletedIDs); err != nil {
					walErr = err
				}
			}
			if walErr == nil && len(dirty.Upserts) > 0 {
				if err := c.LiveWAL.AppendUpserts(dirty.Upserts, dirty.AppIcons); err != nil {
					walErr = err
				}
			}
			if walErr == nil && c.LiveWAL.ShouldCompact(dirty.TotalCount) {
				if err := c.LiveWAL.Compact(c.Capture.ExportSnapshot(), nil); err != nil {
					walErr = err
				}
			}
		}
	}

	if dirty.FullReset && walErr == nil {
		c.closeActiveDebugLocked()
		c.saveMu.Lock()
		c.activeDebugSessionID = ""
		c.activeDebugSessionStart = 0
		c.activeDebugSessionEnd = 0
		c.saveMu.Unlock()
	}

	c.syncDebugHistoryDirtyLocked(dirty)
	if walErr == nil {
		c.Capture.AckPersistedVersion(dirty.Version)
		c.lastPersistedVer = dirty.Version
	} else {
		// Retry persistence on the next flush rather than dropping dirty state.
		c.saveMu.Lock()
		c.savePending = true
		c.saveMu.Unlock()
	}
}

// reapplyEntitlements synchronizes engine runtime limits and notifies the UI after auth/plan changes.
func (c *Container) reapplyEntitlements() {
	if c == nil || c.Entitlement == nil {
		return
	}
	if c.Rewrite != nil {
		c.Rewrite.SetMaxActiveRules(c.Entitlement.QuotaLimit(entitlement.QuotaRewriteActiveRules))
	}
	if c.ProxySrv != nil && c.ProxySrv.Interception() != nil {
		c.ProxySrv.Interception().ReapplyClamp()
		c.ProxySrv.Interception().SetMaxPending(c.Entitlement.QuotaLimit(entitlement.QuotaBreakpointMaxPending))
	}
	if c.ProxyService != nil {
		c.ProxyService.ReapplySecondaryProxy()
	}
	if c.EntitlementService != nil {
		c.EntitlementService.EmitUpdated()
	}
}

// Shutdown cleanly stops the proxy, flushes persisted traffic, restores OS proxy settings, and stops the event bus.
func (c *Container) Shutdown() {
	if c.ProxyService != nil {
		c.ProxyService.Shutdown()
	}
	c.flushCaptureSave()
	c.flushMu.Lock()
	c.closeActiveDebugLocked()
	if c.LiveWAL != nil {
		_ = c.LiveWAL.Close()
	}
	c.flushMu.Unlock()
	if c.WorkspaceService != nil {
		c.WorkspaceService.CloseCache()
	}
	if c.ReportService != nil {
		c.ReportService.Stop()
	}
	if c.DeviceService != nil {
		c.DeviceService.Stop()
	}
	if c.CloudService != nil {
		c.CloudService.stopUpdateLoop()
	}
	if c.AuthService != nil {
		c.AuthService.StopAutoRefresh()
	}
	if c.Bus != nil {
		c.Bus.Close()
	}
	if c.BlobStore != nil {
		_ = c.BlobStore.Close()
	}
}

// isUnderTempDir reports whether dir lives inside os.TempDir(), resolving symlinks
// (such as macOS /var -> /private/var) and checking path segment boundaries.
func isUnderTempDir(dir string) bool {
	if strings.TrimSpace(dir) == "" {
		return false
	}
	resolve := func(p string) string {
		clean := filepath.Clean(p)
		if eval, err := filepath.EvalSymlinks(clean); err == nil {
			return filepath.Clean(eval)
		}
		return clean
	}
	target := resolve(dir)
	tmp := resolve(os.TempDir())
	rel, err := filepath.Rel(tmp, target)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)))
}
