import { Browser, Call, Clipboard, Events } from '@wailsio/runtime';
import {
  CaptureService,
  ProxyService,
  RestService,
  RewriteService,
  SettingsService,
} from '../bindings/github.com/askable/askable/app/service/index.js';
import type {
  AndroidCertStatus,
  AndroidDevice,
  AndroidUserCertInstall,
  AppPrefs,
  BreakpointHit,
  BreakpointResolution,
  CAExport,
  CAStatus,
  DebugSessionMeta,
  DebugSessionPayload,
  Environment,
  FilterQuery,
  InterceptionConfig,
  ParkedSessionResult,
  ProxyCommand,
  ProxyStatus,
  RecentFile,
  ReportServerStatus,
  RestHTTPInput,
  RestHTTPOutput,
  RewriteConfig,
  RewriteFolder,
  RewriteRule,
  CollectionMeta,
  RestHistoryEntry,
  SavedRequest,
  SavedSpecFile,
  ScriptDryRunResult,
  ScriptEnvironment,
  ScriptRule,
  ScriptStoreEntry,
  ToolboxResult,
  IPLookupResult,
  AuthState,
  BillingDeviceSeat,
  BillingOrder,
  BillingPlan,
  BillingTrialStatus,
  EntitlementSnapshot,
  TrafficQueryResult,
  TrafficRecord,
  TrafficSummary,
} from '../types/models';

const isWailsEnv = (): boolean =>
  typeof window !== 'undefined' && Boolean((window as unknown as { _wails?: unknown })._wails || (window as unknown as { wails?: unknown }).wails);

