import { create } from 'zustand';
import { api } from '../services/api';
import type {
  AppPrefs,
  BreakpointHit,
  BreakpointResolution,
  FilterQuery,
  HeaderEntry,
  InterceptionConfig,
  ProxyStatus,
  RestHTTPOutput,
  RewriteConfig,
  RewriteRule,
  SavedSearchCondition,
  TrafficRecord,
  TrafficSummary,
  WorkbenchEnvironment,
  WorkbenchNotification,
  WorkbenchSnapshot,
} from '../types/models';

export interface RestTabState {
  id: string;
  kind: 'rest';
  title: string;
  method: string;
  url: string;
  headers: HeaderEntry[];
  body: string;
  loading: boolean;
  response: RestHTTPOutput | null;
}

export interface CaptureTabState {
  id: 'capture';
  kind: 'capture';
  title: string;
}

export interface FavoritesTabState {
  id: 'favorites';
  kind: 'favorites';
  title: string;
}

export interface McpClientInstance {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  connectedAt: string;
}

export type WorkspaceTab = CaptureTabState | FavoritesTabState | RestTabState;

export type ActiveNav = 'capture' | 'collections' | 'environments' | 'history' | 'mobile' | 'tools';

interface AppState {
  initialized: boolean;
  activeNav: ActiveNav;
  tabs: WorkspaceTab[];
  activeTabId: string;

  proxyStatus: ProxyStatus;
  prefs: AppPrefs;
  filterQuery: FilterQuery;
  advancedSearchOpen: boolean;

  items: TrafficSummary[];
  totalCount: number;
  filteredCount: number;
  workbench: WorkbenchSnapshot;
  appIcons: Record<string, string>;
  selectedId: string | null;
  selectedIds: string[];
  selectedDetail: TrafficRecord | null;
  inspectorOpen: boolean;

  pinnedApps: string[];
  pinnedDomains: string[];
  pinnedDevices: string[];
  visibleColumns: string[];
  zenMode: boolean;
  alwaysOnTop: boolean;
  commandPaletteOpen: boolean;
  mcpModalOpen: boolean;
  mcpClients: McpClientInstance[];
  portModalOpen: boolean;
  quickbarModalOpen: boolean;
  quickbarItems: string[];
  editReplayRecord: TrafficRecord | null;
  noteModalRecord: { id: string; note: string } | null;
  /** 新建/重命名书签主机弹窗（侧栏文件夹右键） */
  bookmarkHostModal: {
    mode: 'create' | 'rename';
    folderId: string;
    itemId?: string;
    initialHost?: string;
  } | null;
  /** 流量行「书签 → 添加域名/路径」：选目标分组后再添加 */
  addBookmarkModal: {
    kind: 'domain' | 'path';
    host: string;
    path?: string;
    initialPattern: string;
  } | null;

  rewriteConfig: RewriteConfig;
  rewriteModalOpen: boolean;
  rewriteDraftRule: RewriteRule | null;
  rewriteTypePickerOpen: boolean;
  rewriteTypePickerFolderId: string;
  rewriteRuleModalOpen: boolean;
  rewriteRuleDraft: RewriteRule | null;
  caModalOpen: boolean;
  settingsModalOpen: boolean;
  toast: string | null;

  init: () => Promise<void>;
  refreshTraffic: () => Promise<void>;
  selectRecord: (id: string | null, openInspector?: boolean) => Promise<void>;
  setSelectedIds: (ids: string[]) => void;
  setInspectorOpen: (open: boolean) => void;
  setFilterQuery: (updater: (prev: FilterQuery) => FilterQuery) => Promise<void>;
  resetFilterQuery: () => Promise<void>;
  setAdvancedSearchOpen: (open: boolean) => void;
  setActiveNav: (nav: ActiveNav) => void;
  setActiveTab: (id: string) => void;
  openFavoritesTab: () => void;
  openNewRestTab: (seed?: Partial<RestTabState>) => void;
  closeTab: (id: string) => void;
  updateRestTab: (id: string, patch: Partial<RestTabState>) => void;
  sendRestTab: (id: string) => Promise<void>;

