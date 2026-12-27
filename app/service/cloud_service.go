package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/app/version"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
)

const defaultAskableOrigin = "https://askable.shiguanglab.com"

var syncDocumentOrder = []string{
	"environments",
	"collections",
	"collection_folders",
	"collection_meta",
	"spec_folders",
	"specs",
	"rewrites",
	"scripts",
	"interception",
}

// CloudSyncStatus is the account data-tab view of cloud sync.
type CloudSyncStatus struct {
	SignedIn   bool   `json:"signedIn"`
	Plan       string `json:"plan"`
	Origin     string `json:"origin"`
	LastSyncAt string `json:"lastSyncAt,omitempty"`
	LastError  string `json:"lastError,omitempty"`
	Bytes      int64  `json:"bytes"`
	QuotaBytes int64  `json:"quotaBytes"`
}

// CloudSyncResult is returned by push and pull.
type CloudSyncResult struct {
	OK         bool     `json:"ok"`
	Message    string   `json:"message"`
	Conflicts  []string `json:"conflicts,omitempty"`
	Uploaded   int      `json:"uploaded"`
	Downloaded int      `json:"downloaded"`
	LastSyncAt string   `json:"lastSyncAt,omitempty"`
}

// AppInfo is the version shown in settings and update checks.
type AppInfo struct {
	Version string `json:"version"`
	Build   string `json:"build"`
	Arch    string `json:"arch"`
	OS      string `json:"os"`
}

// UpdateInfo is the desktop update-check result.
type UpdateInfo struct {
	Current         string `json:"current"`
	Latest          string `json:"latest,omitempty"`
	Download        string `json:"download,omitempty"`
	Message         string `json:"message"`
	UpdateAvailable bool   `json:"updateAvailable"`
	SHA256          string `json:"sha256,omitempty"`
	Signature       string `json:"signature,omitempty"`
	SignatureKid    string `json:"signatureKid,omitempty"`
	Platform        string `json:"platform,omitempty"`
	Arch            string `json:"arch,omitempty"`
	Notes           string `json:"notes,omitempty"`
	Error           bool   `json:"error,omitempty"`
}

type cloudSyncState struct {
	Subject    string                       `json:"subject"`
	LastSyncAt string                       `json:"lastSyncAt,omitempty"`
	LastError  string                       `json:"lastError,omitempty"`
	Documents  map[string]cloudDocSyncState `json:"documents"`
}

type cloudDocSyncState struct {
	Revision int64  `json:"revision"`
	SHA256   string `json:"sha256"`
}

type remoteManifest struct {
	Plan       string `json:"plan"`
	QuotaBytes int64  `json:"quotaBytes"`
	Manifest   struct {
		Revision  int64 `json:"revision"`
		Bytes     int64 `json:"bytes"`
		Documents []struct {
			Name     string `json:"name"`
			Revision int64  `json:"revision"`
			SHA256   string `json:"sha256"`
			Size     int64  `json:"size"`
		} `json:"documents"`
	} `json:"manifest"`
}

type remoteSnapshot struct {
	Plan       string `json:"plan"`
	QuotaBytes int64  `json:"quotaBytes"`
	Manifest   struct {
		Documents []struct {
			Name     string          `json:"name"`
			Revision int64           `json:"revision"`
			SHA256   string          `json:"sha256"`
			Content  json.RawMessage `json:"content"`
		} `json:"documents"`
	} `json:"manifest"`
}

var errCloudConflict = errors.New("conflict")

// CloudService syncs workspace documents and checks the release feed.
type CloudService struct {
	mu          sync.Mutex
	syncMu      sync.Mutex
	store       *storage.Store
	auth        *AuthService
	settings    *SettingsService
	entitlement *entitlement.Manager
	rewrite     *RewriteService
	scripts     *ScriptService
	proxy       *proxy.Server
	bus         *eventbus.Bus
	origin      string
	http        *http.Client
	updates     *updateRuntime
}

