import { Browser, Call, Events } from '@wailsio/runtime';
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
  AppPrefs,
  BreakpointHit,
  BreakpointResolution,
  CAExport,
  CAStatus,
  Environment,
  FilterQuery,
  InterceptionConfig,
  ProxyCommand,
  ProxyStatus,
  RecentFile,
  ReportServerStatus,
  RestHTTPInput,
  RestHTTPOutput,
  RewriteConfig,
  RewriteFolder,
  RewriteRule,
  SavedRequest,
  ScriptEnvironment,
  ScriptRule,
  ToolboxResult,
  TrafficQueryResult,
  TrafficRecord,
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
    return (await CaptureService.QueryTraffic(query as any)) as unknown as TrafficQueryResult;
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

  // REST
  async sendRestHTTP(input: RestHTTPInput): Promise<RestHTTPOutput> {
    return (await RestService.SendHTTP(input as any)) as unknown as RestHTTPOutput;
  },

  // External browser URL
  async openExternalURL(url: string): Promise<void> {
    if (isWailsEnv()) {
      await Browser.OpenURL(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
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
  async saveRequest(req: SavedRequest): Promise<SavedRequest[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.SaveRequest', req)) as SavedRequest[];
  },
  async deleteRequest(id: string): Promise<SavedRequest[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.DeleteRequest', id)) as SavedRequest[];
  },
  async listRecentFiles(): Promise<RecentFile[]> {
    return (await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ListRecentFiles')) as RecentFile[];
  },
  async clearRecentFiles(): Promise<void> {
    await Call.ByName('github.com/askable/askable/app/service.WorkspaceService.ClearRecentFiles');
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
  async toolboxUUID(): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.UUID')) as ToolboxResult;
  },
  async toolboxTimestamp(value: string): Promise<ToolboxResult> {
    return (await Call.ByName('github.com/askable/askable/app/service.ToolboxService.ParseTimestamp', value)) as ToolboxResult;
  },

  // Report server
  async reportStatus(): Promise<ReportServerStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Status')) as ReportServerStatus;
  },
  async startReportServer(port: number): Promise<ReportServerStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Start', port)) as ReportServerStatus;
  },
  async stopReportServer(): Promise<ReportServerStatus> {
    return (await Call.ByName('github.com/askable/askable/app/service.ReportService.Stop')) as ReportServerStatus;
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