export const api = {
  // Proxy
  async getProxyStatus(): Promise<ProxyStatus> {
    if (!isWailsEnv()) {
      return {
        running: false,
        host: '127.0.0.1',
        port: 9000,
        listenAddr: '127.0.0.1:9000',
        overrideSystemProxy: false,
        recording: true,
        rewriteEnabled: true,
        caTrusted: false,
        caPath: '~/.askable/ca/askable-ca.crt',
        caMessage: 'Browser preview mode',
      };
    }
    return (await ProxyService.GetStatus()) as unknown as ProxyStatus;
  },
  async startProxy(): Promise<ProxyStatus> {
    return (await ProxyService.Start()) as unknown as ProxyStatus;
  },
  async stopProxy(): Promise<ProxyStatus> {
    return (await ProxyService.Stop()) as unknown as ProxyStatus;
  },
  async setProxyPort(port: number): Promise<ProxyStatus> {
    return (await ProxyService.SetPort(port)) as unknown as ProxyStatus;
  },
  async setSystemProxy(enabled: boolean): Promise<ProxyStatus> {
    return (await ProxyService.SetOverrideSystemProxy(enabled)) as unknown as ProxyStatus;
  },
  async getCAInfo(): Promise<CAStatus> {
    return (await ProxyService.GetCAInfo()) as unknown as CAStatus;
  },
  async installCA(): Promise<CAStatus> {
    return (await ProxyService.InstallCA()) as unknown as CAStatus;
  },
  async listLocalIPs(): Promise<string[]> {
    if (!isWailsEnv()) return ['127.0.0.1'];
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.ListLocalIPs')) as string[];
  },
  async setDisplayHost(host: string): Promise<ProxyStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetDisplayHost', host)) as ProxyStatus;
  },
  async getInterceptionConfig(): Promise<InterceptionConfig> {
    if (!isWailsEnv()) {
      return {
        sslProxyingEnabled: true,
        sslProxyActiveId: 'ssl_bypass_apple',
        sslProxyProfiles: [],
        turboMode: false,
        incognitoMode: false,
        throttling: { enabled: false, latencyMs: 0, downloadKbps: 0, uploadKbps: 0 },
        gatewayEnabled: false,
        gatewayRules: [],
        mirrorEnabled: false,
        mirrorRules: [],
        breakpointEnabled: false,
        breakpointRules: [],
      };
    }
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.GetInterceptionConfig')) as InterceptionConfig;
  },
  async setInterceptionConfig(cfg: InterceptionConfig): Promise<InterceptionConfig> {
    if (!isWailsEnv()) return cfg;
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetInterceptionConfig', cfg)) as InterceptionConfig;
  },
  async listPendingBreakpoints(): Promise<BreakpointHit[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.ListPendingBreakpoints')) as BreakpointHit[];
  },
  async resolveBreakpoint(res: BreakpointResolution): Promise<boolean> {
    if (!isWailsEnv()) return true;
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.ResolveBreakpoint', res)) as boolean;
  },
  async setSecondaryProxy(rawURL: string): Promise<ProxyStatus> {
    if (!isWailsEnv()) return await this.getProxyStatus();
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetSecondaryProxy', rawURL)) as ProxyStatus;
  },
  async getSecondaryProxyRules(): Promise<import('../types/models').SecondaryProxyRule[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.ProxyService.GetSecondaryProxyRules')) as import('../types/models').SecondaryProxyRule[]) ?? [];
  },
  async setSecondaryProxyRules(rules: import('../types/models').SecondaryProxyRule[]): Promise<import('../types/models').SecondaryProxyRule[]> {
    if (!isWailsEnv()) return rules;
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetSecondaryProxyRules', rules)) as import('../types/models').SecondaryProxyRule[];
  },
  async getReverseProxies(): Promise<import('../types/models').ReverseProxyRule[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.ProxyService.GetReverseProxies')) as import('../types/models').ReverseProxyRule[]) ?? [];
  },
  async setReverseProxyEnabled(enabled: boolean): Promise<import('../types/models').ReverseProxyStatus[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetReverseProxyEnabled', enabled)) as import('../types/models').ReverseProxyStatus[];
  },
  async saveReverseProxy(rule: import('../types/models').ReverseProxyRule): Promise<import('../types/models').ReverseProxyRule[]> {
    if (!isWailsEnv()) return [rule];
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SaveReverseProxy', rule)) as import('../types/models').ReverseProxyRule[];
  },
  async deleteReverseProxy(id: string): Promise<import('../types/models').ReverseProxyRule[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.DeleteReverseProxy', id)) as import('../types/models').ReverseProxyRule[];
  },
  async listReverseProxyStatus(): Promise<import('../types/models').ReverseProxyStatus[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.ProxyService.ListReverseProxyStatus')) as import('../types/models').ReverseProxyStatus[]) ?? [];
  },
  async listDevices(): Promise<import('../types/models').DevicePeer[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.DeviceService.ListDevices')) as import('../types/models').DevicePeer[]) ?? [];
  },
  async setDeviceDiscovery(enabled: boolean): Promise<AppPrefs> {
    if (!isWailsEnv()) return await this.getPrefs();
    return (await Call.ByName('github.com/askable/askable/app/service.DeviceService.SetDiscovery', enabled)) as AppPrefs;
  },
  async setDeviceCollab(enabled: boolean): Promise<AppPrefs> {
    if (!isWailsEnv()) return await this.getPrefs();
    return (await Call.ByName('github.com/askable/askable/app/service.DeviceService.SetCollab', enabled)) as AppPrefs;
  },
  async connectDevice(id: string, token: string): Promise<import('../types/models').DevicePeer[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.DeviceService.Connect', id, token)) as import('../types/models').DevicePeer[];
  },
  async disconnectDevice(id: string): Promise<import('../types/models').DevicePeer[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.DeviceService.Disconnect', id)) as import('../types/models').DevicePeer[];
  },
  async listMcpClients(): Promise<import('../types/models').MCPClientInfo[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.MCPService.ListClients')) as import('../types/models').MCPClientInfo[]) ?? [];
  },
  async disconnectMcpClient(id: string): Promise<import('../types/models').MCPClientInfo[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.MCPService.DisconnectClient', id)) as import('../types/models').MCPClientInfo[];
  },
  async getMcpAccess(): Promise<import('../types/models').MCPAccess> {
    if (!isWailsEnv()) return { running: false, url: '', token: '' };
    return (await Call.ByName('github.com/askable/askable/app/service.MCPService.GetAccess')) as import('../types/models').MCPAccess;
  },
  async listReports(): Promise<import('../types/models').ReportEntry[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.ReportService.ListReports')) as import('../types/models').ReportEntry[]) ?? [];
  },
  async clearReports(): Promise<import('../types/models').ReportEntry[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.ClearReports')) as import('../types/models').ReportEntry[];
  },
  async checkUpdate(): Promise<{ current: string; latest?: string; download: string; message: string; updateAvailable?: boolean; sha256?: string; signature?: string; signatureKid?: string; platform?: string; arch?: string; notes?: string; error?: boolean }> {
    if (!isWailsEnv()) return { current: '1.0.0', download: '', message: '当前版本 1.0.0', updateAvailable: false };
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.CheckUpdate')) as { current: string; latest?: string; download: string; message: string; updateAvailable?: boolean; sha256?: string; signature?: string; signatureKid?: string; platform?: string; arch?: string; notes?: string; error?: boolean };
  },
  async getUpdateStatus(): Promise<import('../types/models').UpdateStatus> {
    if (!isWailsEnv()) return { phase: 'idle', current: '1.0.0', percent: 0, message: '', canInstall: false, prompt: false };
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.GetUpdateStatus')) as import('../types/models').UpdateStatus;
  },
  async downloadUpdate(): Promise<import('../types/models').UpdateStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.DownloadUpdate')) as import('../types/models').UpdateStatus;
  },
  async installUpdate(): Promise<import('../types/models').UpdateStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.InstallUpdate')) as import('../types/models').UpdateStatus;
  },
  async dismissUpdatePrompt(): Promise<import('../types/models').UpdateStatus> {
    if (!isWailsEnv()) return { phase: 'idle', current: '1.0.0', percent: 0, message: '', canInstall: false, prompt: false };
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.DismissUpdatePrompt')) as import('../types/models').UpdateStatus;
  },
  async getAppInfo(): Promise<{ version: string; build: string; arch: string; os: string }> {
    if (!isWailsEnv()) return { version: '1.0.0', build: '1', arch: 'arm64', os: 'darwin' };
    return (await Call.ByName('github.com/askable/askable/app/service.CloudService.AppInfo')) as { version: string; build: string; arch: string; os: string };
  },
  async getCloudSyncStatus(): Promise<{ signedIn: boolean; plan: string; origin: string; lastSyncAt?: string; lastError?: string; bytes: number; quotaBytes: number }> {
    if (!isWailsEnv()) return { signedIn: false, plan: 'free', origin: '', bytes: 0, quotaBytes: 0 };
    return (await Call.ByName('github.com/askable/askable/app/service.CloudService.Status')) as { signedIn: boolean; plan: string; origin: string; lastSyncAt?: string; lastError?: string; bytes: number; quotaBytes: number };
  },
  async pushCloudSync(strategy = ''): Promise<{ ok: boolean; message: string; conflicts?: string[]; uploaded: number; downloaded: number; lastSyncAt?: string }> {
    return (await Call.ByName('github.com/askable/askable/app/service.CloudService.Push', strategy)) as { ok: boolean; message: string; conflicts?: string[]; uploaded: number; downloaded: number; lastSyncAt?: string };
  },
  async pullCloudSync(strategy = ''): Promise<{ ok: boolean; message: string; conflicts?: string[]; uploaded: number; downloaded: number; lastSyncAt?: string }> {
    return (await Call.ByName('github.com/askable/askable/app/service.CloudService.Pull', strategy)) as { ok: boolean; message: string; conflicts?: string[]; uploaded: number; downloaded: number; lastSyncAt?: string };
  },
  async reportClientError(message: string, stack: string): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.CloudService.ReportClientError', message, stack);
  },
  async setSSLBypassHosts(hosts: string[]): Promise<ProxyStatus> {
    if (!isWailsEnv()) return await this.getProxyStatus();
    return (await Call.ByName('github.com/askable/askable/app/service.ProxyService.SetSSLBypassHosts', hosts)) as ProxyStatus;
  },

  // Capture & Workbench
  async queryTraffic(query: FilterQuery): Promise<TrafficQueryResult> {
    if (!isWailsEnv()) {
      return {
        items: [],
        totalCount: 0,
        filteredCount: 0,
        workbench: {
          bookmarks: [{ id: 'pinned', name: '我的书签', count: 0, isDefault: true, items: [] }],
          devices: [],
          applications: [],
          domains: [],
          deviceApps: {},
          appHosts: {},
          totalCount: 0,
          filteredCount: 0,
        },
      };
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.QueryTraffic',
      query
    )) as unknown as TrafficQueryResult;
  },
  async getRecordDetail(id: string): Promise<TrafficRecord | null> {
    return (await CaptureService.GetRecordDetail(id)) as unknown as TrafficRecord | null;
  },
  async clearTraffic(): Promise<void> {
    await CaptureService.ClearTraffic();
  },
  async clearDomain(hostOrPath: string): Promise<void> {
    await CaptureService.ClearDomain(hostOrPath);
  },
  async setRecording(enabled: boolean): Promise<boolean> {
    return await CaptureService.SetRecording(enabled);
  },
  async toggleBookmark(id: string, bookmarked: boolean, color = ''): Promise<void> {
    await CaptureService.ToggleBookmark(id, bookmarked, color);
  },
  async addBookmark(folderId: string, host: string, path = ''): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.AddBookmark',
      folderId || 'pinned',
      host,
      path || ''
    );
  },
  async createBookmarkFolder(name: string): Promise<{ folders: Array<{ id: string; name: string }> }> {
    return await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.CreateBookmarkFolder',
      name
    );
  },
  async addBookmarkHost(folderId: string, host: string): Promise<void> {
    await this.addBookmark(folderId, host, '');
  },
  async removeBookmark(folderId: string, host: string, path = ''): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.RemoveBookmark',
      folderId || '',
      host,
      path || ''
    );
  },
  async removeBookmarkHost(folderId: string, host: string): Promise<void> {
    await this.removeBookmark(folderId, host, '');
  },
  async renameBookmarkItem(itemId: string, host: string): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.RenameBookmarkItem',
      itemId,
      host
    );
  },
  async deleteBookmarkItem(itemId: string): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.DeleteBookmarkItem',
      itemId
    );
  },
  async clearBookmarkFolder(folderId: string): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.ClearBookmarkFolder',
      folderId || 'pinned'
    );
  },
  async generateCURL(id: string): Promise<string> {
    return await CaptureService.GenerateCURL(id);
  },
  async replayRecord(id: string): Promise<void> {
    await CaptureService.ReplayRecord(id);
  },
  async replayRecordOptions(
    id: string,
    proxyMode: 'system' | 'debug' | 'none',
    performanceMode: boolean
  ): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.ReplayRecordOptions',
      id,
      proxyMode,
      performanceMode
    );
  },
  async replayBatch(
    ids: string[],
    proxyMode: 'system' | 'debug' | 'none',
    performanceMode: boolean,
    times: number,
    delayMs: number,
    intervalMs: number
  ): Promise<void> {
    await Call.ByName(
      'github.com/askable/askable/app/service.CaptureService.ReplayBatch',
      ids,
      proxyMode,
      performanceMode,
      times,
      delayMs,
      intervalMs
    );
  },
  async checkCompareLimit(count: number): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.CheckCompareLimit', count);
  },
  async replayEdited(method: string, url: string, headers: { key: string; value: string; disabled?: boolean }[], body: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ReplayEdited', method, url, headers, body);
  },
  async deleteRecords(ids: string[]): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.DeleteRecords', ids);
  },
  async clearByApp(appKey: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ClearByApp', appKey);
  },
  async clearOthersByDomain(hostOrPath: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ClearOthersByDomain', hostOrPath);
  },
  async clearOthersByApp(appKey: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ClearOthersByApp', appKey);
  },
  async clearBookmarks(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ClearBookmarks');
  },
  async clearFavorites(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ClearFavorites');
  },
  async toggleFavorite(id: string, favorited: boolean): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.ToggleFavorite', id, favorited);
  },
  async setHighlight(ids: string[], color: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.SetHighlight', ids, color);
  },
  async setNote(id: string, note: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.CaptureService.SetNote', id, note);
  },
  async exportHAR(ids: string[]): Promise<string> {
    return (await Call.ByName('github.com/askable/askable/app/service.CaptureService.ExportHAR', ids)) as string;
  },

  // Rewrite
  async getRewriteConfig(): Promise<RewriteConfig> {
    if (!isWailsEnv()) {
      return { globalEnabled: true, folders: [], rules: [] };
    }
    return (await RewriteService.GetConfig()) as unknown as RewriteConfig;
  },
  async setRewriteGlobalEnabled(enabled: boolean): Promise<RewriteConfig> {
    return (await RewriteService.SetGlobalEnabled(enabled)) as unknown as RewriteConfig;
  },
  async saveRewriteRule(rule: RewriteRule): Promise<RewriteConfig> {
    return (await RewriteService.SaveRule(rule as any)) as unknown as RewriteConfig;
  },
  async deleteRewriteRule(ruleID: string): Promise<RewriteConfig> {
    return (await RewriteService.DeleteRule(ruleID)) as unknown as RewriteConfig;
  },
  async toggleRewriteRule(ruleID: string, enabled: boolean): Promise<RewriteConfig> {
    return (await RewriteService.ToggleRuleEnabled(ruleID, enabled)) as unknown as RewriteConfig;
  },
  async duplicateRewriteRule(ruleID: string): Promise<RewriteConfig> {
    return (await RewriteService.DuplicateRule(ruleID)) as unknown as RewriteConfig;
  },
  async saveRewriteFolder(folder: RewriteFolder): Promise<RewriteConfig> {
    return (await RewriteService.SaveFolder(folder as any)) as unknown as RewriteConfig;
  },
  async toggleRewriteFolder(folderID: string, enabled: boolean): Promise<RewriteConfig> {
    return (await RewriteService.ToggleFolderEnabled(folderID, enabled)) as unknown as RewriteConfig;
  },
  async deleteRewriteFolder(folderID: string): Promise<RewriteConfig> {
    return (await RewriteService.DeleteFolder(folderID)) as unknown as RewriteConfig;
  },
  async stageRewriteBodyFile(fileName: string, contentBase64: string): Promise<string> {
    if (!isWailsEnv()) return fileName;
    const path = await Call.ByName(
      'github.com/askable/askable/app/service.RewriteService.StageRewriteBodyFile',
      fileName,
      contentBase64,
    );
    return String(path || '').trim();
  },

  // Settings
  async getPrefs(): Promise<AppPrefs> {
    if (!isWailsEnv()) {
      return {
        proxyHost: '127.0.0.1',
        proxyPort: 9000,
        overrideSystemProxy: false,
        recording: true,
        rewriteEnabled: true,
        themeMode: 'dark',
        accentColor: '#E87D1E',
        splitDirection: 'vertical',
        workbenchVisible: true,
      };
    }
    return (await SettingsService.GetPrefs()) as unknown as AppPrefs;
  },
  async updatePrefs(prefs: AppPrefs): Promise<AppPrefs> {
    if (!isWailsEnv()) return prefs;
    return (await SettingsService.UpdatePrefs(prefs as any)) as unknown as AppPrefs;
  },
  async resetPrefs(): Promise<AppPrefs> {
    if (!isWailsEnv()) {
      return {
        proxyHost: '127.0.0.1',
        proxyPort: 9000,
        overrideSystemProxy: false,
        recording: true,
        rewriteEnabled: true,
        themeMode: 'dark',
        accentColor: '#EAB242',
        splitDirection: 'horizontal',
        workbenchVisible: true,
      };
    }
    return (await Call.ByName('github.com/askable/askable/app/service.SettingsService.ResetPrefs')) as AppPrefs;
  },
  async getLocalDeviceName(): Promise<string> {
    if (!isWailsEnv()) return 'mac@localhost';
    return (await Call.ByName('github.com/askable/askable/app/service.SettingsService.GetLocalDeviceName')) as string;
  },

  // REST
  async sendRestHTTP(input: RestHTTPInput): Promise<RestHTTPOutput> {
    return (await RestService.SendHTTP(input as any)) as unknown as RestHTTPOutput;
  },
  async cancelRestHTTP(streamId: string): Promise<void> {
    if (!isWailsEnv() || !streamId) return;
    await Call.ByName('github.com/askable/askable/app/service.RestService.CancelHTTP', streamId);
  },

  /** Managed WebSocket (Go) — handshake headers / proxy / SSL / ping. */
  async connectWS(input: {
    tabId: string;
    url: string;
    headers?: { key: string; value: string; disabled?: boolean }[];
    proxyMode?: string;
    sslVerify?: boolean;
    pingIntervalSec?: number;
    followDebug?: boolean;
    askableIdEnabled?: boolean;
  }): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) {
      return { ok: false, error: 'WebSocket 需要桌面运行时' };
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.ConnectWS',
      input,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async disconnectWS(tabId: string): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: true, state: 'closed' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.DisconnectWS',
      tabId,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async wsState(tabId: string): Promise<{ ok: boolean; state?: string }> {
    if (!isWailsEnv()) return { ok: true, state: 'closed' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.WSState',
      tabId,
    )) as { ok: boolean; state?: string };
  },
  /** Native file dialog for any file. Returns null outside Wails so caller can fall back to `<input type="file">`. */
  async pickFile(directory = ''): Promise<string | null> {
    if (!isWailsEnv()) return null;
    const path = await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.PickFile',
      directory,
    );
    return String(path || '').trim();
  },
  /** Native .proto file dialog. Empty string means cancelled. Outside the desktop app, asks for a path. */
  async pickProtoFile(directory = ''): Promise<string> {
    if (!isWailsEnv()) {
      return (window.prompt('选择 Proto 文件', directory) || '').trim();
    }
    const path = await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.PickProtoFile',
      directory,
    );
    return String(path || '').trim();
  },
  /** Native directory dialog for a Proto import path. Empty string means cancelled. */
  async pickDirectory(directory = ''): Promise<string> {
    if (!isWailsEnv()) {
      return (window.prompt('添加导入路径', directory) || '').trim();
    }
    const path = await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.PickDirectory',
      directory,
    );
    return String(path || '').trim();
  },
  /** Parse a local root .proto plus import directories into services. */
  async parseLocalProto(
    path: string,
    importPaths: string[],
  ): Promise<
    Array<{
      name: string;
      methods: Array<{ name: string; clientStreaming?: boolean; serverStreaming?: boolean }>;
    }>
  > {
    if (!isWailsEnv()) return [];
    const services = await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.ParseLocalProto',
      path,
      importPaths || [],
    );
    return (services || []) as Array<{
      name: string;
      methods: Array<{ name: string; clientStreaming?: boolean; serverStreaming?: boolean }>;
    }>;
  },
  /** gRPC Server Reflection: list services on the request URL. */
  async reflectGrpc(input: {
    url: string;
    proxyMode?: string;
    sslVerify?: boolean;
  }): Promise<{
    ok: boolean;
    services?: Array<{
      name: string;
      methods: Array<{ name: string; clientStreaming?: boolean; serverStreaming?: boolean }>;
    }>;
    error?: string;
  }> {
    if (!isWailsEnv()) return { ok: false, error: 'empty' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.ReflectGrpc',
      input,
    )) as {
      ok: boolean;
      services?: Array<{
        name: string;
        methods: Array<{ name: string; clientStreaming?: boolean; serverStreaming?: boolean }>;
      }>;
      error?: string;
    };
  },
  /** Invoke a gRPC method (unary or server-streaming batch). */
  async invokeGrpc(input: {
    url: string;
    method: string;
    body?: string;
    messages?: string[];
    headers?: Array<{ key: string; value: string; disabled?: boolean }>;
    proxyMode?: string;
    sslVerify?: boolean;
    followDebug?: boolean;
    bytesBase64?: boolean;
    protoSource?: string;
    protoPath?: string;
    importPaths?: string[];
    clientStreaming?: boolean;
    serverStreaming?: boolean;
    scriptEnabled?: boolean;
    script?: string;
  }): Promise<{
    ok: boolean;
    statusCode?: number;
    statusMessage?: string;
    messages?: string[];
    error?: string;
    scriptError?: string;
    scriptLogs?: Array<{ stage: string; level: string; message: string; timestampMs: number }>;
  }> {
    if (!isWailsEnv()) return { ok: false, error: 'gRPC 调用需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.InvokeGrpc',
      input,
    )) as {
      ok: boolean;
      statusCode?: number;
      statusMessage?: string;
      messages?: string[];
      error?: string;
      scriptError?: string;
      scriptLogs?: Array<{ stage: string; level: string; message: string; timestampMs: number }>;
    };
  },
  /** Build a JSON request skeleton for a gRPC method. */
  async buildGrpcExample(input: {
    method: string;
    protoSource?: string;
    protoPath?: string;
    importPaths?: string[];
    url?: string;
    proxyMode?: string;
    sslVerify?: boolean;
    bytesBase64?: boolean;
  }): Promise<{ ok: boolean; body?: string; error?: string }> {
    if (!isWailsEnv()) return { ok: false, error: '需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.BuildGrpcExample',
      input,
    )) as { ok: boolean; body?: string; error?: string };
  },
  /** Open interactive client/bidi gRPC stream. */
  async startGrpcStream(input: {
    tabId: string;
    url: string;
    method: string;
    headers?: Array<{ key: string; value: string; disabled?: boolean }>;
    proxyMode?: string;
    sslVerify?: boolean;
    followDebug?: boolean;
    bytesBase64?: boolean;
    protoSource?: string;
    protoPath?: string;
    importPaths?: string[];
    scriptEnabled?: boolean;
    script?: string;
    initialBody?: string;
  }): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: false, error: 'gRPC 流需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.StartGrpcStream',
      input,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async sendGrpcStream(input: {
    tabId: string;
    payload: string;
  }): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: false, error: 'gRPC 流需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.SendGrpcStream',
      input,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async halfCloseGrpcStream(tabId: string): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: false, error: 'gRPC 流需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.HalfCloseGrpcStream',
      tabId,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async stopGrpcStream(tabId: string): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: false, error: 'gRPC 流需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.StopGrpcStream',
      tabId,
    )) as { ok: boolean; error?: string; state?: string };
  },
  async sendWS(input: {
    tabId: string;
    dataType: string;
    payload: string;
  }): Promise<{ ok: boolean; error?: string; state?: string }> {
    if (!isWailsEnv()) return { ok: false, error: 'WebSocket 需要桌面运行时' };
    return (await Call.ByName(
      'github.com/askable/askable/app/service.RestService.SendWS',
      input,
    )) as { ok: boolean; error?: string; state?: string };
  },

  // External browser URL
  async openExternalURL(url: string): Promise<void> {
    if (isWailsEnv()) {
      await Browser.OpenURL(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  /** Write temp file and open with VS Code / Cursor / system editor. */
  async openInVSCode(content: string, fileName = 'script.py'): Promise<string> {
    if (!isWailsEnv()) {
      const { downloadText } = await import('../store/workspaceStore');
      downloadText(content, fileName, 'text/x-python');
      return fileName;
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.OpenInVSCode',
      content,
      fileName,
    )) as string;
  },

  /** Open traffic record in a native secondary window (not a web popup). */
  async openRecordWindow(id: string): Promise<void> {
    if (!isWailsEnv()) {
      window.open(`/?window=detail&id=${encodeURIComponent(id)}`, '_blank', 'noopener,noreferrer');
      return;
    }
    await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.OpenRecordWindow',
      id
    );
  },

  /** Reveal application path in Finder / Explorer. */
  async revealInFinder(path: string): Promise<void> {
    if (!isWailsEnv()) {
      throw new Error('应用目录仅在桌面端可用');
    }
    await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.RevealInFinder',
      path
    );
  },

  /** Native save dialog + write text file. Returns false if cancelled. */
  async savePDFFromHTML(defaultName: string, html: string): Promise<boolean> {
    if (!isWailsEnv()) {
      // Browser fallback: open printable HTML.
      const w = window.open('', '_blank');
      if (w) {
        w.document.write(html);
        w.document.close();
        w.focus();
        w.print();
      }
      return true;
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.SavePDFFromHTML',
      defaultName,
      html,
    )) as boolean;
  },

  async saveTextFile(defaultName: string, content: string): Promise<boolean> {
    if (!isWailsEnv()) {
      const { downloadText } = await import('../store/workspaceStore');
      downloadText(content, defaultName, 'text/plain');
      return true;
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.SaveTextFile',
      defaultName,
      content
    )) as boolean;
  },

  async getDownloadsDir(): Promise<string> {
    if (!isWailsEnv()) return '';
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.GetDownloadsDir'
    )) as string;
  },

  async writeFileInDir(dir: string, filename: string, content: string): Promise<string> {
    if (!isWailsEnv()) {
      const { downloadText } = await import('../store/workspaceStore');
      downloadText(content, filename, 'application/json');
      return filename;
    }
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.WriteFileInDir',
      dir,
      filename,
      content
    )) as string;
  },

  /** Write temp file and open native system share sheet (macOS Sharing Services). */
  async shareTextFile(
    defaultName: string,
    content: string,
    anchor?: { x: number; y: number; w: number; h: number }
  ): Promise<void> {
    if (!isWailsEnv()) {
      const { downloadText } = await import('../store/workspaceStore');
      downloadText(content, defaultName, 'application/json');
      return;
    }
    await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.ShareTextFile',
      defaultName,
      content,
      anchor?.x ?? 0,
      anchor?.y ?? 0,
      anchor?.w ?? 0,
      anchor?.h ?? 0
    );
  },

  /** Open official-style native QR window for a URL. */
  async openQrWindow(url: string): Promise<void> {
    if (!isWailsEnv()) {
      window.open(
        `/?window=qrcode&url=${encodeURIComponent(url)}`,
        '_blank',
        'noopener,noreferrer,width=600,height=500'
      );
      return;
    }
    await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.OpenQrWindow',
      url
    );
  },

  /** Open an independent native window for Settings. */
  async openSettingsWindow(): Promise<void> {
    if (!isWailsEnv()) {
      window.open('/?window=settings', '_blank', 'noopener,noreferrer,width=840,height=680');
      return;
    }
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.OpenSettingsWindow');
  },

  /** Open an independent native window for a toolbox utility. */
  async openToolWindow(toolId: string): Promise<void> {
    if (!isWailsEnv()) {
      window.open(
        `/?window=tool&tool=${encodeURIComponent(toolId)}`,
        '_blank',
        'noopener,noreferrer,width=880,height=640'
      );
      return;
    }
    await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.OpenToolWindow',
      toolId
    );
  },

  // Workspace: environments, collections, recent files, sessions
  async listEnvironments(): Promise<Environment[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ListEnvironments')) as Environment[];
  },
  async saveEnvironments(items: Environment[]): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.SaveEnvironments', items);
  },
  async listCollections(): Promise<SavedRequest[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ListCollections')) as SavedRequest[];
  },
  async listCollectionFolders(): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.ListCollectionFolders'
    )) as string[];
  },
  async createCollectionFolder(name: string): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.CreateCollectionFolder',
      name
    )) as string[];
  },
  async renameCollectionFolder(oldName: string, newName: string): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.RenameCollectionFolder',
      oldName,
      newName
    )) as string[];
  },
  async deleteCollectionFolder(name: string): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.DeleteCollectionFolder',
      name
    )) as string[];
  },
  async getCollectionMeta(name: string): Promise<CollectionMeta> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.GetCollectionMeta',
      name
    )) as CollectionMeta;
  },
  async saveCollectionMeta(meta: CollectionMeta): Promise<CollectionMeta> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.SaveCollectionMeta',
      meta
    )) as CollectionMeta;
  },
  async saveRequest(req: SavedRequest): Promise<SavedRequest[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.SaveRequest', req)) as SavedRequest[];
  },
  async deleteRequest(id: string): Promise<SavedRequest[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.DeleteRequest', id)) as SavedRequest[];
  },
  async listSpecFolders(): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.ListSpecFolders'
    )) as string[];
  },
  async createSpecFolder(name: string): Promise<string[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.CreateSpecFolder',
      name
    )) as string[];
  },
  async listSpecs(): Promise<SavedSpecFile[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.ListSpecs'
    )) as SavedSpecFile[];
  },
  async resolveSpecPath(folder: string, name: string): Promise<string> {
    if (!isWailsEnv()) return '';
    const path = await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.ResolveSpecPath',
      folder,
      name,
    );
    return String(path || '').trim();
  },
  async saveSpec(spec: SavedSpecFile): Promise<SavedSpecFile[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.SaveSpec',
      spec
    )) as SavedSpecFile[];
  },
  async deleteSpec(id: string): Promise<SavedSpecFile[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.DeleteSpec',
      id
    )) as SavedSpecFile[];
  },
  async createSessionFromIDs(ids: string[]): Promise<string> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.CreateSessionFromIDs',
      ids
    )) as string;
  },
  async listRecentFiles(): Promise<RecentFile[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ListRecentFiles')) as RecentFile[];
  },
  async addRecentFile(name: string): Promise<RecentFile[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.AddRecentFile',
      name,
    )) as RecentFile[];
  },
  async clearRecentFiles(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ClearRecentFiles');
  },
  async listRestHistory(): Promise<RestHistoryEntry[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.ListRestHistory'
    )) as RestHistoryEntry[];
  },
  async addRestHistory(entry: RestHistoryEntry): Promise<RestHistoryEntry[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.AddRestHistory',
      entry
    )) as RestHistoryEntry[];
  },
  async deleteRestHistory(id: string): Promise<RestHistoryEntry[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.WorkspaceService.DeleteRestHistory',
      id
    )) as RestHistoryEntry[];
  },
  async clearRestHistory(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ClearRestHistory');
  },
  async listDebugHistory(): Promise<DebugSessionMeta[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ListDebugHistory')) as DebugSessionMeta[];
  },
  async loadDebugHistorySession(id: string): Promise<DebugSessionPayload> {
    if (!isWailsEnv()) return { items: [], records: [] };
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.LoadDebugHistorySession', id)) as DebugSessionPayload;
  },
  async loadDebugHistorySessionItems(id: string): Promise<TrafficSummary[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.LoadDebugHistorySessionItems', id)) as TrafficSummary[];
  },
  async loadDebugHistoryRecord(sessionId: string, recordId: string): Promise<TrafficRecord | null> {
    if (!isWailsEnv()) return null;
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.LoadDebugHistoryRecord', sessionId, recordId)) as TrafficRecord | null;
  },
  async createParkedSession(ids: string[]): Promise<ParkedSessionResult> {
    if (!isWailsEnv()) return { sessionId: '', items: [] };
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.CreateParkedSession', ids)) as ParkedSessionResult;
  },
  async loadParkedSessionRecord(sessionId: string, recordId: string): Promise<TrafficRecord | null> {
    if (!isWailsEnv()) return null;
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.LoadParkedSessionRecord', sessionId, recordId)) as TrafficRecord | null;
  },
  async deleteParkedSession(sessionId: string): Promise<void> {
    if (!isWailsEnv() || !sessionId) return;
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.DeleteParkedSession', sessionId);
  },
  async activateParkedSession(parkedSessionId: string, historySessionId: string): Promise<ParkedSessionResult> {
    if (!isWailsEnv()) return { sessionId: '', items: [] };
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ActivateParkedSession', parkedSessionId, historySessionId)) as ParkedSessionResult;
  },
  async deleteDebugHistorySession(id: string): Promise<DebugSessionMeta[]> {
    if (!isWailsEnv()) return [];
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.DeleteDebugHistorySession', id)) as DebugSessionMeta[];
  },
  async clearDebugHistory(): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ClearDebugHistory');
  },
  async clearAllCache(): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ClearAllCache');
  },
  async exportSessionContent(): Promise<string> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ExportSessionContent')) as string;
  },
  async importSessionContent(content: string): Promise<number> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ImportSessionContent', content)) as number;
  },
  async recoverSession(): Promise<number> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.RecoverSession')) as number;
  },

  // Script rules
  async listScriptRules(): Promise<ScriptRule[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.ListRules')) as ScriptRule[];
  },
  async saveScriptRule(rule: ScriptRule): Promise<ScriptRule[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.SaveRule', rule)) as ScriptRule[];
  },
  async deleteScriptRule(id: string): Promise<ScriptRule[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.DeleteRule', id)) as ScriptRule[];
  },
  async setScriptEnabled(enabled: boolean): Promise<InterceptionConfig> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.SetEnabled', enabled)) as InterceptionConfig;
  },
  async validateScript(code: string): Promise<{ ok: boolean; message: string }> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.Validate', code)) as { ok: boolean; message: string };
  },
  async scriptEnvironment(): Promise<ScriptEnvironment> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.Environment')) as ScriptEnvironment;
  },
  async decodeTrafficRecord(recordId: string, ruleId: string): Promise<TrafficRecord> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.DecodeRecord', recordId, ruleId)) as TrafficRecord;
  },
  async dryRunScript(code: string, stage: 'request' | 'response', mode: string, recordId: string): Promise<ScriptDryRunResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.DryRun', code, stage, mode, recordId)) as ScriptDryRunResult;
  },
  async listScriptStore(): Promise<ScriptStoreEntry[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.ListStoreEntries')) as ScriptStoreEntry[];
  },
  async clearScriptStore(): Promise<ScriptStoreEntry[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.ScriptService.ClearStore')) as ScriptStoreEntry[];
  },

  // Platform integrations
  async openBrowser(kind: 'chrome' | 'firefox', proxyURL: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.OpenBrowser', kind, proxyURL);
  },
  async openTerminal(proxyURL: string, caPath: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.OpenTerminal', proxyURL, caPath);
  },
  async openElectron(execPath: string, proxyURL: string): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.OpenElectron', execPath, proxyURL);
  },
  async flushDNSCache(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.FlushDNSCache');
  },
  async exportCAData(format: string): Promise<CAExport> {
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.ExportCA', format)) as CAExport;
  },
  async proxyCommands(proxyURL: string, caPath: string): Promise<ProxyCommand[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.PlatformService.ProxyCommands', proxyURL, caPath)) as ProxyCommand[];
  },
  async resolveAdbPath(preferred = ''): Promise<string> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.ResolveAdbPath',
      preferred
    )) as string;
  },
  async listAndroidDevices(adbPath = ''): Promise<AndroidDevice[]> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.ListAndroidDevices',
      adbPath
    )) as AndroidDevice[];
  },
  async inspectAndroidDevice(adbPath = '', serial = ''): Promise<AndroidCertStatus> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.InspectAndroidDevice',
      adbPath,
      serial
    )) as AndroidCertStatus;
  },
  async installAndroidUserCert(adbPath = '', serial = '', proxyPort = 9000): Promise<AndroidUserCertInstall> {
    return (await Call.ByName(
      'github.com/askable/askable/app/service.PlatformService.InstallAndroidUserCert',
      adbPath,
      serial,
      proxyPort
    )) as AndroidUserCertInstall;
  },

  // Toolbox
  async toolboxHash(algorithm: string, input: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.Hash', algorithm, input)) as ToolboxResult;
  },
  async toolboxHmac(algorithm: string, key: string, input: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.Hmac', algorithm, key, input)) as ToolboxResult;
  },
  async toolboxTransform(operation: string, algorithm: string, input: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.Transform', operation, algorithm, input)) as ToolboxResult;
  },
  async toolboxAES(operation: string, algorithm: string, key: string, iv: string, input: string, encoding: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.AES', operation, algorithm, key, iv, input, encoding)) as ToolboxResult;
  },
  async toolboxGenerateRSA(bits: number): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.GenerateRSA', bits)) as ToolboxResult;
  },
  async toolboxRSACrypt(operation: string, pemText: string, input: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.RSACrypt', operation, pemText, input)) as ToolboxResult;
  },
  async toolboxJWTSign(alg: string, secret: string, headerJSON: string, payloadJSON: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.JWTSign', alg, secret, headerJSON, payloadJSON)) as ToolboxResult;
  },
  async toolboxJWTVerify(token: string, secret: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.JWTVerify', token, secret)) as ToolboxResult;
  },
  async toolboxUUID(): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.UUID')) as ToolboxResult;
  },
  async toolboxTimestamp(value: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.ParseTimestamp', value)) as ToolboxResult;
  },
  async currentPublicIP(): Promise<string> {
    if (!isWailsEnv()) return '';
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.CurrentPublicIP')) as string;
  },
  async lookupIP(target: string): Promise<IPLookupResult> {
    if (!isWailsEnv()) {
      return { query: target, ip: target, found: false, reason: '浏览器预览模式暂不支持查询' };
    }
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.LookupIP', target)) as IPLookupResult;
  },

  // Report server
  async reportStatus(): Promise<ReportServerStatus> {
    if (!isWailsEnv()) return { running: false, addr: '127.0.0.1:9091' };
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Status')) as ReportServerStatus;
  },
  async startReportServer(port: number): Promise<ReportServerStatus> {
    if (!isWailsEnv()) return { running: true, addr: `127.0.0.1:${port || 9091}` };
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Start', port)) as ReportServerStatus;
  },
  async stopReportServer(): Promise<ReportServerStatus> {
    if (!isWailsEnv()) return { running: false, addr: '127.0.0.1:9091' };
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Stop')) as ReportServerStatus;
  },

  async setAlwaysOnTop(alwaysOnTop: boolean): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.PlatformService.SetAlwaysOnTop', alwaysOnTop);
  },

  // Clipboard
  async readClipboardText(): Promise<string> {
    if (isWailsEnv()) {
      try {
        const text = await Clipboard.Text();
        return typeof text === 'string' ? text : '';
      } catch {
        /* fall back to Web Clipboard API */
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
    throw new Error('Clipboard API unavailable');
  },

  // Auth (Shiguang OAuth)
  async getAuthState(): Promise<AuthState> {
    if (!isWailsEnv()) return { authenticated: false, signingIn: false };
    return (await Call.ByName('github.com/askable/askable/app/service.AuthService.GetState')) as AuthState;
  },
  async startLogin(target: 'shiguang' | 'github' | 'google' | 'register' | 'forgot_password' = 'shiguang'): Promise<AuthState> {
    if (!isWailsEnv()) return { authenticated: false, signingIn: false, error: '浏览器预览模式暂不支持客户端登录' };
    return (await Call.ByName('github.com/askable/askable/app/service.AuthService.StartLoginWithTarget', target)) as AuthState;
  },
  async loginWithPassword(username: string, password: string): Promise<AuthState> {
    if (!isWailsEnv()) return { authenticated: false, signingIn: false, error: '浏览器预览模式暂不支持客户端登录' };
    return (await Call.ByName('github.com/askable/askable/app/service.AuthService.LoginWithPassword', username, password)) as AuthState;
  },
  async openAuthPage(page: 'register' | 'forgot_password'): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.AuthService.OpenAuthPage', page);
  },
  async cancelLogin(): Promise<AuthState> {
    if (!isWailsEnv()) return { authenticated: false, signingIn: false };
    return (await Call.ByName('github.com/askable/askable/app/service.AuthService.CancelLogin')) as AuthState;
  },
  async refreshAuthUserInfo(): Promise<AuthState> {
    if (!isWailsEnv()) return { authenticated: false, signingIn: false };
    return (await Call.ByName('github.com/askable/askable/app/service.AuthService.RefreshUserInfo')) as AuthState;
  },
  async logout(): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.AuthService.Logout');
  },
  async getEntitlementSnapshot(): Promise<EntitlementSnapshot> {
    if (!isWailsEnv()) {
      return {
        plan: 'free',
        verified: false,
        deviceId: 'browser-preview',
        features: {},
        quotas: {},
        usage: {},
      };
    }
    return (await Call.ByName('github.com/askable/askable/app/service.EntitlementService.GetSnapshot')) as EntitlementSnapshot;
  },
  async listBillingPlans(): Promise<BillingPlan[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.EntitlementService.ListPlans')) as BillingPlan[]) || [];
  },
  async createBillingOrder(planId: string, provider = 'wechat'): Promise<BillingOrder> {
    return (await Call.ByName('github.com/askable/askable/app/service.EntitlementService.CreateOrder', planId, provider)) as BillingOrder;
  },
  async getBillingOrder(orderId: string): Promise<BillingOrder> {
    return (await Call.ByName('github.com/askable/askable/app/service.EntitlementService.GetOrder', orderId)) as BillingOrder;
  },
  async listBillingDevices(): Promise<BillingDeviceSeat[]> {
    if (!isWailsEnv()) return [];
    return ((await Call.ByName('github.com/askable/askable/app/service.EntitlementService.ListDevices')) as BillingDeviceSeat[]) || [];
  },
  async removeBillingDevice(deviceId: string): Promise<void> {
    if (!isWailsEnv()) return;
    await Call.ByName('github.com/askable/askable/app/service.EntitlementService.RemoveDevice', deviceId);
  },
  async getBillingTrialStatus(): Promise<BillingTrialStatus> {
    if (!isWailsEnv()) return { eligible: false, active: false, reasonText: '请先登录拾光账号' };
    return (await Call.ByName('github.com/askable/askable/app/service.EntitlementService.GetTrialStatus')) as BillingTrialStatus;
  },
  async startBillingTrial(): Promise<EntitlementSnapshot> {
    return (await Call.ByName('github.com/askable/askable/app/service.EntitlementService.StartTrial')) as EntitlementSnapshot;
  },

  // Events
  onEvent(name: string, handler: (payload: any) => void): () => void {
    try {
      return Events.On(name, (ev: any) => {
        handler(ev?.data?.[0] ?? ev?.data ?? ev);
      });
    } catch {
      return () => {};
    }
  },
};