// NewCloudService constructs the desktop cloud client.
func NewCloudService(store *storage.Store, auth *AuthService, settings *SettingsService, ent *entitlement.Manager, rewrite *RewriteService, scripts *ScriptService, proxySrv *proxy.Server, bus *eventbus.Bus) *CloudService {
	origin := strings.TrimRight(strings.TrimSpace(os.Getenv("SHIGUANG_ASKABLE_ORIGIN")), "/")
	if origin == "" {
		origin = defaultAskableOrigin
	}
	return &CloudService{
		store:       store,
		auth:        auth,
		settings:    settings,
		entitlement: ent,
		rewrite:     rewrite,
		scripts:     scripts,
		proxy:       proxySrv,
		bus:         bus,
		origin:      origin,
		http:        &http.Client{Timeout: 20 * time.Second},
	}
}

// AppInfo returns the running desktop version.
func (s *CloudService) AppInfo() AppInfo {
	return AppInfo{Version: version.Version, Build: version.Build, Arch: runtime.GOARCH, OS: runtime.GOOS}
}

// Status reports the last sync and current cloud usage.
func (s *CloudService) Status() CloudSyncStatus {
	state := s.loadState()
	out := CloudSyncStatus{
		SignedIn:   s.auth != nil && s.auth.AccessToken() != "",
		Plan:       s.planName(),
		Origin:     s.origin,
		LastSyncAt: state.LastSyncAt,
		LastError:  state.LastError,
	}
	if !out.SignedIn || (out.Plan != "pro" && out.Plan != "ultra") {
		return out
	}
	man, err := s.fetchManifest()
	if err != nil {
		if !strings.Contains(err.Error(), "ERR_PLAN_REQUIRED") {
			out.LastError = err.Error()
		}
		return out
	}
	out.Plan = man.Plan
	out.Bytes = man.Manifest.Bytes
	out.QuotaBytes = man.QuotaBytes
	return out
}

// Push uploads local workspace documents that changed since the last sync.
// strategy "local" overwrites a conflicting cloud copy with this device.
func (s *CloudService) Push(strategy string) (CloudSyncResult, error) {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	if err := s.requireAccount(); err != nil {
		return CloudSyncResult{}, err
	}
	local, empty, err := s.readLocal()
	if err != nil {
		return CloudSyncResult{}, err
	}
	man, err := s.fetchManifest()
	if err != nil {
		s.rememberError(err)
		return CloudSyncResult{}, err
	}
	remote := map[string]struct {
		Revision int64
		SHA256   string
	}{}
	for _, doc := range man.Manifest.Documents {
		remote[doc.Name] = struct {
			Revision int64
			SHA256   string
		}{doc.Revision, doc.SHA256}
	}
	state := s.loadState()
	result := CloudSyncResult{OK: true}
	force := strategy == "local"
	for _, name := range syncDocumentOrder {
		raw := local[name]
		server, exists := remote[name]
		last := state.Documents[name]
		localHash := hashJSON(raw)
		action := decideSync(localHash, last.SHA256, server.SHA256, last.Revision, server.Revision, exists, empty[name])
		if exists && last.Revision == server.Revision && last.SHA256 == localHash {
			action = syncNone
		}
		if action == syncDownload && !force {
			continue
		}
		if action == syncNone {
			if exists {
				state.Documents[name] = cloudDocSyncState{Revision: server.Revision, SHA256: server.SHA256}
			}
			continue
		}
		if action == syncConflict && !force {
			result.Conflicts = append(result.Conflicts, name)
			continue
		}
		base := int64(0)
		if exists {
			base = server.Revision
		}
		rev, _, putErr := s.putDocument(name, base, raw)
		if putErr != nil {
			if errors.Is(putErr, errCloudConflict) && !force {
				result.Conflicts = append(result.Conflicts, name)
				continue
			}
			s.rememberError(putErr)
			return CloudSyncResult{}, putErr
		}
		state.Documents[name] = cloudDocSyncState{Revision: rev, SHA256: localHash}
		result.Uploaded++
	}
	if len(result.Conflicts) > 0 {
		result.OK = false
		result.Message = "云端和本机都改过同一份数据，请选择保留哪一边。"
		s.saveState(state)
		return result, nil
	}
	state.LastSyncAt = time.Now().Format(time.RFC3339)
	state.LastError = ""
	s.saveState(state)
	result.LastSyncAt = state.LastSyncAt
	result.Message = fmt.Sprintf("已上传 %d 项到云端。", result.Uploaded)
	if s.bus != nil {
		s.bus.Emit("cloud:synced", result)
	}
	return result, nil
}

