import { create } from 'zustand';
import { api } from '../services/api';
import { resolveRestProxy } from '../lib/restProxy';
import { encodeUtf8Base64 } from '../lib/utf8Base64';
import { activeWorkspaceEnvVars } from '../lib/workspaceEnv';
import type {
  AppPrefs,
  AuthState,
  EntitlementSnapshot,
  UpgradePromptState,
  BreakpointHit,
  BreakpointResolution,
  BreakpointRule,
  DebugSessionMeta,
  EnvVarItem,
  Environment,
  GatewayAction,
  GatewayLayer,
  GatewayRule,
  FilterQuery,
  HeaderEntry,
  InterceptionConfig,
  MirrorRewriteMode,
  MirrorRule,
  SSLProxyProfile,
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
import {
  SSL_PROFILE_BYPASS_APPLE,
  defaultSSLProxyProfiles,
  ensureSSLProxyProfiles,
} from '../types/models';
import {
  buildMultipartBody,
  ensureBuiltinHeaders,
  parseFormParts,
  urlencodeRowsToBody,
} from '../lib/restHeaders';
import { mergeHeaderRows, mergeScripts } from '../lib/collectionInherit';

function noteTrialExpiry(snap: EntitlementSnapshot, showToast: (msg: string) => void) {
  try {
    if (snap.source === 'trial') {
      localStorage.setItem('askable.planSource', 'trial');
      localStorage.removeItem('askable.trialEndedToast');
      return;
    }
    if (localStorage.getItem('askable.planSource') === 'trial' && snap.plan === 'free') {
      localStorage.setItem('askable.planSource', 'free');
      if (localStorage.getItem('askable.trialEndedToast') !== '1') {
        localStorage.setItem('askable.trialEndedToast', '1');
        showToast('试用已结束');
      }
      return;
    }
    if (snap.source) localStorage.setItem('askable.planSource', snap.source);
  } catch {
    // Ignore storage failures in restricted webviews.
  }
}

export type RestBodyType =
  | 'none'
  | 'json'
  | 'text'
  | 'xml'
  | 'yaml'
  | 'raw'
  | 'form-data'
  | 'urlencoded'
  | 'file';

export type ToastVariant = 'default' | 'error';

export type RestReqSubTab =
  | 'params'
  | 'body'
  | 'headers'
  | 'script'
  | 'auth'
  | 'docs'
  | 'settings';

export type RestApiKind = 'http' | 'raw' | 'websocket' | 'grpc';

export const DEFAULT_RAW_HTTP_MESSAGE = `GET / HTTP/1.1
User-Agent: Askable/1.0
`;

export interface RestTabState {
  id: string;
  kind: 'rest';
  title: string;
  /** AskableDesign: HTTP e8e3 / HTTP (Raw) e851 / WebSocket / gRPC. */
  apiKind?: RestApiKind;
  method: string;
  url: string;
  /** gRPC: proto source mode — 服务反射 / 本地文件 / 规范文件. */
  grpcProtoSource?: 'reflection' | 'local' | 'spec';
  /** gRPC: selected proto file display name / path. */
  grpcProtoPath?: string;
  /** gRPC local file: proto --proto_path directories. */
  grpcImportPaths?: string[];
  /** gRPC: fully-qualified method, e.g. package.Service/Method. */
  grpcMethod?: string;
  /** gRPC: discovered services from proto / reflection (session). */
  grpcServices?: Array<{
    name: string;
    methods: Array<string | { name: string; clientStreaming?: boolean; serverStreaming?: boolean }>;
  }>;
  /** gRPC: encode/decode bytes fields as Base64 (official setting). */
  grpcBytesBase64?: boolean;
  /** gRPC call transcript (session only). */
  grpcMessages?: Array<{ id: string; dir: 'in' | 'out' | 'sys'; text: string; at: number }>;
  /** Query / form params (官方「参数」). */
  params: HeaderEntry[];
  headers: HeaderEntry[];
  bodyType: RestBodyType;
  body: string;
  /** Body type = 文件 */
  bodyFileName?: string;
  bodyFileSize?: number;
  scriptEnabled: boolean;
  script: string;
  /** inherit | none | basic | bearer | apikey | digest */
  authType: string;
  authUser: string;
  authPass: string;
  authToken: string;
  authKey: string;
  authValue: string;
  docs: string;
  protocol: string;
  redirectMax: number;
  proxyMode: 'none' | 'debug' | 'system';
  autoSaveHistory: boolean;
  useCookie: boolean;
  /** Inject Askable-Id request header for correlating hits. */
  askableIdEnabled?: boolean;
  /** Verify TLS certificates on HTTPS (REST send). */
  sslVerify?: boolean;
  /** When param value is empty, omit `=` in the query string. */
  omitParamEquals?: boolean;
  /** Hide builtin (internal) headers — official eye toggle. */
  hideDisabledHeaders: boolean;
  headerEditMode?: 'table' | 'text';
  paramEditMode?: 'table' | 'text';
  /** API Key placement: header (default) or query. */
  authApiKeyIn?: 'header' | 'query';
  /** Optional Digest overrides (empty = use WWW-Authenticate challenge). */
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  bodyFileMime?: string;
  reqSubTab: RestReqSubTab;
  loading: boolean;
  response: RestHTTPOutput | null;
  /** Unsaved edits — yellow tab dot until saved to a collection. */
  dirty?: boolean;
  /** Collection folder name after save (breadcrumb `folder / title`). */
  collectionFolder?: string;
  /** Saved API request id in workspace collections. */
  savedRequestId?: string;
  /** Official URL-bar「跟随调试」— send through debug proxy when enabled. */
  followDebug?: boolean;
  /** WebSocket ping interval in seconds; 0 = disabled. Official default 30. */
  wsPingIntervalSec?: number;
  /** In-tab WebSocket transcript (kept across view remount; not saved to collection). */
  wsMessages?: Array<{ id: string; dir: 'in' | 'out' | 'sys'; text: string; at: number }>;
}

export const DEFAULT_REST_SCRIPT = `# API Docs: https://askable.com/docs/capture/addons

from askable import *

def onRequest(context, request):
  # Print url to console
  # print('request url ' + context.url)

  # Update or add a query parameter
  # request.queries['foo'] = 'bar'

  # Update or add a http header
  # request.headers['foo'] = 'bar'

  # Replace http body with a text
  # request.body = 'Hello World'

  # Map with a local file
  # request.body.file('~/Desktop/body.json')

  # Convert to dict if the body is a JSON
  # request.body.jsonify()
  # Update the JSON content
  # request.body['foo'] = 'bar'

  # Done
  return request

def onResponse(context, response):
  # Update status code
  # response.code = 404

  # APIs are same as \`onRequest\`

  # Done
  return response
`;

/** Official collection folder Tab — opened by clicking a directory in 集合. */
export interface CollectionTabState {
  id: string;
  kind: 'collection';
  /** Folder / collection name (tab title + breadcrumb). */
  title: string;
  folder: string;
  overview: string;
  params: HeaderEntry[];
  headers: HeaderEntry[];
  scriptEnabled: boolean;
  script: string;
  authType: string;
  authUser: string;
  authPass: string;
  authToken: string;
  authKey: string;
  authValue: string;
  authApiKeyIn?: 'header' | 'query';
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  dirty?: boolean;
  subTab?: 'overview' | 'params' | 'headers' | 'script' | 'auth';
}

/** Official Protobuf 规范文件 Tab — new / edit .proto under app dataDir/specs. */
export interface ProtoTabState {
  id: string;
  kind: 'proto';
  /** Display + file name, e.g. 未命名.proto */
  title: string;
  content: string;
  /** Last saved content snapshot (for 重置). */
  savedContent?: string;
  dirty?: boolean;
  /** Spec folder after first save. */
  folder?: string;
  /** Persisted file id. */
  savedFileId?: string;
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

/** Official multi-session tab — frozen snapshot of traffic records. */
export interface SessionTabState {
  id: string;
  kind: 'session';
  title: string;
  items: TrafficSummary[];
  details: Record<string, TrafficRecord>;
  detailOrder?: string[];
  createdAt: number;
  parkedSessionId?: string;
  historySessionId?: string;
  loading?: boolean;
}

export interface McpClientInstance {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  connectedAt: string;
}

/** Official environment editor Tab — opened by clicking an environment in 环境变量. */
export interface EnvTabState {
  id: string;
  kind: 'env';
  envId: string;
  title: string;
  color?: string;
  isGlobal?: boolean;
  items: EnvVarItem[];
  dirty: boolean;
}

export type WorkspaceTab =
  | CaptureTabState
  | FavoritesTabState
  | SessionTabState
  | RestTabState
  | CollectionTabState
  | ProtoTabState
  | EnvTabState;

export type ActiveNav = 'capture' | 'collections' | 'environments' | 'history' | 'mobile' | 'tools';

export type AutoHighlightColorId = 'red' | 'yellow' | 'green' | 'blue' | 'cyan' | 'strike';

export interface AutoHighlightRule {
  methods: string[];
  statusClasses: string[];
  types: string[];
  interceptors: string[];
}

export interface AutoHighlightConfig {
  enabled: boolean;
  /** Active color tab being edited in the modal. */
  activeColor: AutoHighlightColorId;
  rules: Record<AutoHighlightColorId, AutoHighlightRule>;
}

const emptyAutoRule = (): AutoHighlightRule => ({
  methods: [],
  statusClasses: [],
  types: [],
  interceptors: [],
});

export const defaultAutoHighlightConfig = (): AutoHighlightConfig => ({
  enabled: false,
  activeColor: 'red',
  rules: {
    red: emptyAutoRule(),
    yellow: emptyAutoRule(),
    green: emptyAutoRule(),
    blue: emptyAutoRule(),
    cyan: emptyAutoRule(),
    strike: emptyAutoRule(),
  },
});

const AUTO_HL_STORAGE_KEY = 'askable.autoHighlight.v1';
const MARK_READ_STORAGE_KEY = 'askable.highlightMarkAsRead';

function loadAutoHighlightConfig(): AutoHighlightConfig {
  try {
    const raw = localStorage.getItem(AUTO_HL_STORAGE_KEY);
    if (!raw) return defaultAutoHighlightConfig();
    const parsed = JSON.parse(raw) as Partial<AutoHighlightConfig>;
    const base = defaultAutoHighlightConfig();
    return {
      enabled: Boolean(parsed.enabled),
      activeColor: parsed.activeColor || 'red',
      rules: { ...base.rules, ...(parsed.rules || {}) },
    };
  } catch {
    return defaultAutoHighlightConfig();
  }
}

function loadHighlightMarkAsRead(): boolean {
  try {
    const raw = localStorage.getItem(MARK_READ_STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

const AUTO_HL_TYPE_MAP: Record<string, string[]> = {
  JSON: ['json'],
  HTML: ['html'],
  XML: ['xml'],
  YAML: ['text'],
  JS: ['js'],
  CSS: ['css'],
  文本: ['text', 'unknown'],
  图片: ['image'],
  音频: ['media'],
  视频: ['media'],
};

const AUTO_HL_COLOR_ORDER: AutoHighlightColorId[] = [
  'red',
  'yellow',
  'green',
  'blue',
  'cyan',
  'strike',
];

function matchAutoHighlightColor(
  item: TrafficSummary,
  cfg: AutoHighlightConfig
): string | undefined {
  const method = (item.method || '').toUpperCase();
  const code = item.statusCode || 0;
  const statusClass =
    code >= 100 && code < 200
      ? '1xx'
      : code >= 200 && code < 300
        ? '2xx'
        : code >= 300 && code < 400
          ? '3xx'
          : code >= 400 && code < 500
            ? '4xx'
            : code >= 500 && code < 600
              ? '5xx'
              : '';
  const media = (item.mediaCategory || '').toLowerCase();
  const hitRules = item.matchedRuleNames || [];

  for (const color of AUTO_HL_COLOR_ORDER) {
    const rule = cfg.rules[color];
    if (!rule) continue;
    const hasAny =
      rule.methods.length > 0 ||
      rule.statusClasses.length > 0 ||
      rule.types.length > 0 ||
      rule.interceptors.length > 0;
    if (!hasAny) continue;

    if (rule.methods.length > 0 && !rule.methods.map((m) => m.toUpperCase()).includes(method)) {
      continue;
    }
    if (rule.statusClasses.length > 0 && (!statusClass || !rule.statusClasses.includes(statusClass))) {
      continue;
    }
    if (rule.types.length > 0) {
      const ok = rule.types.some((t) => (AUTO_HL_TYPE_MAP[t] || []).includes(media));
      if (!ok) continue;
    }
    if (rule.interceptors.length > 0) {
      const keys = rule.interceptors.map((x) => x.toLowerCase());
      const ok = hitRules.some((name) => {
        const n = name.toLowerCase();
        return keys.some((k) => n.includes(k) || (k === '镜像' && n.includes('mirror')) || (k === '网关' && n.includes('gateway')) || (k === '重写' && n.includes('rewrite')) || (k === '断点' && n.includes('break')) || (k === '脚本' && n.includes('script')));
      });
      // Also treat hasRewriteHit / interception loosely when names missing.
      if (!ok && !(item.hasRewriteHit && keys.some((k) => k.includes('重写') || k === 'rewrite'))) {
        continue;
      }
    }
    return color;
  }
  return undefined;
}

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
  inspectorMaximized: boolean;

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
  deviceQrModalOpen: boolean;
  quickbarModalOpen: boolean;
  quickbarItems: string[];
  editReplayRecord: TrafficRecord | null;
  /** Official「重发选项」dialog target record ids. */
  replayOptionsModal: { ids: string[] } | null;
  noteModalRecord: { id: string; note: string } | null;
  /** 查看 → URL / 二维码 / 生成代码 / IP查询 */
  viewModal:
    | { kind: 'url'; url: string }
    | { kind: 'qrcode'; url: string }
    | { kind: 'ip-lookup'; query?: string }
    | { kind: 'codegen'; recordId: string; url: string }
    | {
        kind: 'codegen-rest';
        method: string;
        url: string;
        headers: HeaderEntry[];
        body: string;
      }
    | null;
  /** 对比池弹窗 */
  compareOpen: boolean;
  comparePool: TrafficSummary[];
  compareLeftId: string | null;
  compareRightId: string | null;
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
  /** Official「保存API」dialog — add traffic / REST request to API collection. */
  saveApiModal: {
    recordId?: string;
    restTabId?: string;
    defaultName: string;
    method: string;
    url: string;
    headers?: HeaderEntry[];
    body?: string;
    /** Pre-select collection folder when re-saving / closing dirty tab. */
    initialFolder?: string;
    /** Closing a dirty REST tab — show「不保存」and close tab after save/discard. */
    closeTabAfter?: boolean;
    showDiscard?: boolean;
  } | null;
  /** Closing a dirty collection tab — confirm save/discard. */
  collectionUnsavedCloseId: string | null;
  /** Closing a dirty environment tab — confirm save/discard. */
  envUnsavedCloseId: string | null;
  /** Official「保存文件」dialog for Protobuf 规范文件 tabs. */
  saveProtoModal: {
    protoTabId: string;
    defaultName: string;
    initialFolder?: string;
    closeTabAfter?: boolean;
    showDiscard?: boolean;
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
  accountModalOpen: boolean;
  authState: AuthState;
  entitlementSnapshot: EntitlementSnapshot;
  upgradePrompt: UpgradePromptState | null;
  toast: { message: string; variant: ToastVariant } | null;

  init: () => Promise<void>;
  refreshTraffic: () => Promise<void>;
  selectRecord: (id: string | null, openInspector?: boolean) => Promise<void>;
  setSelectedIds: (ids: string[]) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorMaximized: (maximized: boolean) => void;
  setFilterQuery: (updater: (prev: FilterQuery) => FilterQuery) => Promise<void>;
  resetFilterQuery: () => Promise<void>;
  setAdvancedSearchOpen: (open: boolean) => void;
  setActiveNav: (nav: ActiveNav) => void;
  setActiveTab: (id: string) => void;
  openFavoritesTab: () => void;
  openNewRestTab: (seed?: Partial<RestTabState>) => void;
  /** Open a new unsaved Protobuf 规范文件 Tab. */
  openNewProtoTab: (seed?: Partial<ProtoTabState>) => void;
  updateProtoTab: (id: string, patch: Partial<ProtoTabState>) => void;
  openSaveProtoModal: (payload: {
    protoTabId: string;
    defaultName: string;
    initialFolder?: string;
    closeTabAfter?: boolean;
    showDiscard?: boolean;
  }) => void;
  closeSaveProtoModal: () => void;
  /** Open (or focus) an environment editor Tab. */
  /** Open (or focus) an environment editor Tab. */
  openEnvironmentTab: (env: Environment) => void;
  updateEnvTab: (id: string, patch: Partial<EnvTabState>) => void;
  saveEnvTab: (id: string) => Promise<void>;
  resetEnvTab: (id: string) => void;
  /** Open (or focus) a collection folder Tab. */
  openCollectionTab: (folder: string) => Promise<void>;
  updateCollectionTab: (id: string, patch: Partial<CollectionTabState>) => void;
  saveCollectionTab: (id: string) => Promise<void>;
  /** Official「添加到 → 新会话」— copy selected records into a new session tab (live list unchanged). */
  createSessionFromIds: (
    ids: string[],
    opts?: { switchTo?: boolean; toast?: boolean }
  ) => Promise<string>;
  /** Official tab menu「新会话」— migrate all live list items into a new session tab and clear live. */
  migrateLiveToNewSession: () => Promise<string>;
  /** Official session tab「激活会话」— load session into live 调试 tab. */
  activateSession: (sessionId: string) => Promise<void>;
  /** Open a persisted debug history session in a new SessionTabState tab. */
  openDebugHistorySession: (meta: DebugSessionMeta) => Promise<void>;
  /** Resolve a record's full detail for the active tab (cache -> history on-demand -> live capture). */
  resolveRecordDetail: (id: string) => Promise<TrafficRecord | null>;
  /** Close tab. Dirty REST/collection tabs prompt unless `force`. */
  closeTab: (id: string, opts?: { force?: boolean }) => void;
  updateRestTab: (id: string, patch: Partial<RestTabState>) => void;
  updateSessionTab: (id: string, patch: Partial<Pick<SessionTabState, 'title' | 'items' | 'details' | 'loading'>>) => void;
  sendRestTab: (id: string) => Promise<void>;

  toggleProxy: () => Promise<void>;
  setPort: (port: number) => Promise<void>;
  setDisplayHost: (host: string) => Promise<void>;
  toggleSystemProxy: () => Promise<void>;
  toggleRecording: () => Promise<void>;
  clearTraffic: (targetTabId?: string) => Promise<void>;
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
  setHighlight: (ids: string[], color: string, opts?: { silent?: boolean }) => Promise<void>;
  /** Official「高亮 → 标记已阅」— viewing detail clears highlight when enabled (default on). */
  highlightMarkAsRead: boolean;
  setHighlightMarkAsRead: (on: boolean) => void;
  autoHighlightOpen: boolean;
  setAutoHighlightOpen: (open: boolean) => void;
  autoHighlight: AutoHighlightConfig;
  setAutoHighlight: (patch: Partial<AutoHighlightConfig>) => void;
  /** Record ids cleared by「标记已阅」so auto-highlight won't re-apply this session. */
  highlightReadIds: Record<string, true>;
  setNote: (id: string, note: string) => Promise<void>;
  replayRecord: (id: string) => Promise<void>;
  replayEdited: (method: string, url: string, headers: HeaderEntry[], body: string) => Promise<void>;
  copyCURL: (id: string) => Promise<void>;

  togglePinnedApp: (appKey: string) => void;
  togglePinnedDomain: (host: string) => void;
  togglePinnedDevice: (device: string) => void;
  toggleColumn: (colId: string) => void;
  setVisibleColumns: (cols: string[]) => void;
  resetColumns: () => void;
  toggleZenMode: () => void;
  toggleAlwaysOnTop: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMcpModalOpen: (open: boolean) => void;
  removeMcpClient: (id: string) => void;
  setPortModalOpen: (open: boolean) => void;
  setDeviceQrModalOpen: (open: boolean) => void;
  setQuickbarModalOpen: (open: boolean) => void;
  setQuickbarItems: (items: string[]) => void;
  setEditReplayRecord: (rec: TrafficRecord | null) => void;
  setReplayOptionsModal: (payload: { ids: string[] } | null) => void;
  setNoteModalRecord: (item: { id: string; note: string } | null) => void;
  setViewModal: (modal: AppState['viewModal']) => void;
  setCompareOpen: (open: boolean) => void;
  /** 对比两者：池重置为这两条并打开 */
  compareBoth: (rows: TrafficSummary[]) => Promise<void>;
  /** 添加到对比池并打开（已有条目保留） */
  addToComparePool: (rows: TrafficSummary[]) => Promise<void>;
  setCompareSide: (id: string, side: 'left' | 'right' | null) => void;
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
  openSaveApiModal: (payload: {
    recordId?: string;
    restTabId?: string;
    defaultName: string;
    method: string;
    url: string;
    headers?: HeaderEntry[];
    body?: string;
    initialFolder?: string;
    closeTabAfter?: boolean;
    showDiscard?: boolean;
  }) => void;
  closeSaveApiModal: () => void;
  openCollectionUnsavedClose: (tabId: string) => void;
  closeCollectionUnsavedClose: () => void;
  closeEnvUnsavedClose: () => void;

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
  updateDownload: string;
  updateModalOpen: boolean;
  aboutModalOpen: boolean;
  updateStatus: import('../types/models').UpdateStatus;
  setUpdateModalOpen: (open: boolean) => void;
  setAboutModalOpen: (open: boolean) => void;
  applyUpdateStatus: (status: import('../types/models').UpdateStatus) => void;
  quickbarToggles: Record<string, boolean>;
  toggleQuickbarFeature: (id: string, label: string) => void;

  // Proxy interception (Breakpoint, Gateway, Mirror, Throttling, SSL, Turbo, Incognito, Secondary Proxy)
  interceptionConfig: InterceptionConfig;
  pendingBreakpoints: BreakpointHit[];
  reverseProxyModalOpen: boolean;
  setReverseProxyModalOpen: (open: boolean) => void;
  reportInboxOpen: boolean;
  setReportInboxOpen: (open: boolean) => void;
  accessTokenOpen: boolean;
  setAccessTokenOpen: (open: boolean) => void;
  interceptionModalTab: 'breakpoint' | 'gateway' | 'mirror' | 'throttle' | 'proxy_chain' | null;
  setInterceptionModalTab: (tab: 'breakpoint' | 'gateway' | 'mirror' | 'throttle' | 'proxy_chain' | null) => void;
  saveInterceptionConfig: (cfg: InterceptionConfig) => Promise<void>;
  resolveBreakpoint: (res: BreakpointResolution) => Promise<void>;
  /** Official breakpoint rule manager + create/edit form (stacked internal modals). */
  breakpointManagerOpen: boolean;
  breakpointForm: {
    mode: 'create' | 'edit';
    draft: BreakpointRule;
  } | null;
  breakpointFolderFormOpen: boolean;
  breakpointSearch: string;
  openBreakpointManager: () => void;
  closeBreakpointManager: () => void;
  openBreakpointCreate: (seed?: Partial<BreakpointRule>) => void;
  openBreakpointEdit: (ruleId: string) => void;
  closeBreakpointForm: () => void;
  setBreakpointFolderFormOpen: (open: boolean) => void;
  setBreakpointSearch: (q: string) => void;
  /** Official gateway rule manager + create/edit form (stacked internal modals). */
  gatewayManagerOpen: boolean;
  gatewayForm: {
    mode: 'create' | 'edit';
    draft: GatewayRule;
  } | null;
  gatewayFolderFormOpen: boolean;
  gatewaySearch: string;
  gatewayTypePickerOpen: boolean;
  gatewayTypePickerFolder: string;
  openGatewayManager: () => void;
  closeGatewayManager: () => void;
  openGatewayCreate: (seed?: Partial<GatewayRule>) => void;
  openGatewayEdit: (ruleId: string) => void;
  closeGatewayForm: () => void;
  setGatewayFolderFormOpen: (open: boolean) => void;
  setGatewaySearch: (q: string) => void;
  openGatewayTypePicker: (folder?: string) => void;
  closeGatewayTypePicker: () => void;
  createGatewayRuleFromTraffic: (
    action: GatewayAction,
    layer: GatewayLayer,
    host: string,
    port: string
  ) => Promise<void>;
  /** Official mirror rule manager + create/edit form (stacked internal modals). */
  mirrorManagerOpen: boolean;
  mirrorForm: {
    mode: 'create' | 'edit';
    draft: MirrorRule;
  } | null;
  mirrorFolderFormOpen: boolean;
  mirrorSearch: string;
  openMirrorManager: () => void;
  closeMirrorManager: () => void;
  openMirrorCreate: (seed?: Partial<MirrorRule>) => void;
  openMirrorEdit: (ruleId: string) => void;
  closeMirrorForm: () => void;
  setMirrorFolderFormOpen: (open: boolean) => void;
  setMirrorSearch: (q: string) => void;
  createMirrorRuleFromTraffic: (host: string) => Promise<void>;
  /** Official SSL 代理 list + create/edit form. */
  sslProxyManagerOpen: boolean;
  sslProxyForm: {
    mode: 'create' | 'edit';
    draft: SSLProxyProfile;
  } | null;
  sslProxySearch: string;
  openSSLProxyManager: () => void;
  closeSSLProxyManager: () => void;
  openSSLProxyCreate: (seed?: Partial<SSLProxyProfile>) => void;
  openSSLProxyEdit: (profileId: string) => void;
  closeSSLProxyForm: () => void;
  setSSLProxySearch: (q: string) => void;
  addHostToSSLProxyProfile: (profileId: string, host: string) => Promise<void>;
  setSecondaryProxy: (rawURL: string) => Promise<void>;
  setSettingsModalOpen: (open: boolean) => void;
  setAccountModalOpen: (open: boolean) => void;
  startLogin: (target?: 'shiguang' | 'github' | 'google' | 'register' | 'forgot_password') => Promise<void>;
  loginWithPassword: (username: string, password: string) => Promise<void>;
  cancelLogin: () => Promise<void>;
  refreshAuthUserInfo: () => Promise<void>;
  refreshEntitlementSnapshot: () => Promise<void>;
  openUpgradePrompt: (prompt: UpgradePromptState) => void;
  closeUpgradePrompt: () => void;
  logout: () => Promise<void>;
  toggleWorkbenchVisible: () => Promise<void>;
  toggleSplitDirection: () => Promise<void>;
  updatePrefs: (patch: Partial<AppPrefs>) => Promise<void>;
  showToast: (msg: string, opts?: { variant?: ToastVariant }) => void;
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

export function parseQueryParamsFromUrl(raw: string): HeaderEntry[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    const out: HeaderEntry[] = [];
    u.searchParams.forEach((value, key) => {
      out.push({ key, value });
    });
    return out;
  } catch {
    const qIdx = trimmed.indexOf('?');
    if (qIdx < 0) return [];
    const hashIdx = trimmed.indexOf('#', qIdx);
    const search = hashIdx >= 0 ? trimmed.slice(qIdx + 1, hashIdx) : trimmed.slice(qIdx + 1);
    if (!search) return [];
    const out: HeaderEntry[] = [];
    new URLSearchParams(search).forEach((value, key) => {
      out.push({ key, value });
    });
    return out;
  }
}

export function applyParamsToUrl(
  raw: string,
  params: HeaderEntry[],
  opts?: { omitEquals?: boolean }
): string {
  const enabled = (params || []).filter((p) => !p.disabled && String(p.key || '').trim());
  const omitEquals = Boolean(opts?.omitEquals);
  const encodePair = (key: string, value: string) => {
    const k = encodeURIComponent(key);
    if (omitEquals && value === '') return k;
    return `${k}=${encodeURIComponent(value)}`;
  };
  try {
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw.trim());
    const u = new URL(hasScheme ? raw : `https://${raw}`);
    const base = `${u.origin}${u.pathname}`;
    const q = enabled.map((p) => encodePair(p.key.trim(), p.value ?? '')).join('&');
    const next = q ? `${base}?${q}${u.hash || ''}` : `${base}${u.hash || ''}`;
    if (!hasScheme) {
      return next.replace(/^https:\/\//, '');
    }
    return next;
  } catch {
    const base = raw.split('?')[0] || raw;
    if (enabled.length === 0) return base;
    const q = enabled.map((p) => encodePair(p.key.trim(), p.value ?? '')).join('&');
    return `${base}?${q}`;
  }
}

/** Strip // line comments from JSON body before send (official JSON注释). */
export function stripJSONComments(raw: string, enabled: boolean): string {
  if (!enabled) return raw;
  const lines = String(raw || '').split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//')) continue;
    // strip trailing // comments outside strings (best-effort)
    let out = '';
    let inStr = false;
    let esc = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) {
        out += ch;
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        out += ch;
        continue;
      }
      if (ch === '/' && line[i + 1] === '/') break;
      out += ch;
    }
    kept.push(out);
  }
  // Remove dangling commas before } or ] (best-effort, mirrors official behaviour).
  let text = kept.join('\n');
  text = text.replace(/,(\s*[}\]])/g, '$1');
  return text;
}