  toggleProxy: () => Promise<void>;
  setPort: (port: number) => Promise<void>;
  setDisplayHost: (host: string) => Promise<void>;
  toggleSystemProxy: () => Promise<void>;
  toggleRecording: () => Promise<void>;
  clearTraffic: () => Promise<void>;
  deleteRecords: (ids: string[]) => Promise<void>;
  clearDomain: (hostOrPath: string) => Promise<void>;
  clearOthersByDomain: (hostOrPath: string) => Promise<void>;
  clearByApp: (appKey: string) => Promise<void>;
  clearOthersByApp: (appKey: string) => Promise<void>;
  clearBookmarks: () => Promise<void>;
  clearBookmarkFolder: (folderId: string) => Promise<void>;
  addBookmark: (folderId: string, host: string, path?: string) => Promise<void>;
  createBookmarkFolder: (name: string) => Promise<string>;
  addBookmarkHost: (folderId: string, host: string) => Promise<void>;
  removeBookmark: (folderId: string, host: string, path?: string) => Promise<void>;
  removeBookmarkHost: (folderId: string, host: string) => Promise<void>;
  renameBookmarkItem: (itemId: string, host: string) => Promise<void>;
  deleteBookmarkItem: (itemId: string) => Promise<void>;
  clearFavorites: () => Promise<void>;
  toggleBookmark: (id: string, next: boolean) => Promise<void>;
  toggleFavorite: (id: string, next: boolean) => Promise<void>;
  setHighlight: (ids: string[], color: string) => Promise<void>;
  setNote: (id: string, note: string) => Promise<void>;
  replayRecord: (id: string) => Promise<void>;
  replayEdited: (method: string, url: string, headers: HeaderEntry[], body: string) => Promise<void>;
  copyCURL: (id: string) => Promise<void>;

  togglePinnedApp: (appKey: string) => void;
  togglePinnedDomain: (host: string) => void;
  togglePinnedDevice: (device: string) => void;
  toggleColumn: (colId: string) => void;
  resetColumns: () => void;
  toggleZenMode: () => void;
  toggleAlwaysOnTop: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMcpModalOpen: (open: boolean) => void;
  removeMcpClient: (id: string) => void;
  setPortModalOpen: (open: boolean) => void;
  setQuickbarModalOpen: (open: boolean) => void;
  setQuickbarItems: (items: string[]) => void;
  setEditReplayRecord: (rec: TrafficRecord | null) => void;
  setNoteModalRecord: (item: { id: string; note: string } | null) => void;
  openBookmarkHostModal: (payload: {
    mode: 'create' | 'rename';
    folderId: string;
    itemId?: string;
    initialHost?: string;
  }) => void;
  closeBookmarkHostModal: () => void;
  openAddBookmarkModal: (payload: {
    kind: 'domain' | 'path';
    host: string;
    path?: string;
    initialPattern: string;
  }) => void;
  closeAddBookmarkModal: () => void;

  toggleGlobalRewrite: () => Promise<void>;
  openRewriteManager: (draft?: RewriteRule | null) => void;
  closeRewriteManager: () => void;
  openRewriteTypePicker: (folderId?: string) => void;
  closeRewriteTypePicker: () => void;
  createRewriteFromRecord: (rec: Pick<TrafficSummary, 'method' | 'url' | 'host' | 'path'>) => void;
  openRewriteRuleModal: (draft: RewriteRule) => void;
  closeRewriteRuleModal: () => void;
  setRewriteConfig: (cfg: RewriteConfig) => void;

  setCAModalOpen: (open: boolean) => void;

  // Workbench parity state & dialogs
  previewMode: boolean;
  togglePreviewMode: () => void;
  toolbarPinTipsDismissed: boolean;
  dismissToolbarPinTips: () => void;
  saveSearchModalOpen: boolean;
  setSaveSearchModalOpen: (open: boolean) => void;
  savedSearches: SavedSearchCondition[];
  saveCurrentSearch: (name: string) => void;
  applySavedSearch: (id: string) => Promise<void>;
  deleteSavedSearch: (id: string) => void;
  environments: WorkbenchEnvironment[];
  activeEnvId: string | null;
  selectEnvironment: (id: string | null) => void;
  addEnvironment: (name: string) => void;
  notifications: WorkbenchNotification[];
  notificationsMuted: boolean;
  notificationPopoverOpen: boolean;
  setNotificationPopoverOpen: (open: boolean) => void;
  toggleNotificationsMuted: () => void;
  clearNotifications: () => void;
  communityModalOpen: boolean;
  setCommunityModalOpen: (open: boolean) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  updateAvailable: boolean;
  quickbarToggles: Record<string, boolean>;
  toggleQuickbarFeature: (id: string, label: string) => void;

  // Proxy interception (Breakpoint, Gateway, Mirror, Throttling, SSL, Turbo, Incognito, Secondary Proxy)
  interceptionConfig: InterceptionConfig;
  pendingBreakpoints: BreakpointHit[];
  interceptionModalTab: 'breakpoint' | 'gateway' | 'mirror' | 'throttle' | 'proxy_chain' | null;
  setInterceptionModalTab: (tab: 'breakpoint' | 'gateway' | 'mirror' | 'throttle' | 'proxy_chain' | null) => void;
  saveInterceptionConfig: (cfg: InterceptionConfig) => Promise<void>;
  resolveBreakpoint: (res: BreakpointResolution) => Promise<void>;
  setSecondaryProxy: (rawURL: string) => Promise<void>;
  setSettingsModalOpen: (open: boolean) => void;
  toggleWorkbenchVisible: () => Promise<void>;
  toggleSplitDirection: () => Promise<void>;
  updatePrefs: (patch: Partial<AppPrefs>) => Promise<void>;
  showToast: (msg: string) => void;
}

