package service

import (
	"path/filepath"
	"sync"
	"time"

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
	Store    *storage.Store
	Bus      *eventbus.Bus
	CertMgr  *cert.Manager
	SysProxy sysproxy.Manager
	Capture  *capture.Manager
	Rewrite  *rules.RewriteEngine
	ProxySrv *proxy.Server
	Prefs    *model.AppPrefs

	ProxyService     *ProxyService
	CaptureService   *CaptureService
	RewriteService   *RewriteService
	SettingsService  *SettingsService
	RestService      *RestService
	WorkspaceService *WorkspaceService
	ScriptService    *ScriptService
	PlatformService  *PlatformService
	ToolboxService   *ToolboxService
	ReportService    *ReportService

	saveMu      sync.Mutex
	saveTimer   *time.Timer
	savePending bool
}

// NewContainer initializes the application backend container rooted at dataDir.
func NewContainer(dataDir string) (*Container, error) {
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
	if savedRecords, loadErr := store.LoadCapturedTraffic(); loadErr == nil && len(savedRecords) > 0 {
		capMgr.LoadRecords(savedRecords)
	}
	capMgr.SetRecording(prefs.Recording)

	rwEngine := rules.NewRewriteEngine(rwCfg)
	proxySrv := proxy.NewServer(proxy.Config{
		CertManager:   certMgr,
		ProcResolver:  procRes,
		CaptureMgr:    capMgr,
		RewriteEngine: rwEngine,
	})
	proxySrv.Interception().SetConfig(icCfg)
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
	if prefs.SecondaryProxyURL != "" {
		_ = proxySrv.SetSecondaryProxy(prefs.SecondaryProxyURL)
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
	restSvc := NewRestService(proxySrv)
	workspaceSvc := NewWorkspaceService(store, capMgr, bus)
	scriptSvc := NewScriptService(store, bus, proxySrv)
	platformSvc := NewPlatformService(certMgr)
	toolboxSvc := NewToolboxService()
	reportSvc := NewReportService(bus)

	c := &Container{
		Store:            store,
		Bus:              bus,
		CertMgr:          certMgr,
		SysProxy:         sysProxyMgr,
		Capture:          capMgr,
		Rewrite:          rwEngine,
		ProxySrv:         proxySrv,
		Prefs:            prefsPtr,
		ProxyService:     proxySvc,
		CaptureService:   capSvc,
		RewriteService:   rwSvc,
		SettingsService:  setSvc,
		RestService:      restSvc,
		WorkspaceService: workspaceSvc,
		ScriptService:    scriptSvc,
		PlatformService:  platformSvc,
		ToolboxService:   toolboxSvc,
		ReportService:    reportSvc,
	}
	capMgr.SetOnChange(func() {
		bus.NotifyTrafficChanged()
		c.scheduleCaptureSave()
	})
	return c, nil
}

func (c *Container) scheduleCaptureSave() {
	c.saveMu.Lock()
	defer c.saveMu.Unlock()
	c.savePending = true
	if c.saveTimer != nil {
		c.saveTimer.Reset(400 * time.Millisecond)
		return
	}
	c.saveTimer = time.AfterFunc(400*time.Millisecond, func() {
		c.flushCaptureSave()
	})
}

func (c *Container) flushCaptureSave() {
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
	_ = c.Store.SaveCapturedTraffic(c.Capture.ExportSnapshot())
}

// Shutdown cleanly stops the proxy, flushes persisted traffic, restores OS proxy settings, and stops the event bus.
func (c *Container) Shutdown() {
	c.flushCaptureSave()
	if c.ProxyService != nil {
		c.ProxyService.Shutdown()
	}
	if c.ReportService != nil {
		c.ReportService.Stop()
	}
	if c.Bus != nil {
		c.Bus.Close()
	}
}