/** Replace `{{var}}` with active environment values. */
export function expandEnvVars(input: string, vars: Record<string, string> | undefined): string {
  if (!input || !vars) return input;
  return String(input).replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, name: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) return String(vars[name] ?? '');
    return `{{${name}}}`;
  });
}

function bodyToUrlencodeRowsSafe(body: string): HeaderEntry[] {
  const raw = String(body || '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((p) => ({
        key: String(p?.key ?? ''),
        value: String(p?.value ?? ''),
        disabled: Boolean(p?.disabled),
      }));
    }
  } catch {
    /* form string */
  }
  if (raw.includes('=')) {
    const rows: HeaderEntry[] = [];
    try {
      new URLSearchParams(raw).forEach((value, key) => rows.push({ key, value }));
      return rows;
    } catch {
      /* fallthrough */
    }
  }
  return raw.split(/\r?\n/).flatMap((line) => {
    let disabled = false;
    let s = line.trim();
    if (!s) return [];
    if (s.startsWith('//')) {
      disabled = true;
      s = s.slice(2).trim();
    }
    const eq = s.indexOf('=');
    const colon = s.indexOf(':');
    const idx = eq >= 0 ? eq : colon;
    if (idx < 0) return [{ key: s, value: '', disabled }];
    return [{ key: s.slice(0, idx).trim(), value: s.slice(idx + 1).trim(), disabled }];
  });
}