// Pull downloads cloud documents. strategy "remote" replaces local conflicts with the cloud copy.
func (s *CloudService) Pull(strategy string) (CloudSyncResult, error) {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	if err := s.requireAccount(); err != nil {
		return CloudSyncResult{}, err
	}
	local, empty, err := s.readLocal()
	if err != nil {
		return CloudSyncResult{}, err
	}
	snap, err := s.fetchSnapshot()
	if err != nil {
		s.rememberError(err)
		return CloudSyncResult{}, err
	}
	state := s.loadState()
	result := CloudSyncResult{OK: true}
	force := strategy == "remote"
	applied := false
	appliedDocs := make(map[string]bool)
	for _, doc := range snap.Manifest.Documents {
		raw := local[doc.Name]
		last := state.Documents[doc.Name]
		localHash := hashJSON(raw)
		action := decideSync(localHash, last.SHA256, doc.SHA256, last.Revision, doc.Revision, true, empty[doc.Name])
		if last.Revision == doc.Revision && last.SHA256 == localHash {
			action = syncNone
		}
		if action == syncNone || action == syncUpload {
			if action == syncNone {
				state.Documents[doc.Name] = cloudDocSyncState{Revision: doc.Revision, SHA256: doc.SHA256}
			}
			continue
		}
		if action == syncConflict && !force {
			result.Conflicts = append(result.Conflicts, doc.Name)
			continue
		}
		if err := s.applyDocument(doc.Name, doc.Content); err != nil {
			s.rememberError(err)
			return CloudSyncResult{}, err
		}
		state.Documents[doc.Name] = cloudDocSyncState{Revision: doc.Revision, SHA256: hashJSON(doc.Content)}
		appliedDocs[doc.Name] = true
		result.Downloaded++
		applied = true
	}
	if len(result.Conflicts) > 0 {
		result.OK = false
		result.Message = "云端和本机都改过同一份数据，请选择保留哪一边。"
		s.saveState(state)
		return result, nil
	}
	if applied {
		if err := s.reloadRuntime(); err != nil {
			s.rememberError(err)
			return CloudSyncResult{}, err
		}
		if localAfter, _, readErr := s.readLocal(); readErr == nil {
			for _, name := range syncDocumentOrder {
				if !appliedDocs[name] {
					continue
				}
				prev := state.Documents[name]
				if prev.Revision == 0 {
					continue
				}
				prev.SHA256 = hashJSON(localAfter[name])
				state.Documents[name] = prev
			}
		}
	}
	state.LastSyncAt = time.Now().Format(time.RFC3339)
	state.LastError = ""
	s.saveState(state)
	result.LastSyncAt = state.LastSyncAt
	result.Message = fmt.Sprintf("已从云端恢复 %d 项。", result.Downloaded)
	if s.bus != nil {
		s.bus.Emit("cloud:synced", result)
	}
	return result, nil
}