const defaultFilterQuery: FilterQuery = {
  schemeFilter: '',
  protocolFilter: '',
  mediaFilters: [],
  statusGroups: [],
  onlyBookmarked: false,
  onlyFavorited: false,
  onlyRewritten: false,
  selectedBookmarks: [],
  selectedDevices: [],
  selectedApps: [],
  selectedDomains: [],
  conditions: [
    {
      id: 'cond_default',
      enabled: true,
      scope: 'all',
      operator: 'contains',
      pattern: '',
      regex: false,
      caseSensitive: false,
      deepSearch: false,
    },
  ],
  quickKeyword: '',
};

export const DEFAULT_VISIBLE_COLUMNS = [
  'dot',
  'sequence',
  'icon',
  'method',
  'url',
  'appName',
  'statusCode',
  'remoteAddr',
  'durationMs',
  'totalSize',
];

export const DEFAULT_QUICKBAR_ITEMS = ['command', 'sysproxy', 'cert'];

let toastTimer: number | undefined;

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  activeNav: 'capture',
  tabs: [{ id: 'capture', kind: 'capture', title: '调试' }],
  activeTabId: 'capture',

  proxyStatus: {
    running: false,
    host: '127.0.0.1',
    port: 9000,
    listenAddr: '127.0.0.1:9000',
    overrideSystemProxy: false,
    recording: true,
    rewriteEnabled: true,
    caTrusted: false,
    caPath: '',
    caMessage: '',
  },
  prefs: {
    proxyHost: '127.0.0.1',
    proxyPort: 9000,
    overrideSystemProxy: false,
    recording: true,
    rewriteEnabled: true,
    themeMode: 'dark',
    accentColor: '#EAB242',
    splitDirection: 'horizontal',
    workbenchVisible: true,
  },
  filterQuery: defaultFilterQuery,
  advancedSearchOpen: false,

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
    favoriteCount: 0,
  },
  selectedId: null,
  selectedIds: [],
  selectedDetail: null,
  inspectorOpen: false,

  pinnedApps: [],
  pinnedDomains: [],
  pinnedDevices: [],
  visibleColumns: DEFAULT_VISIBLE_COLUMNS,
  zenMode: false,
  alwaysOnTop: false,
  commandPaletteOpen: false,
  mcpModalOpen: false,
  mcpClients: [],
  previewMode: false,
  toolbarPinTipsDismissed: false,
  saveSearchModalOpen: false,
  savedSearches: [],
  environments: [],
  activeEnvId: null,
  notifications: [],
  notificationsMuted: false,
  notificationPopoverOpen: false,
  communityModalOpen: false,
  shortcutsModalOpen: false,
  updateAvailable: false,
  quickbarToggles: {},
  interceptionConfig: {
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
  },
  pendingBreakpoints: [],
  interceptionModalTab: null,
  portModalOpen: false,
  quickbarModalOpen: false,
  quickbarItems: DEFAULT_QUICKBAR_ITEMS,
  editReplayRecord: null,
  noteModalRecord: null,
  bookmarkHostModal: null,
  addBookmarkModal: null,

  rewriteConfig: { globalEnabled: true, folders: [], rules: [] },
  rewriteModalOpen: false,
  rewriteDraftRule: null,
  rewriteTypePickerOpen: false,
  rewriteTypePickerFolderId: '',
  rewriteRuleModalOpen: false,
  rewriteRuleDraft: null,
  caModalOpen: false,
  settingsModalOpen: false,
  appIcons: {},
  toast: null,

  init: async () => {
    const fallbackIC = get().interceptionConfig;
    const [prefs, proxyStatus, rewriteConfig, interceptionConfig, pendingBreakpoints] = await Promise.all([
      api.getPrefs(),
      api.getProxyStatus(),
      api.getRewriteConfig(),
      api.getInterceptionConfig().catch(() => fallbackIC),
      api.listPendingBreakpoints().catch(() => []),
    ]);
    applyThemeTokens(prefs);
    set({
      initialized: true,
      prefs,
      proxyStatus,
      rewriteConfig,
      interceptionConfig: interceptionConfig && interceptionConfig.throttling ? interceptionConfig : fallbackIC,
      pendingBreakpoints: Array.isArray(pendingBreakpoints) ? pendingBreakpoints : [],
    });
    await get().refreshTraffic();

    api.onEvent('traffic:updated', () => {
      void get().refreshTraffic();
    });
    api.onEvent('proxy:state', (st: ProxyStatus) => {
      if (st && typeof st.running === 'boolean') {
        set({ proxyStatus: st });
      }
    });
    api.onEvent('rewrite:updated', (cfg: RewriteConfig) => {
      if (cfg) {
        set((s) => ({
          rewriteConfig: { ...cfg, folders: cfg.folders ?? [], rules: cfg.rules ?? [] },
          proxyStatus: { ...s.proxyStatus, rewriteEnabled: cfg.globalEnabled },
        }));
      }
    });
    api.onEvent('interception:updated', (cfg: InterceptionConfig) => {
      if (cfg) {
        set({ interceptionConfig: cfg });
      }
    });
    api.onEvent('breakpoint:paused', (hit: BreakpointHit) => {
      if (hit && hit.hitId) {
        set((s) => ({
          pendingBreakpoints: [...s.pendingBreakpoints.filter((h) => h.hitId !== hit.hitId), hit],
          interceptionModalTab: 'breakpoint',
        }));
      }
    });
    api.onEvent('breakpoint:resolved', (hitID: string) => {
      if (hitID) {
        set((s) => ({
          pendingBreakpoints: s.pendingBreakpoints.filter((h) => h.hitId !== hitID),
        }));
      }
    });
    api.onEvent('prefs:updated', (next: AppPrefs) => {
      if (next) {
        applyThemeTokens(next);
        set({ prefs: next });
      }
    });
  },

  refreshTraffic: async () => {
    const query = get().filterQuery;
    const res = await api.queryTraffic(query);
    const curSelected = get().selectedId;
    const nextWorkbench = res.workbench ?? get().workbench;
    const nextIcons = { ...get().appIcons };
    for (const app of nextWorkbench.applications ?? []) {
      if (app.appIcon) {
        if (app.appId) nextIcons[app.appId] = app.appIcon;
        if (app.appName) nextIcons[app.appName] = app.appIcon;
      }
    }
    set({
      items: res.items ?? [],
      totalCount: res.totalCount ?? 0,
      filteredCount: res.filteredCount ?? 0,
      workbench: nextWorkbench,
      appIcons: nextIcons,
    });
    if (curSelected) {
      const detail = await api.getRecordDetail(curSelected).catch(() => null);
      if (detail) {
        set({ selectedDetail: detail });
      }
    }
  },

  selectRecord: async (id, openInspector) => {
    if (!id) {
      set((s) => ({
        selectedId: null,
        selectedIds: [],
        selectedDetail: null,
        inspectorOpen: openInspector !== undefined ? openInspector : s.inspectorOpen,
      }));
      return;
    }
    set((s) => {
      const nextInspectorOpen = openInspector !== undefined ? openInspector : s.inspectorOpen;
      return {
        selectedId: id,
        selectedIds: s.selectedIds.includes(id) && s.selectedIds.length > 1 ? s.selectedIds : [id],
        inspectorOpen: nextInspectorOpen,
      };
    });
    const detail = await api.getRecordDetail(id).catch(() => null);
    if (get().selectedId === id) {
      set({ selectedDetail: detail });
    }
  },

  setFilterQuery: async (updater) => {
    const next = updater(get().filterQuery);
    set({ filterQuery: next });
    await get().refreshTraffic();
  },

  resetFilterQuery: async () => {
    set({ filterQuery: defaultFilterQuery });
    await get().refreshTraffic();
  },

  setAdvancedSearchOpen: (open) => set({ advancedSearchOpen: open }),
  setActiveNav: (nav) => set({ activeNav: nav }),
  setActiveTab: (id) => {
    const prev = get().activeTabId;
    set({ activeTabId: id });
    if (id === prev) return;
    if (id === 'favorites') {
      void get().setFilterQuery((q) => ({
        ...q,
        onlyFavorited: true,
        onlyBookmarked: false,
        selectedBookmarks: [],
      }));
    } else if (prev === 'favorites' || get().filterQuery.onlyFavorited) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
  },

  openFavoritesTab: () => {
    set((s) => {
      const exists = s.tabs.some((t) => t.kind === 'favorites');
      return {
        tabs: exists
          ? s.tabs
          : [...s.tabs, { id: 'favorites', kind: 'favorites', title: '我的收藏' } satisfies FavoritesTabState],
        activeTabId: 'favorites',
      };
    });
    void get().setFilterQuery((q) => ({
      ...q,
      onlyFavorited: true,
      onlyBookmarked: false,
      selectedBookmarks: [],
    }));
  },

  openNewRestTab: (seed) => {
    const id = `rest_${Date.now()}`;
    const newTab: RestTabState = {
      id,
      kind: 'rest',
      title: seed?.title || 'Untitled',
      method: seed?.method || 'GET',
      url: seed?.url || 'https://httpbin.org/get',
      headers: seed?.headers || [],
      body: seed?.body || '',
      loading: false,
      response: null,
    };
    set((s) => ({
      tabs: [...s.tabs, newTab],
      activeTabId: id,
    }));
    if (get().filterQuery.onlyFavorited) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
  },

  closeTab: (id) => {
    if (id === 'capture') return;
    const closingFavorites = id === 'favorites';
    set((s) => {
      const next = s.tabs.filter((t) => t.id !== id);
      const activeTabId = s.activeTabId === id ? next[next.length - 1]?.id ?? 'capture' : s.activeTabId;
      return { tabs: next, activeTabId };
    });
    if (closingFavorites) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
  },

  updateRestTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id && t.kind === 'rest' ? { ...t, ...patch } : t)),
    }));
  },

  sendRestTab: async (id) => {
    const tab = get().tabs.find((t): t is RestTabState => t.id === id && t.kind === 'rest');
    if (!tab) return;
    get().updateRestTab(id, { loading: true });
    try {
      const res = await api.sendRestHTTP({
        method: tab.method,
        url: tab.url,
        headers: tab.headers,
        body: tab.body,
        useProxy: get().proxyStatus.running,
      });
      let title = tab.title;
      try {
        const u = new URL(tab.url);
        title = u.host || tab.title;
      } catch {
        // keep existing title
      }
      get().updateRestTab(id, { loading: false, response: res, title });
    } catch (err: any) {
      get().updateRestTab(id, {
        loading: false,
        response: {
          statusCode: 0,
          statusText: 'Error',
          protocol: '',
          durationMs: 0,
          sizeBytes: 0,
          headers: [],
          bodyText: '',
          bodyHex: '',
          isBinary: false,
          contentType: '',
          error: String(err),
        },
      });
    }
  },

  toggleProxy: async () => {
    try {
      const st = get().proxyStatus.running ? await api.stopProxy() : await api.startProxy();
      set({ proxyStatus: st });
      get().showToast(st.running ? `代理已启动 (${st.listenAddr})` : '代理已停止');
    } catch (err: any) {
      get().showToast(`代理操作失败: ${err?.message ?? err}`);
    }
  },

  setPort: async (port) => {
    try {
      const st = await api.setProxyPort(port);
      set({ proxyStatus: st });
      get().showToast(`代理端口已更新为 ${port}`);
    } catch (err: any) {
      get().showToast(`端口修改失败: ${err?.message ?? err}`);
    }
  },

  setDisplayHost: async (host) => {
    try {
      const st = await api.setDisplayHost(host);
      set({ proxyStatus: st });
      get().showToast(`代理显示地址已切换为 ${host}`);
    } catch (err: any) {
      get().showToast(`切换失败: ${err?.message ?? err}`);
    }
  },

  toggleSystemProxy: async () => {
    try {
      const next = !get().proxyStatus.overrideSystemProxy;
      const st = await api.setSystemProxy(next);
      set({ proxyStatus: st });
      get().showToast(st.overrideSystemProxy ? '已接管系统代理' : '已关闭系统代理');
    } catch (err: any) {
      get().showToast(`系统代理切换失败: ${err?.message ?? err}`);
    }
  },

  toggleRecording: async () => {
    const next = !get().proxyStatus.recording;
    const res = await api.setRecording(next);
    set((s) => ({ proxyStatus: { ...s.proxyStatus, recording: res } }));
    get().showToast(res ? '继续录制抓包流量' : '已暂停录制');
  },

  clearTraffic: async () => {
    await api.clearTraffic();
    set({ selectedId: null, selectedIds: [], selectedDetail: null });
    await get().refreshTraffic();
  },

  deleteRecords: async (ids) => {
    if (ids.length === 0) return;
    await api.deleteRecords(ids);
    const idSet = new Set(ids);
    set((s) => ({
      selectedId: s.selectedId && idSet.has(s.selectedId) ? null : s.selectedId,
      selectedDetail: s.selectedId && idSet.has(s.selectedId) ? null : s.selectedDetail,
      selectedIds: s.selectedIds.filter((id) => !idSet.has(id)),
    }));
    await get().refreshTraffic();
    get().showToast(`已删除 ${ids.length} 条记录`);
  },

  clearDomain: async (hostOrPath) => {
    await api.clearDomain(hostOrPath);
    await get().refreshTraffic();
  },

  clearOthersByDomain: async (hostOrPath) => {
    await api.clearOthersByDomain(hostOrPath);
    await get().refreshTraffic();
  },

  clearByApp: async (appKey) => {
    await api.clearByApp(appKey);
    await get().refreshTraffic();
  },

  clearOthersByApp: async (appKey) => {
    await api.clearOthersByApp(appKey);
    await get().refreshTraffic();
  },

  clearBookmarks: async () => {
    await api.clearBookmarks();
    await get().setFilterQuery((prev) => ({ ...prev, selectedBookmarks: [], onlyBookmarked: false }));
    get().showToast('已清空书签');
  },

  clearBookmarkFolder: async (folderId) => {
    await api.clearBookmarkFolder(folderId);
    await get().refreshTraffic();
    get().showToast('已清空书签分组');
  },

  addBookmark: async (folderId, host, path = '') => {
    await api.addBookmark(folderId, host, path);
    await get().refreshTraffic();
    const label = path && path !== '/' ? `${host}${path.startsWith('/') ? path : `/${path}`}` : host;
    get().showToast(`已加入书签：${label}`);
  },

  createBookmarkFolder: async (name) => {
    await api.createBookmarkFolder(name);
    await get().refreshTraffic();
    const trimmed = name.trim();
    const folders = get().workbench.bookmarks ?? [];
    const created =
      folders.find((f) => f.name === trimmed) ?? folders[folders.length - 1];
    get().showToast(`已新建分组：${trimmed}`);
    return created?.id ?? '';
  },

  addBookmarkHost: async (folderId, host) => {
    await get().addBookmark(folderId, host, '');
  },

  removeBookmark: async (folderId, host, path = '') => {
    await api.removeBookmark(folderId, host, path);
    const key =
      path && path !== '/'
        ? `${host}/${String(path).replace(/^\//, '')}`
        : host;
    await get().setFilterQuery((prev) => ({
      ...prev,
      selectedBookmarks: (prev.selectedBookmarks ?? []).filter(
        (h) => h.toLowerCase() !== key.toLowerCase()
      ),
    }));
    get().showToast(`已移出书签：${key}`);
  },

  removeBookmarkHost: async (folderId, host) => {
    await get().removeBookmark(folderId, host, '');
  },

  renameBookmarkItem: async (itemId, host) => {
    await api.renameBookmarkItem(itemId, host);
    await get().refreshTraffic();
    get().showToast('已重命名书签');
  },

  deleteBookmarkItem: async (itemId) => {
    await api.deleteBookmarkItem(itemId);
    await get().refreshTraffic();
    get().showToast('已删除书签');
  },

  clearFavorites: async () => {
    await api.clearFavorites();
    await get().refreshTraffic();
    get().showToast('已清空我的收藏');
  },

  toggleBookmark: async (id, next) => {
    await api.toggleBookmark(id, next, next ? '#f59e0b' : '');
    await get().refreshTraffic();
    get().showToast(next ? '已加入我的书签' : '已移出我的书签');
  },

  toggleFavorite: async (id, next) => {
    await api.toggleFavorite(id, next);
    await get().refreshTraffic();
    get().showToast(next ? '已添加到我的收藏' : '已取消收藏');
  },

  setHighlight: async (ids, color) => {
    await api.setHighlight(ids, color);
    await get().refreshTraffic();
    get().showToast(color ? '已设置高亮颜色' : '已清除高亮');
  },

  setNote: async (id, note) => {
    await api.setNote(id, note);
    if (get().selectedId === id && get().selectedDetail) {
      set((s) => ({
        selectedDetail: s.selectedDetail ? { ...s.selectedDetail, note } : null,
      }));
    }
    await get().refreshTraffic();
    get().showToast(note ? '备注已保存' : '已清除备注');
  },

  replayRecord: async (id) => {
    await api.replayRecord(id);
    get().showToast('已重放请求');
  },

  replayEdited: async (method, url, headers, body) => {
    await api.replayEdited(method, url, headers, body);
    set({ editReplayRecord: null });
    get().showToast('已发送修改后的请求');
  },

  copyCURL: async (id) => {
    const curl = await api.generateCURL(id);
    await navigator.clipboard.writeText(curl);
    get().showToast('已复制 cURL 到剪贴板');
  },

  setSelectedIds: (ids) => set({ selectedIds: ids }),
  setInspectorOpen: (open) => set({ inspectorOpen: open }),

  togglePinnedApp: (appKey) =>
    set((s) => ({
      pinnedApps: s.pinnedApps.includes(appKey)
        ? s.pinnedApps.filter((x) => x !== appKey)
        : [appKey, ...s.pinnedApps],
    })),

  togglePinnedDomain: (host) =>
    set((s) => ({
      pinnedDomains: s.pinnedDomains.includes(host)
        ? s.pinnedDomains.filter((x) => x !== host)
        : [host, ...s.pinnedDomains],
    })),

  togglePinnedDevice: (device) =>
    set((s) => ({
      pinnedDevices: s.pinnedDevices.includes(device)
        ? s.pinnedDevices.filter((x) => x !== device)
        : [device, ...s.pinnedDevices],
    })),

  toggleColumn: (colId) =>
    set((s) => {
      const exists = s.visibleColumns.includes(colId);
      if (exists && s.visibleColumns.length <= 2) return s;
      return {
        visibleColumns: exists
          ? s.visibleColumns.filter((c) => c !== colId)
          : [...s.visibleColumns, colId],
      };
    }),

  resetColumns: () => set({ visibleColumns: DEFAULT_VISIBLE_COLUMNS }),

  toggleZenMode: () => set((s) => ({ zenMode: !s.zenMode })),

  togglePreviewMode: () =>
    set((s) => {
      const next = !s.previewMode;
      get().showToast(next ? '已切换到预览模式' : '已切换到列表模式');
      return { previewMode: next };
    }),

  dismissToolbarPinTips: () => set({ toolbarPinTipsDismissed: true }),

  setSaveSearchModalOpen: (open) => set({ saveSearchModalOpen: open }),

  saveCurrentSearch: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const conds = (get().filterQuery.conditions ?? []).filter((c) => c.enabled && (c.pattern ?? '').trim());
    const entry: SavedSearchCondition = {
      id: `ss_${Date.now()}`,
      name: trimmed,
      conditions: conds.length > 0 ? conds : (get().filterQuery.conditions ?? []),
      createdAt: new Date().toLocaleTimeString(),
    };
    set((s) => ({
      savedSearches: [entry, ...s.savedSearches.filter((x) => x.name !== trimmed)],
      saveSearchModalOpen: false,
    }));
    get().showToast(`已保存搜索条件：${trimmed}`);
  },

  applySavedSearch: async (id) => {
    const found = get().savedSearches.find((x) => x.id === id);
    if (!found) return;
    await get().setFilterQuery((prev) => ({
      ...prev,
      conditions: found.conditions.map((c) => ({
        ...c,
        id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      })),
    }));
    set({ advancedSearchOpen: true, saveSearchModalOpen: false });
    get().showToast(`已应用搜索条件：${found.name}`);
  },

  deleteSavedSearch: (id) =>
    set((s) => ({
      savedSearches: s.savedSearches.filter((x) => x.id !== id),
    })),

  selectEnvironment: (id) => {
    const env = get().environments.find((e) => e.id === id);
    set({ activeEnvId: id });
    get().showToast(env ? `已切换环境：${env.name}` : '已切换为无环境');
  },

  addEnvironment: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const nextEnv: WorkbenchEnvironment = {
      id: `env_${Date.now()}`,
      name: trimmed,
      variables: {},
    };
    set((s) => ({
      environments: [...s.environments, nextEnv],
      activeEnvId: nextEnv.id,
    }));
    get().showToast(`已新建并启用环境：${trimmed}`);
  },

  setNotificationPopoverOpen: (open) =>
    set((s) => ({
      notificationPopoverOpen: open,
      notifications: open ? s.notifications.map((n) => ({ ...n, read: true })) : s.notifications,
    })),

  toggleNotificationsMuted: () =>
    set((s) => {
      const next = !s.notificationsMuted;
      get().showToast(next ? '已静音通知提醒' : '已开启通知提醒');
      return { notificationsMuted: next };
    }),

  clearNotifications: () => set({ notifications: [] }),

  setCommunityModalOpen: (open) => set({ communityModalOpen: open }),

  setShortcutsModalOpen: (open) => set({ shortcutsModalOpen: open }),

  toggleQuickbarFeature: (id, label) =>
    set((s) => {
      const nextVal = !s.quickbarToggles[id];
      get().showToast(nextVal ? `已开启${label}` : `已关闭${label}`);
      return {
        quickbarToggles: { ...s.quickbarToggles, [id]: nextVal },
      };
    }),

  setInterceptionModalTab: (tab) => set({ interceptionModalTab: tab }),

  saveInterceptionConfig: async (cfg) => {
    const saved = await api.setInterceptionConfig(cfg);
    set({ interceptionConfig: saved });
  },

  resolveBreakpoint: async (res) => {
    await api.resolveBreakpoint(res);
    set((s) => ({
      pendingBreakpoints: s.pendingBreakpoints.filter((h) => h.hitId !== res.hitId),
    }));
  },

  setSecondaryProxy: async (rawURL) => {
    try {
      const st = await api.setSecondaryProxy(rawURL);
      const prefs = await api.getPrefs();
      set({ proxyStatus: st, prefs });
      get().showToast(rawURL.trim() ? `二级代理已设置为 ${rawURL}` : '已关闭二级代理');
    } catch (err: any) {
      get().showToast(`二级代理设置失败: ${err?.message ?? err}`);
    }
  },

  toggleAlwaysOnTop: () =>
    set((s) => {
      const next = !s.alwaysOnTop;
      get().showToast(next ? '已开启窗口置顶模式' : '已取消窗口置顶');
      return { alwaysOnTop: next };
    }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setMcpModalOpen: (open) => set({ mcpModalOpen: open }),
  removeMcpClient: (id) =>
    set((s) => ({ mcpClients: s.mcpClients.filter((c) => c.id !== id) })),
  setPortModalOpen: (open) => set({ portModalOpen: open }),
  setQuickbarModalOpen: (open) => set({ quickbarModalOpen: open }),
  setQuickbarItems: (items) => set({ quickbarItems: items }),
  setEditReplayRecord: (rec) => set({ editReplayRecord: rec }),
  setNoteModalRecord: (item) => set({ noteModalRecord: item }),
  openBookmarkHostModal: (payload) => set({ bookmarkHostModal: payload }),
  closeBookmarkHostModal: () => set({ bookmarkHostModal: null }),
  openAddBookmarkModal: (payload) => set({ addBookmarkModal: payload }),
  closeAddBookmarkModal: () => set({ addBookmarkModal: null }),

  toggleGlobalRewrite: async () => {
    const next = !get().rewriteConfig.globalEnabled;
    const cfg = await api.setRewriteGlobalEnabled(next);
    set((s) => ({
      rewriteConfig: cfg,
      proxyStatus: { ...s.proxyStatus, rewriteEnabled: cfg.globalEnabled },
    }));
    get().showToast(cfg.globalEnabled ? '已启用全局重写' : '已暂停全局重写');
  },

  openRewriteManager: (draft = null) =>
    set({
      rewriteModalOpen: true,
      rewriteDraftRule: draft,
    }),

  closeRewriteManager: () =>
    set({
      rewriteModalOpen: false,
      rewriteDraftRule: null,
      rewriteTypePickerOpen: false,
      rewriteTypePickerFolderId: '',
    }),

  openRewriteTypePicker: (folderId = '') =>
    set({
      rewriteModalOpen: true,
      rewriteTypePickerOpen: true,
      rewriteTypePickerFolderId: folderId,
    }),

  closeRewriteTypePicker: () =>
    set({ rewriteTypePickerOpen: false, rewriteTypePickerFolderId: '' }),

  createRewriteFromRecord: (rec) => {
    const draft: RewriteRule = {
      id: '',
      folderId: '',
      name: `重写 ${rec.host}${rec.path}`.slice(0, 48),
      isEnabled: true,
      order: get().rewriteConfig.rules.length,
      method: rec.method || '',
      url: rec.url.split('?')[0] + '*',
      wildcard: true,
      action: {
        type: 4, // ModifyResponse by default
        headers: [],
        body: { type: 1, payload: '' },
        modifies: [
          {
            id: `mod_${Date.now()}`,
            type: 0,
            isEnabled: true,
            modify: { pattern: '', replacement: '', regex: false, caseSensitive: false },
          },
        ],
      },
    };
    set({ rewriteRuleModalOpen: true, rewriteRuleDraft: draft });
  },

  openRewriteRuleModal: (draft) =>
    set({ rewriteRuleModalOpen: true, rewriteRuleDraft: draft }),

  closeRewriteRuleModal: () => set({ rewriteRuleModalOpen: false, rewriteRuleDraft: null }),

  setRewriteConfig: (cfg) =>
    set((s) => ({
      rewriteConfig: { ...cfg, folders: cfg.folders ?? [], rules: cfg.rules ?? [] },
      proxyStatus: { ...s.proxyStatus, rewriteEnabled: cfg.globalEnabled },
    })),

  setCAModalOpen: (open) => set({ caModalOpen: open }),
  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  toggleWorkbenchVisible: async () => {
    await get().updatePrefs({ workbenchVisible: !get().prefs.workbenchVisible });
  },

  toggleSplitDirection: async () => {
    const next = get().prefs.splitDirection === 'vertical' ? 'horizontal' : 'vertical';
    await get().updatePrefs({ splitDirection: next });
  },

  updatePrefs: async (patch) => {
    const next = { ...get().prefs, ...patch };
    applyThemeTokens(next);
    set({ prefs: next });
    try {
      const saved = await api.updatePrefs(next);
      set({ prefs: saved });
    } catch {
      // keep optimistic UI state
    }
  },

  showToast: (msg) => {
    set({ toast: msg });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), msg.length > 24 ? 4800 : 2400);
  },
}));

export function applyThemeTokens(prefs: AppPrefs) {
  const root = document.documentElement;
  root.setAttribute('data-theme', prefs.themeMode || 'dark');
  const raw = prefs.accentColor?.trim();
  const normalized = !raw || raw.toUpperCase() === '#E59838' ? '#eab242' : raw;
  root.style.setProperty('--accent', normalized);
  root.style.setProperty('--accent-hover', normalized);
}

const hot = (import.meta as ImportMeta & { hot?: { decline: () => void } }).hot;
if (hot) {
  hot.decline();
}