/** Official Reqable default collection documentation (zh-CN). */
export const DEFAULT_COLLECTION_OVERVIEW = `欢迎使用集合文档。本页面用于维护 API 文档的准确性、一致性与可维护性。

## 集合概览

本节用于定义集合的范围与上下文，建议包含：

- API 端点的业务目标与使用场景。
- 核心能力及主要调用流程。
- 目标使用方（客户端、服务端、测试或集成方）。

## 最佳实践

- 在接口行为变更时同步更新文档。
- 为关键接口提供可复现的请求/响应示例。
- 明确记录常见错误码、触发条件与处理建议。
- 维护相关链接与参考资料（规范、变更记录、依赖文档）。

## Markdown 支持

文档可以使用 Markdown 编写，支持以下特性：

- **粗体** 与 *斜体* 文本。
- \`代码块\` 与语法高亮。
- 表格、列表与图片。
- Markdown [速查表](https://www.markdownguide.org/cheat-sheet/)。
`;

export const DEFAULT_COLLECTION_SCRIPT = DEFAULT_REST_SCRIPT;

let toastTimer: number | undefined;

export function parseGatewayHostPortFromUrl(raw: string): { host: string; port: string } {
  const url = raw.trim();
  if (!url) return { host: '', port: '' };
  try {
    const u = new URL(url.includes('://') ? url : `https://${url}`);
    let port = u.port;
    if (!port) {
      port = u.protocol === 'http:' || u.protocol === 'ws:' ? '80' : '443';
    }
    return { host: u.hostname, port };
  } catch {
    const withoutScheme = url.replace(/^[^:]*:\/\//, '');
    const hostPort = withoutScheme.split('/')[0] ?? '';
    const colon = hostPort.lastIndexOf(':');
    if (colon > 0 && hostPort.indexOf(']') < 0) {
      return { host: hostPort.slice(0, colon), port: hostPort.slice(colon + 1) };
    }
    return { host: hostPort.replace(/^\*/, ''), port: '' };
  }
}

export function normalizeGatewayRule(r: GatewayRule): GatewayRule {
  const layer: GatewayLayer = r.layer || 'L4';
  const matchType = r.matchType || 'domain';
  let entries = (r.entries ?? []).map((e) => ({ ...e }));
  if (entries.length === 0 && r.url?.trim()) {
    const { host, port } = parseGatewayHostPortFromUrl(r.url);
    if (host) entries = [{ enabled: true, host, port }];
  }
  return { ...r, layer, matchType, entries };
}

function normalizeMirrorMode(m?: MirrorRewriteMode): MirrorRewriteMode {
  return m === 'connect' || m === 'mirror' ? m : 'preserve';
}

export function normalizeMirrorRule(r: MirrorRule): MirrorRule {
  return {
    ...r,
    name: r.name || '未命名',
    domain: (r.domain || '').trim(),
    target: (r.target || '').trim(),
    hostHeader: normalizeMirrorMode(r.hostHeader),
    sni: normalizeMirrorMode(r.sni),
    certCN: normalizeMirrorMode(r.certCN),
  };
}

let trafficRefreshInFlight: Promise<void> | null = null;
let trafficRefreshDirty = false;
let trafficRefreshTimer: number | null = null;
let lastTrafficRefreshAt = 0;
let trafficVersion = 0;
let workbenchVersion = 0;
let lastTrafficQueryKey = '';
const TRAFFIC_REFRESH_MIN_INTERVAL_MS = 200;
const SESSION_TAB_DETAIL_LRU_CAP = 20;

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
  inspectorMaximized: false,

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
  updateDownload: '',
  updateModalOpen: false,
  aboutModalOpen: false,
  updateStatus: { phase: 'idle', current: '', percent: 0, message: '', canInstall: false, prompt: false },
  setUpdateModalOpen: (open) => set({ updateModalOpen: open }),
  setAboutModalOpen: (open) => set({ aboutModalOpen: open }),
  applyUpdateStatus: (status) => set({
    updateStatus: status,
    updateAvailable: status.phase === 'available' || status.phase === 'downloading' || status.phase === 'downloaded' || status.phase === 'installing',
    updateDownload: status.download || '',
    updateModalOpen: status.prompt ? true : get().updateModalOpen,
  }),
  quickbarToggles: {},
  interceptionConfig: ensureSSLProxyProfiles({
    sslProxyingEnabled: true,
    sslProxyActiveId: SSL_PROFILE_BYPASS_APPLE,
    sslProxyProfiles: defaultSSLProxyProfiles(),
    turboMode: false,
    incognitoMode: false,
    throttling: { enabled: false, latencyMs: 0, downloadKbps: 0, uploadKbps: 0 },
    gatewayEnabled: false,
    gatewayRules: [],
    mirrorEnabled: false,
    mirrorRules: [],
    breakpointEnabled: false,
    breakpointRules: [],
  }),
  pendingBreakpoints: [],
  reverseProxyModalOpen: false,
  setReverseProxyModalOpen: (open) => set({ reverseProxyModalOpen: open }),
  reportInboxOpen: false,
  setReportInboxOpen: (open) => set({ reportInboxOpen: open }),
  accessTokenOpen: false,
  setAccessTokenOpen: (open) => set({ accessTokenOpen: open }),
  interceptionModalTab: null,
  breakpointManagerOpen: false,
  breakpointForm: null,
  breakpointFolderFormOpen: false,
  breakpointSearch: '',
  gatewayManagerOpen: false,
  gatewayForm: null,
  gatewayFolderFormOpen: false,
  gatewaySearch: '',
  gatewayTypePickerOpen: false,
  gatewayTypePickerFolder: '',
  mirrorManagerOpen: false,
  mirrorForm: null,
  mirrorFolderFormOpen: false,
  mirrorSearch: '',
  sslProxyManagerOpen: false,
  sslProxyForm: null,
  sslProxySearch: '',
  portModalOpen: false,
  deviceQrModalOpen: false,
  quickbarModalOpen: false,
  quickbarItems: DEFAULT_QUICKBAR_ITEMS,
  highlightMarkAsRead: loadHighlightMarkAsRead(),
  autoHighlightOpen: false,
  autoHighlight: loadAutoHighlightConfig(),
  highlightReadIds: {},
  editReplayRecord: null,
  replayOptionsModal: null,
  noteModalRecord: null,
  viewModal: null,
  compareOpen: false,
  comparePool: [],
  compareLeftId: null,
  compareRightId: null,
  bookmarkHostModal: null,
  addBookmarkModal: null,
  saveApiModal: null,
  collectionUnsavedCloseId: null,
  envUnsavedCloseId: null,
  saveProtoModal: null,

  rewriteConfig: { globalEnabled: true, folders: [], rules: [] },
  rewriteModalOpen: false,
  rewriteDraftRule: null,
  rewriteTypePickerOpen: false,
  rewriteTypePickerFolderId: '',
  rewriteRuleModalOpen: false,
  rewriteRuleDraft: null,
  caModalOpen: false,
  settingsModalOpen: false,
  accountModalOpen: false,
  authState: { authenticated: false, signingIn: false },
  entitlementSnapshot: {
    plan: 'free',
    verified: false,
    deviceId: '',
    features: {},
    quotas: {},
    usage: {},
  },
  upgradePrompt: null,
  appIcons: {},
  toast: null,

  init: async () => {
    const win = window as unknown as { __askableAppInitStarted?: boolean; __askableMcpInterval?: number };
    const shouldBindListeners = !win.__askableAppInitStarted;
    win.__askableAppInitStarted = true;

    const fallbackIC = get().interceptionConfig;
    const [prefsRes, proxyRes, rewriteRes, interceptionConfig, pendingBreakpoints, authState, entitlementSnapshot] = await Promise.all([
      api.getPrefs().catch(() => get().prefs),
      api.getProxyStatus().catch(() => get().proxyStatus),
      api.getRewriteConfig().catch(() => get().rewriteConfig),
      api.getInterceptionConfig().catch(() => fallbackIC),
      api.listPendingBreakpoints().catch(() => []),
      api.getAuthState().catch(() => ({ authenticated: false, signingIn: false })),
      api.getEntitlementSnapshot().catch(() => get().entitlementSnapshot),
    ]);
    applyThemeTokens(prefsRes);
    set({
      initialized: true,
      prefs: prefsRes,
      proxyStatus: proxyRes,
      rewriteConfig: rewriteRes,
      authState,
      entitlementSnapshot,
      interceptionConfig: ensureSSLProxyProfiles(
        interceptionConfig && interceptionConfig.throttling ? interceptionConfig : fallbackIC
      ),
      pendingBreakpoints: Array.isArray(pendingBreakpoints) ? pendingBreakpoints : [],
    });
    noteTrialExpiry(entitlementSnapshot, (msg) => get().showToast(msg));
    await get().refreshTraffic();
    if (prefsRes.autoStartProxy && !proxyRes.running) {
      try {
        const started = await api.startProxy();
        if (started) set({ proxyStatus: started });
      } catch {
        // ignore auto-start errors
      }
    }

    if (!shouldBindListeners) {
      return;
    }
    void import('../components/devtools/UpgradeModal')
      .then((m) => m.preloadBillingPlans())
      .catch(() => {});

    const scheduleTrafficRefresh = () => {
      if (trafficRefreshInFlight) {
        trafficRefreshDirty = true;
        return;
      }
      const elapsed = Date.now() - lastTrafficRefreshAt;
      if (elapsed >= TRAFFIC_REFRESH_MIN_INTERVAL_MS) {
        void get().refreshTraffic();
        return;
      }
      if (trafficRefreshTimer !== null) {
        trafficRefreshDirty = true;
        return;
      }
      trafficRefreshTimer = window.setTimeout(() => {
        trafficRefreshTimer = null;
        void get().refreshTraffic();
      }, TRAFFIC_REFRESH_MIN_INTERVAL_MS - elapsed);
    };

    api.onEvent('traffic:updated', scheduleTrafficRefresh);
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
        set({ interceptionConfig: ensureSSLProxyProfiles(cfg) });
        void import('./workspaceStore').then(({ useWorkspaceStore }) => {
          useWorkspaceStore.setState((ws) => ({
            scriptEnabled: Boolean(cfg.scriptEnabled),
            scripts: cfg.scriptRules ?? ws.scripts,
          }));
        });
      }
    });
    api.onEvent('script:logs', (logs: import('../types/models').ScriptLogEntry[]) => {
      if (Array.isArray(logs) && logs.length > 0) {
        void import('./workspaceStore').then(({ useWorkspaceStore }) => {
          useWorkspaceStore.getState().appendLiveScriptLogs(logs);
        });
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
        set({
          prefs: next,
          ...(next.zenMode !== undefined ? { zenMode: Boolean(next.zenMode) } : {}),
        });
      }
    });
    api.onEvent('auth:state', (next: AuthState) => {
      if (next && typeof next.authenticated === 'boolean') {
        const prev = get().authState;
        set({ authState: next });
        if (!prev.authenticated && next.authenticated) {
          get().showToast(`已登录拾光账号：${next.user?.name || next.user?.email || next.user?.subject || ''}`);
        }
      }
    });
    api.onEvent('entitlement:updated', (snap: EntitlementSnapshot) => {
      if (snap && snap.plan) {
        set({ entitlementSnapshot: snap });
        noteTrialExpiry(snap, (msg) => get().showToast(msg));
      }
    });
    api.onEvent('update:status', (status: import('../types/models').UpdateStatus) => {
      if (status?.phase) get().applyUpdateStatus(status);
    });
    api.onEvent('update:available', (info: { download?: string; updateAvailable?: boolean }) => {
      if (info?.updateAvailable) {
        set({ updateAvailable: true, updateDownload: info.download || '' });
      }
    });
    api.onEvent('cloud:synced', () => {
      void import('./workspaceStore').then((mod) => mod.useWorkspaceStore.getState().loadWorkspace());
    });
    void api.getUpdateStatus().then((status) => {
      if (status?.phase) get().applyUpdateStatus(status);
    }).catch(() => {});
    api.onEvent('report:received', (ev: { payload?: unknown }) => {
      const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      const preview = typeof ev?.payload === 'string' ? ev.payload : JSON.stringify(ev?.payload ?? {});
      set((s) => ({
        notifications: [
          {
            id: `report-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: '收到客户端报告',
            detail: preview.slice(0, 180),
            time: nowStr,
            read: false,
          },
          ...s.notifications,
        ].slice(0, 100),
      }));
      if (!get().notificationsMuted) {
        get().showToast('收到客户端报告');
      }
    });
    const refreshMcpClients = () => {
      void api.listMcpClients().then((clients) => {
        set({
          mcpClients: clients.map((client) => ({
            id: client.id,
            name: client.name,
            transport: client.transport === 'sse' ? 'sse' : 'stdio',
            connectedAt: client.connectedAt,
          })),
        });
      }).catch(() => undefined);
    };
    refreshMcpClients();
    if (win.__askableMcpInterval) {
      window.clearInterval(win.__askableMcpInterval);
    }
    win.__askableMcpInterval = window.setInterval(refreshMcpClients, 4000);
    api.onEvent('session:created', () => {
      void get().refreshTraffic();
      void import('./workspaceStore').then(({ useWorkspaceStore }) => {
        void useWorkspaceStore.getState().loadWorkspace();
      });
    });
    api.onEvent('session:imported', () => {
      void get().refreshTraffic();
      void import('./workspaceStore').then(({ useWorkspaceStore }) => {
        void useWorkspaceStore.getState().loadWorkspace();
      });
    });
    api.onEvent('mcp:tab_created', (tab: { id?: string; title?: string; kind?: string; data?: { url?: string; method?: string } }) => {
      if (!tab) return;
      const url = tab.data?.url ?? '';
      const apiKind =
        tab.kind === 'websocket'
          ? 'websocket'
          : tab.kind === 'grpc'
            ? 'grpc'
            : tab.kind === 'raw'
              ? 'raw'
              : 'http';
      if (url || apiKind !== 'http') {
        get().openNewRestTab({
          apiKind,
          method: tab.data?.method || (apiKind === 'grpc' ? 'POST' : 'GET'),
          url,
          title: tab.title,
        });
      }
    });
  },

  refreshTraffic: async () => {
    if (trafficRefreshInFlight) {
      trafficRefreshDirty = true;
      return trafficRefreshInFlight;
    }
    if (trafficRefreshTimer !== null) {
      window.clearTimeout(trafficRefreshTimer);
      trafficRefreshTimer = null;
    }

    const run = (async () => {
      lastTrafficRefreshAt = Date.now();
      const baseQuery = get().filterQuery;
      const headerKeys = get().visibleColumns.filter(
        (c) => c.startsWith('reqHeader:') || c.startsWith('respHeader:')
      );
      const queryKey = JSON.stringify({ baseQuery, headerKeys });
      const canIncremental = queryKey === lastTrafficQueryKey && trafficVersion > 0;
      const prevIcons = get().appIcons;
      const knownAppIcons = Object.keys(prevIcons);
      const query: FilterQuery = {
        ...baseQuery,
        ...(headerKeys.length > 0 ? { headerKeys } : {}),
        ...(knownAppIcons.length > 0 ? { knownAppIcons } : {}),
        ...(canIncremental ? { sinceVersion: trafficVersion } : {}),
        ...(workbenchVersion > 0 ? { knownWorkbenchVer: workbenchVersion } : {}),
      };

      const res = await api.queryTraffic(query);
      lastTrafficQueryKey = queryKey;
      const nextVersion = res.version ?? trafficVersion;
      const wbUnchanged = Boolean(res.workbenchUnchanged);

      const rawItems = res.items ?? [];
      const removedIds = res.removedIds ?? [];
      if (res.incremental && rawItems.length === 0 && removedIds.length === 0 && wbUnchanged) {
        trafficVersion = nextVersion;
        return;
      }

      const curSelected = get().selectedId;
      const prevDetail = get().selectedDetail;
      const nextWorkbench = wbUnchanged ? get().workbench : (res.workbench ?? get().workbench);

      let nextIcons = prevIcons;
      let iconsChanged = false;
      if (!wbUnchanged) {
        for (const app of nextWorkbench.applications ?? []) {
          if (app.appIcon) {
            if (app.appId && prevIcons[app.appId] !== app.appIcon) {
              if (!iconsChanged) {
                nextIcons = { ...prevIcons };
                iconsChanged = true;
              }
              nextIcons[app.appId] = app.appIcon;
            }
            if (app.appName && prevIcons[app.appName] !== app.appIcon) {
              if (!iconsChanged) {
                nextIcons = { ...prevIcons };
                iconsChanged = true;
              }
              nextIcons[app.appName] = app.appIcon;
            }
          }
        }
      }

      const cfg = get().autoHighlight;
      const readIds = get().highlightReadIds;
      const autoIds: string[] = [];
      const autoColorById: Record<string, string> = {};
      const applyAutoHighlight = (list: TrafficSummary[]): TrafficSummary[] => {
        if (!cfg.enabled) return list;
        return list.map((item) => {
          if (item.highlight || readIds[item.id]) return item;
          const color = matchAutoHighlightColor(item, cfg);
          if (!color) return item;
          autoIds.push(item.id);
          autoColorById[item.id] = color;
          return { ...item, highlight: color };
        });
      };

      let items: TrafficSummary[];
      if (res.incremental) {
        const processed = applyAutoHighlight(rawItems);
        const removedSet = new Set(removedIds);
        const incomingMap = new Map<string, TrafficSummary>();
        for (const it of processed) incomingMap.set(it.id, it);
        items = [];
        for (const prev of get().items) {
          if (removedSet.has(prev.id)) continue;
          const upd = incomingMap.get(prev.id);
          if (upd) {
            items.push(upd);
            incomingMap.delete(prev.id);
          } else {
            items.push(prev);
          }
        }
        if (incomingMap.size > 0) {
          const added = Array.from(incomingMap.values()).sort((a, b) => a.sequence - b.sequence);
          items.push(...added);
        }
      } else {
        items = applyAutoHighlight(rawItems);
      }

      trafficVersion = nextVersion;
      if (!wbUnchanged) {
        workbenchVersion = nextVersion;
      }

      set({
        items,
        totalCount: res.totalCount ?? items.length,
        filteredCount: res.incremental ? items.length : (res.filteredCount ?? items.length),
        ...(!wbUnchanged ? { workbench: nextWorkbench } : {}),
        ...(iconsChanged ? { appIcons: nextIcons } : {}),
      });
      // Persist auto-highlight onto capture records so detail/export/filter see the real color.
      if (autoIds.length > 0) {
        const byColor = new Map<string, string[]>();
        for (const id of autoIds) {
          const c = autoColorById[id];
          const list = byColor.get(c) || [];
          list.push(id);
          byColor.set(c, list);
        }
        void Promise.all(
          [...byColor.entries()].map(([color, ids]) => api.setHighlight(ids, color).catch(() => undefined))
        );
      }
      if (curSelected) {
        const row = items.find((x) => x.id === curSelected);
        const isTerminal =
          prevDetail?.id === curSelected &&
          (prevDetail.state === 'completed' || prevDetail.state === 'failed' || prevDetail.state === 'aborted');
        const unchanged =
          isTerminal &&
          row !== undefined &&
          row.state === prevDetail.state &&
          row.statusCode === prevDetail.statusCode &&
          row.respSize === prevDetail.respBodySize &&
          (row.highlight || '') === (prevDetail.highlight || '') &&
          (row.note || '') === (prevDetail.note || '');
        if (!unchanged) {
          const detail = await api.getRecordDetail(curSelected).catch(() => null);
          if (detail && get().selectedId === curSelected) {
            set({ selectedDetail: detail });
          }
        }
      }
    })();

    trafficRefreshInFlight = run;
    try {
      await run;
    } finally {
      trafficRefreshInFlight = null;
      if (trafficRefreshDirty) {
        trafficRefreshDirty = false;
        const elapsed = Date.now() - lastTrafficRefreshAt;
        const delay = Math.max(0, TRAFFIC_REFRESH_MIN_INTERVAL_MS - elapsed);
        trafficRefreshTimer = window.setTimeout(() => {
          trafficRefreshTimer = null;
          void get().refreshTraffic();
        }, delay);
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
    const prevInspector = get().inspectorOpen;
    set((s) => {
      const nextInspectorOpen = openInspector !== undefined ? openInspector : s.inspectorOpen;
      return {
        selectedId: id,
        selectedIds: s.selectedIds.includes(id) && s.selectedIds.length > 1 ? s.selectedIds : [id],
        inspectorOpen: nextInspectorOpen,
      };
    });
    const detail = await get().resolveRecordDetail(id);
    if (get().selectedId === id) {
      set({ selectedDetail: detail });
    }
    // Official「标记已阅」: only when viewing detail (open inspector / switch detail), not mere row select.
    const viewingDetail = openInspector === true || (openInspector === undefined && prevInspector);
    const row = get().items.find((x) => x.id === id);
    const hl = detail?.highlight || row?.highlight;
    if (get().highlightMarkAsRead && viewingDetail && hl) {
      set((s) => ({ highlightReadIds: { ...s.highlightReadIds, [id]: true } }));
      void get().setHighlight([id], '', { silent: true });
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
    if (id === prev) return;
    set({
      activeTabId: id,
      selectedId: null,
      selectedIds: [],
      selectedDetail: null,
    });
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
    const nextTab = get().tabs.find((t) => t.id === id);
    if (nextTab?.kind === 'capture' || nextTab?.kind === 'favorites') {
      void get().refreshTraffic();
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
        selectedId: null,
        selectedIds: [],
        selectedDetail: null,
      };
    });
    void get().setFilterQuery((q) => ({
      ...q,
      onlyFavorited: true,
      onlyBookmarked: false,
      selectedBookmarks: [],
    }));
  },

  openNewProtoTab: (seed) => {
    const id = `proto_${Date.now()}`;
    const title = seed?.title?.trim() || '未命名.proto';
    const content = seed?.content ?? '';
    const newTab: ProtoTabState = {
      id,
      kind: 'proto',
      title: title.toLowerCase().endsWith('.proto') ? title : `${title}.proto`,
      content,
      savedContent: seed?.savedContent ?? content,
      dirty: seed?.dirty ?? false,
      folder: seed?.folder,
      savedFileId: seed?.savedFileId,
    };
    set((s) => ({
      tabs: [...s.tabs, newTab],
      activeTabId: id,
    }));
  },

  updateProtoTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== id || t.kind !== 'proto') return t;
        const contentChanged = patch.content !== undefined || patch.title !== undefined;
        const nextDirty =
          patch.dirty !== undefined ? patch.dirty : contentChanged ? true : t.dirty;
        return { ...t, ...patch, dirty: nextDirty };
      }),
    }));
  },

  openSaveProtoModal: (payload) => set({ saveProtoModal: payload }),
  closeSaveProtoModal: () => set({ saveProtoModal: null }),

  openNewRestTab: (seed) => {
    const id = `rest_${Date.now()}`;
    // Official default: empty URL; only use seed.url when explicitly provided.
    const url = seed?.url !== undefined ? seed.url : '';
    const params =
      seed?.params && seed.params.length > 0
        ? seed.params
        : parseQueryParamsFromUrl(url);
    const g = get().prefs.restDefaults;
    const defaultApiKind = seed?.apiKind || (get().prefs.httpRawMode ? 'raw' : 'http');
    const newTab: RestTabState = {
      id,
      kind: 'rest',
      title: seed?.title || '未命名',
      apiKind: defaultApiKind,
      method: seed?.method || (defaultApiKind === 'grpc' ? 'POST' : 'GET'),
      url,
      grpcProtoSource: seed?.grpcProtoSource ?? (seed?.apiKind === 'grpc' ? 'spec' : undefined),
      grpcProtoPath: seed?.grpcProtoPath,
      grpcImportPaths: seed?.grpcImportPaths,
      grpcMethod: seed?.grpcMethod || '',
      grpcServices: seed?.grpcServices,
      grpcBytesBase64:
        seed?.grpcBytesBase64 ??
        (seed?.apiKind === 'grpc' ? (g?.grpcBytesBase64 ?? true) : undefined),
      grpcMessages: seed?.grpcMessages,
      params: params.length ? params : [{ key: '', value: '' }],
      // gRPC metadata is custom key/values — do not inject HTTP builtin headers.
      headers:
        seed?.apiKind === 'grpc'
          ? seed?.headers?.length
            ? seed.headers
            : [{ key: '', value: '' }]
          : ensureBuiltinHeaders(seed?.headers?.length ? seed.headers : []),
      bodyType: seed?.bodyType || (seed?.body ? 'json' : 'none'),
      body: seed?.body || '',
      bodyFileName: seed?.bodyFileName,
      bodyFileSize: seed?.bodyFileSize,
      bodyFileMime: seed?.bodyFileMime,
      scriptEnabled: seed?.scriptEnabled ?? false,
      script: seed?.script?.trim() ? seed.script : DEFAULT_REST_SCRIPT,
      authType: seed?.authType || 'inherit',
      authUser: seed?.authUser || '',
      authPass: seed?.authPass || '',
      authToken: seed?.authToken || '',
      authKey: seed?.authKey || '',
      authValue: seed?.authValue || '',
      authApiKeyIn: seed?.authApiKeyIn || 'header',
      authDigestRealm: seed?.authDigestRealm || '',
      authDigestAlgorithm: seed?.authDigestAlgorithm || '',
      authDigestQop: seed?.authDigestQop || '',
      authDigestNonce: seed?.authDigestNonce || '',
      authDigestOpaque: seed?.authDigestOpaque || '',
      docs: seed?.docs || '',
      protocol: seed?.protocol || g?.protocol || '自动',
      redirectMax: seed?.redirectMax ?? g?.redirectMax ?? 10,
      proxyMode:
        seed?.proxyMode ||
        (seed?.apiKind === 'websocket' || seed?.apiKind === 'grpc'
          ? 'none'
          : g?.proxyMode || 'system'),
      autoSaveHistory: seed?.autoSaveHistory ?? g?.autoSaveHistory ?? true,
      useCookie: seed?.useCookie ?? g?.useCookie ?? true,
      askableIdEnabled: seed?.askableIdEnabled ?? g?.askableIdEnabled ?? true,
      sslVerify: seed?.sslVerify ?? g?.sslVerify ?? true,
      omitParamEquals: seed?.omitParamEquals ?? g?.omitParamEquals ?? true,
      hideDisabledHeaders: seed?.hideDisabledHeaders ?? true,
      headerEditMode: seed?.headerEditMode || 'table',
      paramEditMode: seed?.paramEditMode || 'table',
      reqSubTab: seed?.reqSubTab || 'params',
      loading: false,
      response: seed?.response ?? null,
      dirty: seed?.dirty ?? false,
      collectionFolder: seed?.collectionFolder,
      savedRequestId: seed?.savedRequestId,
      followDebug: seed?.followDebug ?? false,
      wsPingIntervalSec: seed?.wsPingIntervalSec ?? (seed?.apiKind === 'websocket' ? 30 : undefined),
      wsMessages: seed?.wsMessages || [],
    };
    set((s) => ({
      tabs: [...s.tabs, newTab],
      activeTabId: id,
    }));
    if (get().filterQuery.onlyFavorited) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
  },

  openCollectionTab: async (folder) => {
    const name = String(folder || '').trim();
    if (!name) {
      get().showToast('请选择一个集合目录', { variant: 'error' });
      return;
    }
    const existing = get().tabs.find(
      (t): t is CollectionTabState => t.kind === 'collection' && t.folder === name
    );
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }
    let meta: Awaited<ReturnType<typeof api.getCollectionMeta>> | null = null;
    try {
      meta = await api.getCollectionMeta(name);
    } catch {
      meta = null;
    }
    const id = `collection_${encodeURIComponent(name)}`;
    const tab: CollectionTabState = {
      id,
      kind: 'collection',
      title: name,
      folder: name,
      overview: meta?.overview?.trim() ? meta.overview : DEFAULT_COLLECTION_OVERVIEW,
      params: meta?.params?.length ? meta.params : [{ key: '', value: '' }],
      headers: meta?.headers?.length ? meta.headers : [{ key: '', value: '' }],
      scriptEnabled: Boolean(meta?.scriptEnabled),
      script: meta?.script?.trim() ? meta.script : DEFAULT_COLLECTION_SCRIPT,
      authType: meta?.authType || 'none',
      authUser: meta?.authUser || '',
      authPass: meta?.authPass || '',
      authToken: meta?.authToken || '',
      authKey: meta?.authKey || '',
      authValue: meta?.authValue || '',
      authApiKeyIn: meta?.authApiKeyIn || 'header',
      authDigestRealm: meta?.authDigestRealm || '',
      authDigestAlgorithm: meta?.authDigestAlgorithm || '',
      authDigestQop: meta?.authDigestQop || '',
      authDigestNonce: meta?.authDigestNonce || '',
      authDigestOpaque: meta?.authDigestOpaque || '',
      dirty: false,
      subTab: 'overview',
    };
    set((s) => ({
      tabs: [...s.tabs.filter((t) => t.id !== id), tab],
      activeTabId: id,
    }));
  },

  openEnvironmentTab: (env) => {
    const tabId = `env_${env.id}`;
    const existing = get().tabs.find((t) => t.id === tabId && t.kind === 'env');
    if (existing) {
      set({ activeTabId: tabId });
      return;
    }
    const baseItems: EnvVarItem[] =
      env.items && env.items.length > 0
        ? env.items.map((x) => ({ ...x }))
        : Object.entries(env.variables || {}).map(([key, value]) => ({
            key,
            value,
            enabled: true,
          }));
    const items: EnvVarItem[] = [...baseItems, { key: '', value: '', enabled: true }];
    const tab: EnvTabState = {
      id: tabId,
      kind: 'env',
      envId: env.id,
      title: env.name || '未命名环境',
      color: env.color,
      isGlobal: env.isGlobal,
      items,
      dirty: false,
    };
    set((s) => ({
      tabs: [...s.tabs, tab],
      activeTabId: tabId,
    }));
  },

  updateEnvTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id && t.kind === 'env' ? { ...t, ...patch } : t)),
    }));
  },

  saveEnvTab: async (id) => {
    const tab = get().tabs.find((t): t is EnvTabState => t.id === id && t.kind === 'env');
    if (!tab) return;
    const { useWorkspaceStore } = await import('./workspaceStore');
    const ws = useWorkspaceStore.getState();
    const existing = ws.environments.find((e) => e.id === tab.envId);
    const cleanedItems = tab.items.filter((r) => r.key.trim() !== '' || r.value.trim() !== '');
    const variables: Record<string, string> = {};
    for (const r of cleanedItems) {
      const k = r.key.trim();
      if (k && r.enabled) variables[k] = r.value;
    }
    await ws.saveEnvironment({
      id: tab.envId,
      name: tab.isGlobal ? '全局' : tab.title.trim() || existing?.name || '未命名环境',
      color: tab.color,
      isGlobal: tab.isGlobal,
      selected: existing?.selected,
      items: cleanedItems,
      variables,
    });
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === id && t.kind === 'env' ? { ...t, dirty: false } : t
      ),
    }));
  },

  resetEnvTab: (id) => {
    const tab = get().tabs.find((t): t is EnvTabState => t.id === id && t.kind === 'env');
    if (!tab) return;
    void import('./workspaceStore').then(({ useWorkspaceStore }) => {
      const existing = useWorkspaceStore.getState().environments.find((e) => e.id === tab.envId);
      if (!existing) return;
      const baseItems: EnvVarItem[] =
        existing.items && existing.items.length > 0
          ? existing.items.map((x) => ({ ...x }))
          : Object.entries(existing.variables || {}).map(([key, value]) => ({
              key,
              value,
              enabled: true,
            }));
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === id && t.kind === 'env'
            ? {
                ...t,
                title: existing.name,
                color: existing.color,
                items: [...baseItems, { key: '', value: '', enabled: true }],
                dirty: false,
              }
            : t
        ),
      }));
    });
  },

  updateCollectionTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== id || t.kind !== 'collection') return t;
        const contentChanged =
          patch.overview !== undefined ||
          patch.params !== undefined ||
          patch.headers !== undefined ||
          patch.script !== undefined ||
          patch.scriptEnabled !== undefined ||
          patch.authType !== undefined ||
          patch.authUser !== undefined ||
          patch.authPass !== undefined ||
          patch.authToken !== undefined ||
          patch.authKey !== undefined ||
          patch.authValue !== undefined ||
          patch.title !== undefined;
        const nextDirty =
          patch.dirty !== undefined ? patch.dirty : contentChanged ? true : t.dirty;
        return { ...t, ...patch, dirty: nextDirty };
      }),
    }));
  },

  saveCollectionTab: async (id) => {
    const tab = get().tabs.find((t): t is CollectionTabState => t.id === id && t.kind === 'collection');
    if (!tab) return;
    try {
      await api.saveCollectionMeta({
        name: tab.folder,
        overview: tab.overview,
        params: tab.params,
        headers: tab.headers,
        scriptEnabled: tab.scriptEnabled,
        script: tab.script,
        authType: tab.authType,
        authUser: tab.authUser,
        authPass: tab.authPass,
        authToken: tab.authToken,
        authKey: tab.authKey,
        authValue: tab.authValue,
        authApiKeyIn: tab.authApiKeyIn,
        authDigestRealm: tab.authDigestRealm,
        authDigestAlgorithm: tab.authDigestAlgorithm,
        authDigestQop: tab.authDigestQop,
        authDigestNonce: tab.authDigestNonce,
        authDigestOpaque: tab.authDigestOpaque,
      });
      get().updateCollectionTab(id, { dirty: false });
      get().showToast(`集合已保存：${tab.folder}`);
    } catch (err) {
      get().showToast(String((err as Error)?.message || err || '保存失败'), { variant: 'error' });
    }
  },

  createSessionFromIds: async (ids, opts) => {
    const switchTo = opts?.switchTo !== false;
    const withToast = opts?.toast !== false;
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) throw new Error('未选择流量记录');

    const active = get().tabs.find((t) => t.id === get().activeTabId);
    let sessionId = `session_${Date.now()}`;
    let selectedItems: TrafficSummary[] = [];
    let parkedSessionId: string | undefined;

    if (active?.kind !== 'session') {
      const parked = await api.createParkedSession(uniqueIds);
      if (parked?.sessionId && Array.isArray(parked.items) && parked.items.length > 0) {
        sessionId = parked.sessionId;
        parkedSessionId = parked.sessionId;
        selectedItems = parked.items;
      }
    }

    if (selectedItems.length === 0) {
      const sourceItems = active?.kind === 'session' ? active.items : get().items;
      selectedItems = uniqueIds
        .map((id) => sourceItems.find((x) => x.id === id))
        .filter((x): x is TrafficSummary => Boolean(x));
      if (selectedItems.length === 0) throw new Error('未找到可导出的流量记录');
    }

    const sessionCount = get().tabs.filter((t) => t.kind === 'session').length;
    const tab: SessionTabState = {
      id: sessionId,
      kind: 'session',
      title: `会话 ${sessionCount + 1}`,
      items: selectedItems,
      details: {},
      detailOrder: [],
      createdAt: Date.now(),
      ...(parkedSessionId ? { parkedSessionId } : {}),
    };
    set((s) => ({
      tabs: [...s.tabs, tab],
      ...(switchTo
        ? {
            activeTabId: sessionId,
            selectedId: null,
            selectedIds: [],
            selectedDetail: null,
          }
        : {}),
    }));
    if (switchTo && get().filterQuery.onlyFavorited) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
    if (withToast) get().showToast(`已创建会话（${selectedItems.length}）`);
    return sessionId;
  },

  migrateLiveToNewSession: async () => {
    if (get().activeTabId !== 'capture') {
      set({ activeTabId: 'capture' });
      if (get().filterQuery.onlyFavorited) {
        await get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
      } else {
        await get().refreshTraffic();
      }
    }
    const liveItems = get().items;
    if (liveItems.length === 0) {
      get().showToast('调试列表为空');
      return '';
    }
    const ids = liveItems.map((x) => x.id);
    const sessionId = await get().createSessionFromIds(ids, { switchTo: false, toast: false });
    await api.clearTraffic();
    trafficVersion = 0;
    workbenchVersion = 0;
    lastTrafficQueryKey = '';
    set({
      activeTabId: 'capture',
      selectedId: null,
      selectedIds: [],
      selectedDetail: null,
    });
    await get().refreshTraffic();
    get().showToast('已迁移到新会话，调试列表已清空');
    return sessionId;
  },

  activateSession: async (sessionId) => {
    const tab = get().tabs.find((t): t is SessionTabState => t.id === sessionId && t.kind === 'session');
    if (!tab) return;
    if (!tab.parkedSessionId && !tab.historySessionId) {
      get().showToast('会话没有可激活的记录');
      return;
    }

    const parked = await api.activateParkedSession(
      tab.parkedSessionId || '',
      tab.historySessionId || ''
    );

    if (parked?.sessionId && Array.isArray(parked.items) && parked.items.length > 0) {
      const sessionCount = get().tabs.filter((t) => t.kind === 'session').length;
      const parkTab: SessionTabState = {
        id: parked.sessionId,
        kind: 'session',
        title: `会话 ${sessionCount + 1}`,
        items: parked.items,
        details: {},
        detailOrder: [],
        createdAt: Date.now(),
        parkedSessionId: parked.sessionId,
      };
      set((s) => ({ tabs: [...s.tabs, parkTab] }));
    }

    trafficVersion = 0;
    workbenchVersion = 0;
    lastTrafficQueryKey = '';
    set((s) => ({
      tabs: s.tabs.filter((t) => t.id !== sessionId),
      activeTabId: 'capture',
      selectedId: null,
      selectedIds: [],
      selectedDetail: null,
    }));
    if (get().filterQuery.onlyFavorited) {
      await get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    } else {
      await get().refreshTraffic();
    }
    get().showToast(`已激活会话（${tab.items.length}）`);
  },

  resolveRecordDetail: async (id) => {
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (active?.kind === 'session') {
      const cached = active.details[id];
      if (cached) return cached;
      let rec: TrafficRecord | null = null;
      if (active.parkedSessionId) {
        rec = await api.loadParkedSessionRecord(active.parkedSessionId, id).catch(() => null);
      } else if (active.historySessionId) {
        rec = await api.loadDebugHistoryRecord(active.historySessionId, id).catch(() => null);
      }
      if (rec) {
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== active.id || t.kind !== 'session') return t;
            const order = [...(t.detailOrder ?? Object.keys(t.details)).filter((x) => x !== id), id];
            const nextDetails = { ...t.details, [id]: rec as TrafficRecord };
            while (order.length > SESSION_TAB_DETAIL_LRU_CAP) {
              const evictId = order.shift();
              if (evictId) delete nextDetails[evictId];
            }
            return { ...t, details: nextDetails, detailOrder: order };
          }),
        }));
      }
      return rec;
    }
    return api.getRecordDetail(id).catch(() => null);
  },

  openDebugHistorySession: async (meta) => {
    const tabId = `history_session_${meta.id}`;
    const existing = get().tabs.find((t) => t.id === tabId && t.kind === 'session');
    if (existing) {
      set({
        activeTabId: tabId,
        selectedId: null,
        selectedIds: [],
        selectedDetail: null,
      });
      return;
    }
    const d = new Date(meta.startedAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    const title = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const tab: SessionTabState = {
      id: tabId,
      kind: 'session',
      title,
      items: [],
      details: {},
      createdAt: meta.startedAt || Date.now(),
      historySessionId: meta.id,
      loading: true,
    };
    set((s) => ({
      tabs: [...s.tabs, tab],
      activeTabId: tabId,
      selectedId: null,
      selectedIds: [],
      selectedDetail: null,
    }));
    if (get().filterQuery.onlyFavorited) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
    try {
      const items = await api.loadDebugHistorySessionItems(meta.id);
      get().updateSessionTab(tabId, { items: items ?? [], loading: false });
    } catch {
      get().updateSessionTab(tabId, { loading: false });
      get().showToast('加载调试历史失败');
    }
  },

  closeTab: (id, opts) => {
    if (id === 'capture') return;
    const force = Boolean(opts?.force);
    const tab = get().tabs.find((t) => t.id === id);

    // Official: dirty yellow-dot tabs must confirm before close.
    if (!force && tab?.kind === 'rest' && tab.dirty) {
      let defaultName = tab.title || '未命名';
      try {
        defaultName = new URL(tab.url).host || defaultName;
      } catch {
        // keep
      }
      get().openSaveApiModal({
        restTabId: tab.id,
        defaultName,
        method: tab.method,
        url: tab.url,
        headers: tab.headers,
        body: tab.body,
        initialFolder: tab.collectionFolder,
        closeTabAfter: true,
        showDiscard: true,
      });
      return;
    }
    if (!force && tab?.kind === 'proto' && tab.dirty) {
      get().openSaveProtoModal({
        protoTabId: tab.id,
        defaultName: tab.title || '未命名.proto',
        initialFolder: tab.folder,
        closeTabAfter: true,
        showDiscard: true,
      });
      return;
    }
    if (!force && tab?.kind === 'collection' && tab.dirty) {
      set({ collectionUnsavedCloseId: id });
      return;
    }
    if (!force && tab?.kind === 'env' && tab.dirty) {
      set({ envUnsavedCloseId: id });
      return;
    }

    const closingFavorites = id === 'favorites';
    if (tab?.kind === 'rest' && tab.apiKind === 'websocket') {
      void api.disconnectWS(id).catch(() => {});
    }
    if (tab?.kind === 'session' && tab.parkedSessionId) {
      void api.deleteParkedSession(tab.parkedSessionId).catch(() => {});
    }
    set((s) => {
      const next = s.tabs.filter((t) => t.id !== id);
      const activeTabId = s.activeTabId === id ? next[next.length - 1]?.id ?? 'capture' : s.activeTabId;
      return {
        tabs: next,
        activeTabId,
        collectionUnsavedCloseId:
          s.collectionUnsavedCloseId === id ? null : s.collectionUnsavedCloseId,
        envUnsavedCloseId:
          s.envUnsavedCloseId === id ? null : s.envUnsavedCloseId,
        saveApiModal:
          s.saveApiModal?.restTabId === id && s.saveApiModal.closeTabAfter
            ? null
            : s.saveApiModal,
        saveProtoModal:
          s.saveProtoModal?.protoTabId === id && s.saveProtoModal.closeTabAfter
            ? null
            : s.saveProtoModal,
      };
    });
    if (closingFavorites) {
      void get().setFilterQuery((q) => ({ ...q, onlyFavorited: false }));
    }
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (active?.kind === 'capture') {
      void get().refreshTraffic();
    }
  },

  updateRestTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== id || t.kind !== 'rest') return t;
        // Name + request editor fields mark dirty; folder/id/subTab are metadata.
        const contentChanged =
          patch.method !== undefined ||
          patch.url !== undefined ||
          patch.params !== undefined ||
          patch.headers !== undefined ||
          patch.body !== undefined ||
          patch.bodyType !== undefined ||
          patch.bodyFileName !== undefined ||
          patch.bodyFileSize !== undefined ||
          patch.script !== undefined ||
          patch.scriptEnabled !== undefined ||
          patch.authType !== undefined ||
          patch.authUser !== undefined ||
          patch.authPass !== undefined ||
          patch.authToken !== undefined ||
          patch.authKey !== undefined ||
          patch.authValue !== undefined ||
          patch.docs !== undefined ||
          patch.protocol !== undefined ||
          patch.redirectMax !== undefined ||
          patch.proxyMode !== undefined ||
          patch.autoSaveHistory !== undefined ||
          patch.useCookie !== undefined ||
          patch.askableIdEnabled !== undefined ||
          patch.sslVerify !== undefined ||
          patch.omitParamEquals !== undefined ||
          patch.title !== undefined;
        const nextDirty =
          patch.dirty !== undefined
            ? patch.dirty
            : contentChanged
              ? true
              : t.dirty;
        return { ...t, ...patch, dirty: nextDirty };
      }),
    }));
  },

  updateSessionTab: (id, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id && t.kind === 'session' ? { ...t, ...patch } : t)),
    }));
  },

  sendRestTab: async (id) => {
    const tab = get().tabs.find((t): t is RestTabState => t.id === id && t.kind === 'rest');
    if (!tab) return;
    get().updateRestTab(id, { loading: true });
    let stopSse = () => {};
    try {
      const envVars = activeWorkspaceEnvVars();
      const expand = (s: string) => expandEnvVars(s, envVars);

      let collectionMeta: Awaited<ReturnType<typeof api.getCollectionMeta>> | null = null;
      if (tab.collectionFolder) {
        try {
          collectionMeta = await api.getCollectionMeta(tab.collectionFolder);
        } catch {
          collectionMeta = null;
        }
      }

      const mergedParams = mergeHeaderRows(collectionMeta?.params, tab.params || []).map((p) => ({
        ...p,
        key: expand(p.key),
        value: expand(p.value || ''),
      }));

      let url = applyParamsToUrl(expand(tab.url), mergedParams, {
        omitEquals: tab.omitParamEquals !== false,
      });
      url = expand(url);

      // Resolve inherit auth from collection meta when possible.
      let authType = tab.authType;
      let authUser = expand(tab.authUser);
      let authPass = expand(tab.authPass);
      let authToken = expand(tab.authToken);
      let authKey = expand(tab.authKey);
      let authValue = expand(tab.authValue);
      let authApiKeyIn = tab.authApiKeyIn || 'header';
      if (authType === 'inherit') {
        if (collectionMeta?.authType && collectionMeta.authType !== 'none') {
          authType = collectionMeta.authType;
          authUser = expand(collectionMeta.authUser || '');
          authPass = expand(collectionMeta.authPass || '');
          authToken = expand(collectionMeta.authToken || '');
          authKey = expand(collectionMeta.authKey || '');
          authValue = expand(collectionMeta.authValue || '');
          authApiKeyIn = collectionMeta.authApiKeyIn || 'header';
        } else {
          authType = 'none';
        }
      }
      const inheritedDigest = (tab.authType || 'inherit') === 'inherit' && authType === 'digest';
      const digestRealm = inheritedDigest ? collectionMeta?.authDigestRealm || '' : tab.authDigestRealm || '';
      const digestAlgorithm = inheritedDigest ? collectionMeta?.authDigestAlgorithm || '' : tab.authDigestAlgorithm || '';
      const digestQop = inheritedDigest ? collectionMeta?.authDigestQop || '' : tab.authDigestQop || '';
      const digestNonce = inheritedDigest ? collectionMeta?.authDigestNonce || '' : tab.authDigestNonce || '';
      const digestOpaque = inheritedDigest ? collectionMeta?.authDigestOpaque || '' : tab.authDigestOpaque || '';

      const mergedScript = mergeScripts(
        collectionMeta?.scriptEnabled,
        collectionMeta?.script,
        tab.scriptEnabled,
        tab.script
      );

      const headers = ensureBuiltinHeaders(
        mergeHeaderRows(collectionMeta?.headers, tab.headers || [])
      )
        .filter((h) => !h.disabled && String(h.key || '').trim())
        .map((h) => ({ key: expand(h.key), value: expand(h.value || ''), internal: h.internal }));

      const upsertHeader = (name: string, value: string, overwrite = false) => {
        const i = headers.findIndex((h) => h.key.toLowerCase() === name.toLowerCase());
        if (i >= 0) {
          if (overwrite || !headers[i].value) headers[i] = { ...headers[i], key: name, value };
        } else {
          headers.push({ key: name, value, internal: false });
        }
      };
      const hasHeaderValue = (name: string) => {
        const h = headers.find((x) => x.key.toLowerCase() === name.toLowerCase());
        return Boolean(h && String(h.value || '').trim());
      };

      if (authType === 'basic' && authUser) {
        upsertHeader('Authorization', `Basic ${encodeUtf8Base64(`${authUser}:${authPass || ''}`)}`, true);
      } else if (authType === 'bearer' && authToken) {
        upsertHeader('Authorization', `Bearer ${authToken}`, true);
      } else if (authType === 'apikey' && authKey) {
        if (authApiKeyIn === 'query') {
          try {
            const u = new URL(url);
            u.searchParams.set(authKey, authValue || '');
            url = u.toString();
          } catch {
            /* ignore */
          }
        } else if (!hasHeaderValue(authKey)) {
          upsertHeader(authKey, authValue || '', true);
        }
      }

      if (tab.askableIdEnabled !== false) {
        const askId =
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `askable-${Date.now().toString(36)}`;
        if (!hasHeaderValue('Askable-Id')) {
          upsertHeader('Askable-Id', askId, true);
        }
      } else {
        // Drop empty Askable-Id builtin when disabled in settings.
        const ix = headers.findIndex((h) => h.key.toLowerCase() === 'askable-id');
        if (ix >= 0 && !headers[ix].value) headers.splice(ix, 1);
      }

      // Host from URL when builtin empty.
      if (!hasHeaderValue('Host')) {
        try {
          upsertHeader('Host', new URL(url).host, true);
        } catch {
          /* ignore */
        }
      }

      let body = '';
      let bodyBase64 = false;
      const setCT = (ct: string) => {
        if (!hasHeaderValue('Content-Type')) upsertHeader('Content-Type', ct, true);
      };

      if (tab.bodyType === 'json' || tab.bodyType === 'text' || tab.bodyType === 'xml' || tab.bodyType === 'yaml') {
        body = expand(stripJSONComments(tab.body || '', tab.bodyType === 'json'));
        const ct =
          tab.bodyType === 'json'
            ? 'application/json'
            : tab.bodyType === 'xml'
              ? 'application/xml'
              : tab.bodyType === 'yaml'
                ? 'application/yaml'
                : 'text/plain';
        if (body) setCT(ct);
      } else if (tab.bodyType === 'raw') {
        body = expand(tab.body || '');
      } else if (tab.bodyType === 'urlencoded') {
        const rows = bodyToUrlencodeRowsSafe(tab.body).map((r) => ({
          ...r,
          key: expand(r.key),
          value: expand(r.value || ''),
        }));
        body = urlencodeRowsToBody(rows);
        if (body) setCT('application/x-www-form-urlencoded');
      } else if (tab.bodyType === 'form-data') {
        const parts = parseFormParts(tab.body || '').map((p) => ({
          ...p,
          key: expand(p.key),
          value: p.type === 'file' ? p.value : expand(p.value || ''),
          fileName: p.fileName ? expand(p.fileName) : p.fileName,
        }));
        const built = await buildMultipartBody(parts);
        body = built.bodyBase64;
        bodyBase64 = true;
        upsertHeader('Content-Type', built.contentType, true);
      } else if (tab.bodyType === 'file') {
        body = tab.body || '';
        bodyBase64 = true;
        if (tab.bodyFileMime) setCT(tab.bodyFileMime);
      }

      // Drop empty Content-Length / Content-Type builtins (server computes length).
      for (const drop of ['content-length']) {
        const i = headers.findIndex((h) => h.key.toLowerCase() === drop && !String(h.value || '').trim());
        if (i >= 0) headers.splice(i, 1);
      }
      // Empty Content-Type builtin without body type CT — remove.
      if (!body) {
        const i = headers.findIndex((h) => h.key.toLowerCase() === 'content-type' && !String(h.value || '').trim());
        if (i >= 0) headers.splice(i, 1);
      }

      const resolvedProxy = resolveRestProxy(tab.proxyMode, tab.followDebug, get().proxyStatus.running);
      const proxyMode = resolvedProxy.proxyMode;
      const useProxy = resolvedProxy.useProxy;
      const streamId = tab.id;
      let liveBody = '';
      stopSse = api.onEvent('rest:sse', (payload: { id?: string; chunk?: string; done?: boolean }) => {
        if (!payload || payload.id !== streamId || payload.done) return;
        liveBody += payload.chunk || '';
        get().updateRestTab(id, {
          loading: true,
          response: {
            statusCode: 0,
            statusText: 'SSE',
            protocol: '',
            durationMs: 0,
            sizeBytes: liveBody.length,
            headers: [],
            bodyText: liveBody,
            bodyHex: '',
            isBinary: false,
            contentType: 'text/event-stream',
          },
        });
      });

      // When using Digest, drop any leftover Authorization so backend can negotiate.
      if (authType === 'digest' && authUser) {
        const ai = headers.findIndex((h) => h.key.toLowerCase() === 'authorization');
        if (ai >= 0) headers.splice(ai, 1);
      }

      const res = await api.sendRestHTTP({
        method: tab.method,
        url,
        headers: headers.map((h) => ({ key: h.key, value: h.value })),
        body,
        bodyBase64,
        useProxy,
        proxyMode,
        streamId,
        redirectMax: tab.redirectMax ?? 10,
        useCookie: Boolean(tab.useCookie),
        protocol: tab.protocol || '自动',
        sslVerify: tab.sslVerify !== false,
        scriptEnabled: mergedScript.enabled,
        script: mergedScript.script,
        digestUser: authType === 'digest' ? authUser : '',
        digestPass: authType === 'digest' ? authPass : '',
        digestRealm: authType === 'digest' ? digestRealm : '',
        digestAlgorithm: authType === 'digest' ? digestAlgorithm : '',
        digestQop: authType === 'digest' ? digestQop : '',
        digestNonce: authType === 'digest' ? digestNonce : '',
        digestOpaque: authType === 'digest' ? digestOpaque : '',
      });
      stopSse();
      get().updateRestTab(id, { loading: false, response: res });

      if (tab.autoSaveHistory !== false) {
        try {
          const { useWorkspaceStore } = await import('./workspaceStore');
          await useWorkspaceStore.getState().addRestHistory({
            id: '',
            at: Date.now(),
            method: tab.method,
            url: tab.url,
            headers: tab.headers,
            body: tab.bodyType === 'file' || tab.bodyType === 'form-data' ? '' : tab.body,
            bodyType: tab.bodyType,
            params: tab.params,
            authType: tab.authType,
            authUser: tab.authUser,
            authPass: tab.authPass,
            authToken: tab.authToken,
            authKey: tab.authKey,
            authValue: tab.authValue,
            authApiKeyIn: tab.authApiKeyIn,
            authDigestRealm: tab.authDigestRealm,
            authDigestAlgorithm: tab.authDigestAlgorithm,
            authDigestQop: tab.authDigestQop,
            authDigestNonce: tab.authDigestNonce,
            authDigestOpaque: tab.authDigestOpaque,
            apiKind: tab.apiKind || 'http',
            protocol: tab.protocol,
            statusCode: res.statusCode,
            statusText: res.statusText,
            durationMs: res.durationMs,
            sizeBytes: res.sizeBytes,
            error: res.error,
            folder: tab.collectionFolder,
            name: tab.title,
            response: res,
          });
        } catch {
          /* history optional */
        }
      }
    } catch (err: any) {
      stopSse();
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

  clearTraffic: async (targetTabId) => {
    const clearSidebarSelections = (fq: FilterQuery): FilterQuery => ({
      ...fq,
      selectedDevices: [],
      selectedApps: [],
      selectedDomains: [],
    });
    const resolvedId = targetTabId || get().activeTabId;
    const target = get().tabs.find((t) => t.id === resolvedId);
    if (target?.kind === 'session') {
      get().updateSessionTab(target.id, { items: [], details: {} });
      set((s) => ({
        selectedId: s.activeTabId === target.id ? null : s.selectedId,
        selectedIds: s.activeTabId === target.id ? [] : s.selectedIds,
        selectedDetail: s.activeTabId === target.id ? null : s.selectedDetail,
        filterQuery: s.activeTabId === target.id ? clearSidebarSelections(s.filterQuery) : s.filterQuery,
      }));
      get().showToast('已清空会话');
      return;
    }
    await api.clearTraffic();
    trafficVersion = 0;
    workbenchVersion = 0;
    lastTrafficQueryKey = '';
    set((s) => ({
      selectedId: s.activeTabId === resolvedId ? null : s.selectedId,
      selectedIds: s.activeTabId === resolvedId ? [] : s.selectedIds,
      selectedDetail: s.activeTabId === resolvedId ? null : s.selectedDetail,
      filterQuery: s.activeTabId === resolvedId ? clearSidebarSelections(s.filterQuery) : s.filterQuery,
    }));
    await get().refreshTraffic();
  },

  deleteRecords: async (ids) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const active = get().tabs.find((t) => t.id === get().activeTabId);
    if (active?.kind === 'session') {
      const nextItems = active.items.filter((x) => !idSet.has(x.id));
      const nextDetails = { ...active.details };
      for (const id of ids) delete nextDetails[id];
      get().updateSessionTab(active.id, { items: nextItems, details: nextDetails });
      set((s) => ({
        selectedId: s.selectedId && idSet.has(s.selectedId) ? null : s.selectedId,
        selectedDetail: s.selectedId && idSet.has(s.selectedId) ? null : s.selectedDetail,
        selectedIds: s.selectedIds.filter((id) => !idSet.has(id)),
      }));
      get().showToast(`已删除 ${ids.length} 条记录`);
      return;
    }
    await api.deleteRecords(ids);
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

  setHighlight: async (ids, color, opts) => {
    await api.setHighlight(ids, color);
    if (color) {
      // Manual color wins over「已阅」suppression.
      set((s) => {
        const next = { ...s.highlightReadIds };
        for (const id of ids) delete next[id];
        return { highlightReadIds: next };
      });
    }
    await get().refreshTraffic();
    if (opts?.silent) return;
    get().showToast(color ? '已设置高亮颜色' : '已清除高亮');
  },

  setHighlightMarkAsRead: (on) => {
    set({ highlightMarkAsRead: on });
    try {
      localStorage.setItem(MARK_READ_STORAGE_KEY, on ? '1' : '0');
    } catch {
      // ignore
    }
  },

  setAutoHighlightOpen: (open) => set({ autoHighlightOpen: open }),

  setAutoHighlight: (patch) => {
    set((s) => {
      const next: AutoHighlightConfig = {
        ...s.autoHighlight,
        ...patch,
        rules: patch.rules ? { ...s.autoHighlight.rules, ...patch.rules } : s.autoHighlight.rules,
      };
      try {
        localStorage.setItem(AUTO_HL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { autoHighlight: next };
    });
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
    get().showToast('已复制到剪贴板');
  },

  setSelectedIds: (ids) => set({ selectedIds: ids }),
  setInspectorOpen: (open) => set(open ? { inspectorOpen: true } : { inspectorOpen: false, inspectorMaximized: false }),
  setInspectorMaximized: (maximized) => set({ inspectorMaximized: maximized }),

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

  toggleColumn: (colId) => {
    let changedHeaderCol = false;
    set((s) => {
      const exists = s.visibleColumns.includes(colId);
      if (exists && s.visibleColumns.length <= 2) return s;
      changedHeaderCol = !exists && (colId.startsWith('reqHeader:') || colId.startsWith('respHeader:'));
      return {
        visibleColumns: exists
          ? s.visibleColumns.filter((c) => c !== colId)
          : [...s.visibleColumns, colId],
      };
    });
    if (changedHeaderCol) {
      void get().refreshTraffic();
    }
  },

  setVisibleColumns: (cols) => {
    const next = cols.length >= 2 ? cols : DEFAULT_VISIBLE_COLUMNS;
    const prev = get().visibleColumns;
    const addedHeaderCol = next.some(
      (c) => (c.startsWith('reqHeader:') || c.startsWith('respHeader:')) && !prev.includes(c)
    );
    set({ visibleColumns: next });
    if (addedHeaderCol) {
      void get().refreshTraffic();
    }
  },

  resetColumns: () => set({ visibleColumns: DEFAULT_VISIBLE_COLUMNS }),

  toggleZenMode: () => {
    const next = !get().zenMode;
    set({ zenMode: next });
    void get().updatePrefs({ zenMode: next });
  },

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

  openBreakpointManager: () => set({ breakpointManagerOpen: true }),
  closeBreakpointManager: () =>
    set({
      breakpointManagerOpen: false,
      breakpointForm: null,
      breakpointFolderFormOpen: false,
      breakpointSearch: '',
    }),
  openBreakpointCreate: (seed) => {
    const draft: BreakpointRule = {
      id: '',
      name: seed?.name?.trim() || '未命名',
      folder: seed?.folder || '',
      enabled: seed?.enabled ?? true,
      method: seed?.method || '',
      url: seed?.url || '',
      wildcard: seed?.wildcard ?? false,
      onRequest: seed?.onRequest ?? true,
      onResponse: seed?.onResponse ?? true,
    };
    set({
      breakpointManagerOpen: true,
      breakpointForm: { mode: 'create', draft },
    });
  },
  openBreakpointEdit: (ruleId) => {
    const rule = get().interceptionConfig.breakpointRules.find((r) => r.id === ruleId);
    if (!rule) return;
    set({
      breakpointManagerOpen: true,
      breakpointForm: { mode: 'edit', draft: { ...rule } },
    });
  },
  closeBreakpointForm: () => set({ breakpointForm: null }),
  setBreakpointFolderFormOpen: (open) => set({ breakpointFolderFormOpen: open }),
  setBreakpointSearch: (q) => set({ breakpointSearch: q }),

  openGatewayManager: () => set({ gatewayManagerOpen: true }),
  closeGatewayManager: () =>
    set({
      gatewayManagerOpen: false,
      gatewayForm: null,
      gatewayFolderFormOpen: false,
      gatewaySearch: '',
      gatewayTypePickerOpen: false,
      gatewayTypePickerFolder: '',
    }),
  openGatewayCreate: (seed) => {
    const draft: GatewayRule = {
      id: '',
      name: seed?.name?.trim() || '未命名',
      folder: seed?.folder || '',
      enabled: seed?.enabled ?? true,
      layer: seed?.layer || 'L4',
      action: seed?.action || 'block',
      matchType: seed?.matchType || 'domain',
      entries: seed?.entries?.length
        ? seed.entries.map((e) => ({ ...e }))
        : seed?.url?.trim()
          ? (() => {
              const { host, port } = parseGatewayHostPortFromUrl(seed.url);
              return host ? [{ enabled: true, host, port }] : [];
            })()
          : [],
      url: seed?.url,
      wildcard: seed?.wildcard,
    };
    set({
      gatewayManagerOpen: true,
      gatewayForm: { mode: 'create', draft },
      gatewayTypePickerOpen: false,
    });
  },
  openGatewayEdit: (ruleId) => {
    const raw = get().interceptionConfig.gatewayRules.find((r) => r.id === ruleId);
    if (!raw) return;
    const rule = normalizeGatewayRule(raw);
    set({
      gatewayManagerOpen: true,
      gatewayForm: { mode: 'edit', draft: { ...rule, entries: rule.entries.map((e) => ({ ...e })) } },
    });
  },
  closeGatewayForm: () => set({ gatewayForm: null }),
  setGatewayFolderFormOpen: (open) => set({ gatewayFolderFormOpen: open }),
  setGatewaySearch: (q) => set({ gatewaySearch: q }),
  openGatewayTypePicker: (folder = '') =>
    set({
      gatewayManagerOpen: true,
      gatewayTypePickerOpen: true,
      gatewayTypePickerFolder: folder,
    }),
  closeGatewayTypePicker: () => set({ gatewayTypePickerOpen: false, gatewayTypePickerFolder: '' }),
  createGatewayRuleFromTraffic: async (action, layer, host, port) => {
    const h = host.trim();
    if (!h) {
      get().showToast('无法识别主机名');
      return;
    }
    // Official: open 网关列表 with create form stacked on top (do not auto-save).
    get().openGatewayCreate({
      name: '未命名',
      enabled: true,
      layer,
      action,
      matchType: 'domain',
      entries: [{ enabled: true, host: h, port: port.trim() }],
    });
  },

  openMirrorManager: () => set({ mirrorManagerOpen: true }),
  closeMirrorManager: () =>
    set({
      mirrorManagerOpen: false,
      mirrorForm: null,
      mirrorFolderFormOpen: false,
      mirrorSearch: '',
    }),
  openMirrorCreate: (seed) => {
    const draft = normalizeMirrorRule({
      id: '',
      name: seed?.name?.trim() || '未命名',
      folder: seed?.folder || '',
      enabled: seed?.enabled ?? true,
      domain: seed?.domain || '',
      target: seed?.target || '',
      hostHeader: seed?.hostHeader || 'preserve',
      sni: seed?.sni || 'preserve',
      certCN: seed?.certCN || 'preserve',
    });
    set({
      mirrorManagerOpen: true,
      mirrorForm: { mode: 'create', draft },
    });
  },
  openMirrorEdit: (ruleId) => {
    const raw = get().interceptionConfig.mirrorRules.find((r) => r.id === ruleId);
    if (!raw) return;
    set({
      mirrorManagerOpen: true,
      mirrorForm: { mode: 'edit', draft: normalizeMirrorRule(raw) },
    });
  },
  closeMirrorForm: () => set({ mirrorForm: null }),
  setMirrorFolderFormOpen: (open) => set({ mirrorFolderFormOpen: open }),
  setMirrorSearch: (q) => set({ mirrorSearch: q }),
  createMirrorRuleFromTraffic: async (host) => {
    const h = host.trim();
    if (!h) {
      get().showToast('无法识别主机名');
      return;
    }
    get().openMirrorCreate({
      name: '未命名',
      enabled: true,
      domain: h,
      target: '',
      hostHeader: 'preserve',
      sni: 'preserve',
      certCN: 'preserve',
    });
  },

  openSSLProxyManager: () => set({ sslProxyManagerOpen: true }),
  closeSSLProxyManager: () =>
    set({
      sslProxyManagerOpen: false,
      sslProxyForm: null,
      sslProxySearch: '',
    }),
  openSSLProxyCreate: (seed) => {
    const draft: SSLProxyProfile = {
      id: '',
      name: seed?.name?.trim() || '未命名',
      mode: seed?.mode || 'intercept',
      rules: seed?.rules?.length ? [...seed.rules] : [],
      hideBypassTraffic: seed?.hideBypassTraffic ?? false,
      locked: false,
    };
    set({
      sslProxyManagerOpen: true,
      sslProxyForm: { mode: 'create', draft },
    });
  },
  openSSLProxyEdit: (profileId) => {
    const cfg = ensureSSLProxyProfiles(get().interceptionConfig);
    const profile = cfg.sslProxyProfiles?.find((p) => p.id === profileId);
    if (!profile || profile.locked) return;
    set({
      sslProxyManagerOpen: true,
      sslProxyForm: { mode: 'edit', draft: { ...profile, rules: [...(profile.rules || [])] } },
    });
  },
  closeSSLProxyForm: () => set({ sslProxyForm: null }),
  setSSLProxySearch: (q) => set({ sslProxySearch: q }),
  addHostToSSLProxyProfile: async (profileId, host) => {
    const h = host.trim();
    if (!h) {
      get().showToast('无法识别主机名');
      return;
    }
    const cfg = ensureSSLProxyProfiles(get().interceptionConfig);
    const profiles = cfg.sslProxyProfiles || [];
    const target = profiles.find((p) => p.id === profileId);
    if (!target) {
      get().showToast('未找到 SSL 代理');
      return;
    }
    if (target.locked) {
      get().showToast('系统策略不可修改');
      return;
    }
    const existing = new Set((target.rules || []).map((r) => r.trim().toLowerCase()));
    if (existing.has(h.toLowerCase())) {
      get().showToast(`已在 ${target.name} 中`);
      return;
    }
    const nextProfiles = profiles.map((p) =>
      p.id === profileId ? { ...p, rules: [...(p.rules || []), h] } : p
    );
    const saved = await api.setInterceptionConfig(
      ensureSSLProxyProfiles({ ...cfg, sslProxyProfiles: nextProfiles })
    );
    set({ interceptionConfig: ensureSSLProxyProfiles(saved) });
    get().showToast(`已添加到 ${target.name}`);
  },

  saveInterceptionConfig: async (cfg) => {
    const saved = await api.setInterceptionConfig(ensureSSLProxyProfiles(cfg));
    set({ interceptionConfig: ensureSSLProxyProfiles(saved) });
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
      void api.setAlwaysOnTop(next);
      get().showToast(next ? '已开启窗口置顶模式' : '已取消窗口置顶');
      return { alwaysOnTop: next };
    }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setMcpModalOpen: (open) => set({ mcpModalOpen: open }),
  removeMcpClient: (id) => {
    void api.disconnectMcpClient(id).then((clients) => {
      set({
        mcpClients: clients.map((client) => ({
          id: client.id,
          name: client.name,
          transport: client.transport === 'sse' ? 'sse' : 'stdio',
          connectedAt: client.connectedAt,
        })),
      });
    });
  },
  setPortModalOpen: (open) => set({ portModalOpen: open }),
  setDeviceQrModalOpen: (open) => set({ deviceQrModalOpen: open }),
  setQuickbarModalOpen: (open) => set({ quickbarModalOpen: open }),
  setQuickbarItems: (items) => set({ quickbarItems: items }),
  setEditReplayRecord: (rec) => set({ editReplayRecord: rec }),
  setReplayOptionsModal: (payload) => set({ replayOptionsModal: payload }),
  setNoteModalRecord: (item) => set({ noteModalRecord: item }),
  setViewModal: (modal) => set({ viewModal: modal }),
  setCompareOpen: (open) => set({ compareOpen: open }),
  compareBoth: async (rows) => {
    if (rows.length !== 2) return;
    try {
      await api.checkCompareLimit(rows.length);
    } catch (err) {
      get().showToast(String((err as Error)?.message || err));
      return;
    }
    set({
      comparePool: rows,
      compareLeftId: rows[0].id,
      compareRightId: rows[1].id,
      compareOpen: true,
    });
  },
  addToComparePool: async (rows) => {
    const current = get().comparePool;
    const byId = new Map(current.map((r) => [r.id, r]));
    for (const row of rows) byId.set(row.id, row);
    const pool = Array.from(byId.values());
    try {
      await api.checkCompareLimit(pool.length);
    } catch (err) {
      get().showToast(String((err as Error)?.message || err));
      return;
    }
    let leftId = get().compareLeftId;
    let rightId = get().compareRightId;
    if (leftId && !byId.has(leftId)) leftId = null;
    if (rightId && !byId.has(rightId)) rightId = null;
    for (const row of pool) {
      if (!leftId) leftId = row.id;
      else if (!rightId && row.id !== leftId) rightId = row.id;
    }
    set({
      comparePool: pool,
      compareLeftId: leftId,
      compareRightId: rightId,
      compareOpen: true,
    });
  },
  setCompareSide: (id, side) =>
    set((s) => {
      if (side === 'left') {
        return {
          compareLeftId: id,
          compareRightId: s.compareRightId === id ? null : s.compareRightId,
        };
      }
      if (side === 'right') {
        return {
          compareRightId: id,
          compareLeftId: s.compareLeftId === id ? null : s.compareLeftId,
        };
      }
      return {
        compareLeftId: s.compareLeftId === id ? null : s.compareLeftId,
        compareRightId: s.compareRightId === id ? null : s.compareRightId,
      };
    }),
  openBookmarkHostModal: (payload) => set({ bookmarkHostModal: payload }),
  closeBookmarkHostModal: () => set({ bookmarkHostModal: null }),
  openAddBookmarkModal: (payload) => set({ addBookmarkModal: payload }),
  closeAddBookmarkModal: () => set({ addBookmarkModal: null }),
  openSaveApiModal: (payload) => set({ saveApiModal: payload }),
  closeSaveApiModal: () => set({ saveApiModal: null }),
  openCollectionUnsavedClose: (tabId) => set({ collectionUnsavedCloseId: tabId }),
  closeCollectionUnsavedClose: () => set({ collectionUnsavedCloseId: null }),
  closeEnvUnsavedClose: () => set({ envUnsavedCloseId: null }),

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
  setSettingsModalOpen: (open) => {
    if (open) {
      void api.openSettingsWindow();
      return;
    }
    set({ settingsModalOpen: false });
  },
  setAccountModalOpen: (open) => set({ accountModalOpen: open }),
  startLogin: async (target = 'shiguang') => {
    try {
      const next = await api.startLogin(target);
      set({ authState: next });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((s) => ({ authState: { ...s.authState, signingIn: false, error: msg } }));
    }
  },
  loginWithPassword: async (username, password) => {
    const next = await api.loginWithPassword(username, password);
    set({ authState: next });
  },
  cancelLogin: async () => {
    const next = await api.cancelLogin();
    set({ authState: next });
  },
  refreshAuthUserInfo: async () => {
    try {
      const next = await api.refreshAuthUserInfo();
      set({ authState: next });
      get().showToast('已刷新账号信息');
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : '刷新账号信息失败', { variant: 'error' });
    }
  },
  logout: async () => {
    await api.logout();
    set({ authState: { authenticated: false, signingIn: false } });
    get().showToast('已退出登录');
  },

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

  refreshEntitlementSnapshot: async () => {
    try {
      const snap = await api.getEntitlementSnapshot();
      set({ entitlementSnapshot: snap });
      noteTrialExpiry(snap, (msg) => get().showToast(msg));
    } catch {
      // ignore
    }
  },
  openUpgradePrompt: (prompt) => set({ upgradePrompt: prompt }),
  closeUpgradePrompt: () => set({ upgradePrompt: null }),

  showToast: (msg, opts) => {
    const parsed = parseEntitlementError(msg);
    if (parsed) {
      set({ upgradePrompt: parsed });
      return;
    }
    const variant: ToastVariant = opts?.variant === 'error' ? 'error' : 'default';
    set({ toast: { message: msg, variant } });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(
      () => set({ toast: null }),
      variant === 'error' || msg.length > 24 ? 4800 : 2400
    );
  },
}));

export function parseEntitlementError(msg: string): UpgradePromptState | null {
  if (!msg) return null;
  const planMatch = msg.match(/ERR_PLAN_REQUIRED:(free|pro|ultra):([a-z0-9_.]+)/i);
  if (planMatch) {
    return {
      reason: 'plan_required',
      requiredPlan: planMatch[1].toLowerCase() as 'free' | 'pro' | 'ultra',
      key: planMatch[2],
      rawMessage: msg,
    };
  }
  const quotaMatch = msg.match(/ERR_QUOTA_EXCEEDED:([a-z0-9_.]+):(\d+)/i);
  if (quotaMatch) {
    return {
      reason: 'quota_exceeded',
      requiredPlan: 'pro',
      key: quotaMatch[1],
      limit: Number(quotaMatch[2]),
      rawMessage: msg,
    };
  }
  return null;
}

export function resolveThemeMode(mode?: 'dark' | 'light' | 'system'): 'dark' | 'light' {
  if (mode === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return mode || 'dark';
}

export function applyThemeTokens(prefs: AppPrefs) {
  const root = document.documentElement;
  const resolvedMode = resolveThemeMode(prefs.themeMode);
  root.setAttribute('data-theme', resolvedMode);
  const raw = prefs.accentColor?.trim();
  const normalized = !raw || raw.toUpperCase() === '#E59838' ? '#eab242' : raw;
  root.style.setProperty('--accent', normalized);
  root.style.setProperty('--accent-hover', normalized);
  const scale = prefs.uiScale;
  root.style.zoom = scale && scale !== 100 ? `${scale}%` : '';
}

const hot = (import.meta as ImportMeta & { hot?: { decline: () => void } }).hot;
if (hot) {
  hot.decline();
}