// CheckUpdate asks the release feed whether a newer desktop build exists.
func (s *CloudService) CheckUpdate() UpdateInfo {
	current := version.Version
	channel := "stable"
	if s.settings != nil {
		channel = strings.TrimSpace(s.settings.GetPrefs().UpdateChannel)
	}
	if channel == "" {
		channel = "all"
	}
	queryChannel := "stable"
	if channel == "all" {
		queryChannel = "all"
	}
	endpoint := fmt.Sprintf("%s/v1/releases/latest?channel=%s&platform=%s&arch=%s&current=%s",
		s.origin, url.QueryEscape(queryChannel), url.QueryEscape(runtime.GOOS), url.QueryEscape(runtime.GOARCH), url.QueryEscape(current))
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		info := UpdateInfo{Current: current, Message: "检查更新失败：" + err.Error(), Error: true}
		s.applyCheckResult(info, false)
		return info
	}
	resp, err := s.http.Do(req)
	if err != nil {
		info := UpdateInfo{Current: current, Message: "无法连接更新服务。当前版本 " + current + "。", Error: true}
		s.applyCheckResult(info, false)
		return info
	}
	defer resp.Body.Close()
	var payload struct {
		Latest          string `json:"latest"`
		Download        string `json:"download"`
		SHA256          string `json:"sha256"`
		Signature       string `json:"signature"`
		SignatureKid    string `json:"signatureKid"`
		Platform        string `json:"platform"`
		Arch            string `json:"arch"`
		UpdateAvailable bool   `json:"updateAvailable"`
		Message         string `json:"message"`
		Notes           string `json:"notes"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&payload); err != nil || resp.StatusCode != http.StatusOK {
		info := UpdateInfo{Current: current, Message: "更新服务返回异常。当前版本 " + current + "。", Error: true}
		s.applyCheckResult(info, false)
		return info
	}
	info := UpdateInfo{
		Current:         current,
		Latest:          payload.Latest,
		Download:        payload.Download,
		SHA256:          payload.SHA256,
		Signature:       payload.Signature,
		SignatureKid:    payload.SignatureKid,
		Platform:        payload.Platform,
		Arch:            payload.Arch,
		Notes:           payload.Notes,
		UpdateAvailable: payload.UpdateAvailable,
	}
	switch {
	case payload.UpdateAvailable && payload.Latest != "":
		info.Message = "发现新版本 " + payload.Latest + "。当前版本 " + current + "。"
	case payload.Message != "":
		info.Message = payload.Message + " 当前版本 " + current + "。"
	default:
		info.Message = "当前已是最新版本 " + current + "。"
	}
	s.applyCheckResult(info, false)
	if info.UpdateAvailable && s.bus != nil {
		s.bus.Emit("update:available", info)
	}
	return info
}

// ReportClientError uploads a frontend crash when the crash-log preference is on.
func (s *CloudService) ReportClientError(message, stack string) {
	if !s.prefEnabled(true, func(p model.AppPrefs) *bool { return p.UploadCrashLog }) {
		return
	}
	s.postTelemetry("/v1/telemetry/crash", map[string]any{
		"source":  "frontend",
		"message": trimRunes(message, 2000),
		"stack":   trimRunes(stack, 8000),
		"version": version.Version,
		"os":      runtime.GOOS,
		"arch":    runtime.GOARCH,
	})
}

// RecordCrash writes a pending crash report for the next launch.
func RecordCrash(dataDir, message, stack string) {
	if dataDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return
		}
		dataDir = filepath.Join(home, ".askable")
	}
	_ = os.MkdirAll(dataDir, 0o755)
	payload, _ := json.Marshal(map[string]any{
		"source":  "desktop",
		"message": message,
		"stack":   stack,
		"version": version.Version,
		"at":      time.Now().UTC().Format(time.RFC3339),
	})
	_ = os.WriteFile(filepath.Join(dataDir, "crash-pending.json"), payload, 0o600)
}

// StartupReport uploads a pending crash and a launch event, syncs server time, reconciles MCP quota, then checks for updates.
func (s *CloudService) StartupReport() {
	s.syncServerClock()
	if s.RemoteQuotaEnabled() {
		s.reconcileRemoteMCPQuota()
	}
	s.flushPendingCrash()
	if s.prefEnabled(true, func(p model.AppPrefs) *bool { return p.UploadUsageStats }) {
		plan := s.planName()
		s.postTelemetry("/v1/telemetry/usage", map[string]any{
			"event":   "app_start",
			"version": version.Version,
			"os":      runtime.GOOS,
			"arch":    runtime.GOARCH,
			"plan":    plan,
		})
	}
	s.startUpdateLoop()
}

func (s *CloudService) syncServerClock() {
	if s.entitlement == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.origin+"/v1/time", nil)
	if err != nil {
		return
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return
	}
	var payload struct {
		Unix int64 `json:"unix"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16<<10)).Decode(&payload); err != nil || payload.Unix <= 0 {
		return
	}
	s.entitlement.Verifier().ObserveServerTime(payload.Unix)
}

// RemoteQuotaEnabled reports whether server-authoritative MCP quota checking is enabled.
func (s *CloudService) RemoteQuotaEnabled() bool {
	if s == nil || s.entitlement == nil || s.entitlement.Plan() == "ultra" {
		return false
	}
	return s.origin != "" && !strings.HasPrefix(s.origin, "http://127.0.0.1:0")
}

// ConsumeRemoteMCPQuota checks the server-authoritative daily MCP quota (best-effort online; returns error only on 429).
// It reports local usage so offline calls are folded into the server counter via max(serverUsed+1, clientUsed).
func (s *CloudService) ConsumeRemoteMCPQuota() error {
	if s.planName() == "ultra" {
		return nil
	}
	localDay, localUsed, _ := "", 0, 0
	if s.entitlement != nil {
		localDay, localUsed, _ = s.entitlement.MCPQuotaSnapshot()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	bodyBytes, _ := json.Marshal(map[string]any{
		"day":        localDay,
		"clientUsed": localUsed,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.origin+"/v1/mcp/consume", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Askable-Device-ID", entitlement.DeviceID())
	if s.auth != nil {
		if token := s.auth.AccessToken(); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusTooManyRequests {
		var payload struct {
			Day   string `json:"day"`
			Used  int    `json:"used"`
			Limit int    `json:"limit"`
		}
		_ = json.NewDecoder(io.LimitReader(resp.Body, 4<<10)).Decode(&payload)
		if s.entitlement != nil && payload.Day != "" && payload.Used >= 0 {
			s.entitlement.ReconcileMCPQuota(payload.Day, payload.Used)
		}
		if resp.StatusCode == http.StatusTooManyRequests {
			return fmt.Errorf("ERR_QUOTA_EXCEEDED:mcp.daily:%d", payload.Limit)
		}
	}
	return nil
}

// ReconcileMCPQuotaAsync triggers a best-effort background quota reconciliation (e.g. after token refresh).
func (s *CloudService) ReconcileMCPQuotaAsync() {
	if s == nil || !s.RemoteQuotaEnabled() {
		return
	}
	go s.reconcileRemoteMCPQuota()
}

// reconcileRemoteMCPQuota exchanges today's usage with askable-service via max(serverUsed, clientUsed)
// without consuming an extra call. Best-effort only (safe when offline).
func (s *CloudService) reconcileRemoteMCPQuota() {
	if s.entitlement == nil || s.planName() == "ultra" {
		return
	}
	localDay, localUsed, _ := s.entitlement.MCPQuotaSnapshot()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	bodyBytes, _ := json.Marshal(map[string]any{
		"day":        localDay,
		"clientUsed": localUsed,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.origin+"/v1/mcp/reconcile", bytes.NewReader(bodyBytes))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Askable-Device-ID", entitlement.DeviceID())
	if s.auth != nil {
		if token := s.auth.AccessToken(); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return
	}
	var payload struct {
		Day  string `json:"day"`
		Used int    `json:"used"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<10)).Decode(&payload); err != nil {
		return
	}
	if payload.Day != "" && payload.Used >= 0 {
		s.entitlement.ReconcileMCPQuota(payload.Day, payload.Used)
	}
}

func (s *CloudService) flushPendingCrash() {
	if s.store == nil {
		return
	}
	path := filepath.Join(s.store.DataDir(), "crash-pending.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		return
	}
	if s.prefEnabled(true, func(p model.AppPrefs) *bool { return p.UploadCrashLog }) {
		var payload map[string]any
		if json.Unmarshal(raw, &payload) == nil {
			s.postTelemetry("/v1/telemetry/crash", payload)
		}
	}
	_ = os.Remove(path)
}

func (s *CloudService) requireAccount() error {
	if s.auth == nil || s.auth.AccessToken() == "" {
		return fmt.Errorf("请先登录后再同步")
	}
	plan := s.planName()
	if plan != "pro" && plan != "ultra" {
		return fmt.Errorf("ERR_PLAN_REQUIRED:pro:cloud.sync")
	}
	return nil
}

func (s *CloudService) planName() string {
	if s.entitlement == nil {
		return "free"
	}
	return string(s.entitlement.Plan())
}

func (s *CloudService) prefEnabled(def bool, pick func(model.AppPrefs) *bool) bool {
	if s.settings == nil {
		return def
	}
	flag := pick(s.settings.GetPrefs())
	if flag == nil {
		return def
	}
	return *flag
}

func (s *CloudService) readLocal() (map[string]json.RawMessage, map[string]bool, error) {
	out := map[string]json.RawMessage{}
	empty := map[string]bool{}
	envs, err := s.store.LoadEnvironments()
	if err != nil {
		return nil, nil, err
	}
	collections, err := s.store.LoadCollections()
	if err != nil {
		return nil, nil, err
	}
	folders, err := s.store.LoadCollectionFolders()
	if err != nil {
		return nil, nil, err
	}
	metas, err := s.store.LoadCollectionMetas()
	if err != nil {
		return nil, nil, err
	}
	specFolders, err := s.store.LoadSpecFolders()
	if err != nil {
		return nil, nil, err
	}
	specs, err := s.store.LoadSpecs()
	if err != nil {
		return nil, nil, err
	}
	rewrites, err := s.store.LoadRewriteConfig()
	if err != nil {
		return nil, nil, err
	}
	scripts, err := s.store.LoadScriptRules()
	if err != nil {
		return nil, nil, err
	}
	interception, err := s.store.LoadInterceptionConfig()
	if err != nil {
		return nil, nil, err
	}
	values := map[string]any{
		"environments":       envs,
		"collections":        collections,
		"collection_folders": folders,
		"collection_meta":    metas,
		"spec_folders":       specFolders,
		"specs":              specs,
		"rewrites":           rewrites,
		"scripts":            scripts,
		"interception":       interception,
	}
	files := map[string]string{
		"environments":       "environments.json",
		"collections":        "collections.json",
		"collection_folders": "collection_folders.json",
		"collection_meta":    "collection_meta.json",
		"spec_folders":       "spec_folders.json",
		"specs":              "specs.json",
		"rewrites":           "rewrites.json",
		"scripts":            "scripts.json",
		"interception":       "interception.json",
	}
	for _, name := range syncDocumentOrder {
		raw, err := marshalSync(values[name])
		if err != nil {
			return nil, nil, err
		}
		out[name] = raw
		_, statErr := os.Stat(filepath.Join(s.store.DataDir(), files[name]))
		empty[name] = os.IsNotExist(statErr)
	}
	return out, empty, nil
}

func (s *CloudService) applyDocument(name string, raw json.RawMessage) error {
	switch name {
	case "environments":
		var items []model.Environment
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveEnvironments(items)
	case "collections":
		var items []model.SavedRequest
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveCollections(items)
	case "collection_folders":
		var items []string
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveCollectionFolders(items)
	case "collection_meta":
		var items map[string]model.CollectionMeta
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveCollectionMetas(items)
	case "spec_folders":
		var items []string
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveSpecFolders(items)
	case "specs":
		var items []model.SavedSpecFile
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveSpecs(items)
	case "rewrites":
		var cfg model.RewriteConfig
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return err
		}
		return s.store.SaveRewriteConfig(cfg)
	case "scripts":
		var items []model.ScriptRule
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		return s.store.SaveScriptRules(items)
	case "interception":
		var cfg model.InterceptionConfig
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return err
		}
		return s.store.SaveInterceptionConfig(cfg)
	default:
		return fmt.Errorf("unknown document %s", name)
	}
}

func (s *CloudService) reloadRuntime() error {
	if s.rewrite != nil {
		if err := s.rewrite.ReloadFromStore(); err != nil {
			return err
		}
	}
	if s.proxy != nil {
		cfg, err := s.store.LoadInterceptionConfig()
		if err != nil {
			return err
		}
		s.proxy.Interception().SetConfig(cfg)
	}
	if s.scripts != nil {
		if err := s.scripts.ReloadFromStore(); err != nil {
			return err
		}
	}
	return nil
}

func (s *CloudService) fetchManifest() (remoteManifest, error) {
	var man remoteManifest
	err := s.doJSON(http.MethodGet, "/v1/sync/manifest", nil, &man)
	return man, err
}

func (s *CloudService) fetchSnapshot() (remoteSnapshot, error) {
	var snap remoteSnapshot
	err := s.doJSON(http.MethodGet, "/v1/sync/snapshot", nil, &snap)
	return snap, err
}

func (s *CloudService) putDocument(name string, base int64, content json.RawMessage) (int64, string, error) {
	body := map[string]any{
		"baseRevision": base,
		"deviceId":     entitlement.DeviceID(),
		"content":      content,
	}
	var resp struct {
		Document struct {
			Revision int64  `json:"revision"`
			SHA256   string `json:"sha256"`
		} `json:"document"`
		Error string `json:"error"`
	}
	err := s.doJSON(http.MethodPut, "/v1/sync/documents/"+url.PathEscape(name), body, &resp)
	if err != nil {
		return 0, "", err
	}
	return resp.Document.Revision, resp.Document.SHA256, nil
}

func (s *CloudService) doJSON(method, path string, body any, dest any) error {
	return s.doJSONWithRetry(method, path, body, dest, true)
}

func (s *CloudService) doJSONWithRetry(method, path string, body any, dest any, allowRefresh bool) error {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, s.origin+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if s.auth != nil {
		if token := s.auth.AccessToken(); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return fmt.Errorf("无法连接 Askable 服务")
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized && allowRefresh && s.auth != nil {
		if _, refreshErr := s.auth.RefreshUserInfo(); refreshErr == nil {
			return s.doJSONWithRetry(method, path, body, dest, false)
		} else if errors.Is(refreshErr, errUserInfoUnauthorized) || strings.Contains(refreshErr.Error(), "invalid_grant") {
			return fmt.Errorf("登录已过期，请重新登录")
		} else {
			return fmt.Errorf("刷新登录状态失败：%w", refreshErr)
		}
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode == http.StatusForbidden {
		var payload struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &payload)
		if payload.Error != "" {
			return fmt.Errorf("%s", payload.Error)
		}
	}
	if resp.StatusCode == http.StatusConflict {
		return errCloudConflict
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var payload struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &payload)
		if payload.Error != "" {
			return fmt.Errorf("%s", payload.Error)
		}
		return fmt.Errorf("Askable 服务 HTTP %d", resp.StatusCode)
	}
	if dest == nil {
		return nil
	}
	return json.Unmarshal(raw, dest)
}

func (s *CloudService) postTelemetry(path string, payload map[string]any) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.origin+path, bytes.NewReader(raw))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	if s.auth != nil {
		if token := s.auth.AccessToken(); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return
	}
	_ = resp.Body.Close()
}

func (s *CloudService) statePath() string {
	return filepath.Join(s.store.DataDir(), "cloud_sync.json")
}

func (s *CloudService) loadState() cloudSyncState {
	s.mu.Lock()
	defer s.mu.Unlock()
	state := cloudSyncState{Documents: map[string]cloudDocSyncState{}}
	raw, err := os.ReadFile(s.statePath())
	if err != nil {
		return state
	}
	_ = json.Unmarshal(raw, &state)
	if state.Documents == nil {
		state.Documents = map[string]cloudDocSyncState{}
	}
	subject := s.subject()
	if subject != "" && state.Subject != "" && state.Subject != subject {
		return cloudSyncState{Subject: subject, Documents: map[string]cloudDocSyncState{}}
	}
	return state
}

func (s *CloudService) saveState(state cloudSyncState) {
	s.mu.Lock()
	defer s.mu.Unlock()
	state.Subject = s.subject()
	raw, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return
	}
	path := s.statePath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".cloud_sync.tmp-*")
	if err != nil {
		return
	}
	tmp := f.Name()
	_ = f.Chmod(0o600)
	if _, err := f.Write(raw); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return
	}
	_ = f.Sync()
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
	}
}

func (s *CloudService) rememberError(err error) {
	if err == nil {
		return
	}
	state := s.loadState()
	state.LastError = err.Error()
	s.saveState(state)
}

func (s *CloudService) subject() string {
	if s.auth == nil {
		return ""
	}
	user := s.auth.GetState().User
	if user == nil {
		return ""
	}
	return user.Subject
}

func trimRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}
