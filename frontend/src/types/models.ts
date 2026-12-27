export type CaptureState = 'connecting' | 'sending' | 'receiving' | 'paused' | 'completed' | 'failed' | 'aborted';

export type MediaCategory =
  | 'unknown'
  | 'json'
  | 'xml'
  | 'text'
  | 'html'
  | 'js'
  | 'css'
  | 'image'
  | 'media'
  | 'binary'
  | 'websocket'
  | 'grpc';

export interface HeaderEntry {
  key: string;
  value: string;
  disabled?: boolean;
  internal?: boolean;
}

export interface QueryEntry {
  key: string;
  value: string;
  disabled?: boolean;
}

export interface TimingInfo {
  startMs: number;
  dnsMs: number;
  connectMs: number;
  tlsMs: number;
  sendMs: number;
  waitMs: number;
  receiveMs: number;
  totalMs: number;
  reqStartUs?: number;
  reqEndUs?: number;
  respStartUs?: number;
  respEndUs?: number;
}

export interface ConnectionInfo {
  id?: number;
  connectedAtUs?: number;
  frontendClientAddr?: string;
  frontendServerAddr?: string;
  backendClientAddr?: string;
  backendServerAddr?: string;
}

export interface CertNameInfo {
  commonName?: string;
  country?: string;
  province?: string;
  locality?: string;
  organization?: string;
  organizationalUnit?: string;
}

export interface ServerCertInfo {
  subject: CertNameInfo;
  issuer: CertNameInfo;
  version?: number;
  signatureAlgorithm?: string;
  notBeforeMs?: number;
  notAfterMs?: number;
  fingerprintSha1?: string;
  fingerprintSha256?: string;
  serialNumber?: string;
  dnsNames?: string[];
  pem?: string;
}

export interface TLSInfo {
  version?: string;
  cipherSuite?: string;
  alpn?: string;
  clientAlpn?: string[];
  clientCipherSuites?: string[];
  serverName?: string;
  intercepted: boolean;
  certificate?: ServerCertInfo;
}

export interface MatchedRuleRef {
  ruleId: string;
  ruleName: string;
  actionType: RewriteActionType;
  stage: 'request' | 'response';
  summary?: string;
}

export interface TrafficSummary {
  id: string;
  sequence: number;
  method: string;
  scheme: string;
  host: string;
  port?: string;
  path: string;
  url: string;
  protocol: string;
  statusCode: number;
  statusText?: string;
  state: CaptureState;
  appName: string;
  appId: string;
  contentType?: string;
  mediaCategory: MediaCategory;
  remoteAddr?: string;
  clientAddr?: string;
  streamId?: string;
  connectionId?: string;
  source?: string;
  proxy?: string;
  device?: string;
  durationMs: number;
  timing?: TimingInfo;
  reqSize: number;
  respSize: number;
  totalSize: number;
  bookmarked: boolean;
  bookmarkColor?: string;
  favorited?: boolean;
  highlight?: string;
  note?: string;
  hasRewriteHit: boolean;
  hasRewriteRuleHit?: boolean;
  hasScriptHit?: boolean;
  hasDecoded?: boolean;
  hasScriptError?: boolean;
  matchedRuleNames?: string[];
  reqHeaders?: Record<string, string>;
  respHeaders?: Record<string, string>;
  timestampMs: number;
}

export interface DecodedPayload {
  ruleId?: string;
  ruleName?: string;
  label?: string;
  queries?: QueryEntry[];
  headers?: HeaderEntry[];
  bodyText?: string;
  bodyHex?: string;
  bodySize?: number;
  isBinary?: boolean;
  contentType?: string;
  metadata?: Record<string, string>;
}

export interface ScriptLogEntry {
  ruleId?: string;
  ruleName?: string;
  stage: string;
  level: string;
  message: string;
  timestampMs: number;
}

export interface WSFrame {
  seq: number;
  direction: 'send' | 'recv';
  opcode: string;
  payloadText?: string;
  payloadHex?: string;
  size: number;
  timestampMs: number;
}

export interface TrafficRecord {
  id: string;
  sequence: number;
  method: string;
  scheme: string;
  host: string;
  port: string;
  path: string;
  rawQuery?: string;
  url: string;
  protocol: string;
  remoteAddr?: string;
  statusCode: number;
  statusText?: string;
  state: CaptureState;
  errorMessage?: string;
  appName: string;
  appId: string;
  appPath?: string;
  appIcon?: string;
  pid: number;
  clientAddr?: string;
  contentType?: string;
  reqContentType?: string;
  mediaCategory: MediaCategory;
  reqHeaders: HeaderEntry[];
  reqBodyText?: string;
  reqBodyHex?: string;
  reqBodySize: number;
  reqIsBinary: boolean;
  respHeaders: HeaderEntry[];
  respBodyText?: string;
  respBodyHex?: string;
  respBodySize: number;
  respIsBinary: boolean;
  reqRaw?: string;
  respRaw?: string;
  timing: TimingInfo;
  connection?: ConnectionInfo;
  tls?: TLSInfo;
  keepAlive: boolean;
  streamId?: string;
  bookmarked: boolean;
  bookmarkColor?: string;
  favorited?: boolean;
  highlight?: string;
  note?: string;
  matchedRules?: MatchedRuleRef[];
  reqDecoded?: DecodedPayload;
  respDecoded?: DecodedPayload;
  scriptLogs?: ScriptLogEntry[];
  wsFrames?: WSFrame[];
  streaming?: boolean;
}

/** Official gateway actions: L4 allow/bypass/block + L7 allow/bypass/block/suspend (in/out). */
export type GatewayAction =
  | 'allow'
  | 'bypass'
  | 'block'
  | 'block_in'
  | 'suspend'
  | 'suspend_in';

export type GatewayLayer = 'L4' | 'L7';
export type GatewayMatchType = 'domain' | 'ip';

export interface GatewayEntry {
  enabled: boolean;
  host: string;
  port: string;
}

export interface GatewayRule {
  id: string;
  name: string;
  folder?: string;
  enabled: boolean;
  layer: GatewayLayer;
  action: GatewayAction;
  matchType: GatewayMatchType;
  entries: GatewayEntry[];
  /** Legacy single-URL form kept for older configs. */
  url?: string;
  wildcard?: boolean;
}

/** Official mirror form: 保留 / 使用CONNECT* / 使用镜像* */
export type MirrorRewriteMode = 'preserve' | 'connect' | 'mirror';

export interface MirrorRule {
  id: string;
  name: string;
  folder?: string;
  enabled: boolean;
  /** Match host (supports * and ?). Official field「域名」. */
  domain: string;
  /** Upstream mirror host. Official field「映射到」. */
  target: string;
  /** Host header rewrite mode. */
  hostHeader: MirrorRewriteMode;
  /** TLS SNI rewrite mode. */
  sni: MirrorRewriteMode;
  /** Leaf certificate CN rewrite mode. */
  certCN: MirrorRewriteMode;
}

export interface BreakpointRule {
  id: string;
  name: string;
  folder?: string;
  enabled: boolean;
  method?: string;
  url: string;
  wildcard: boolean;
  onRequest: boolean;
  onResponse: boolean;
}

export interface ThrottlingConfig {
  enabled: boolean;
  latencyMs: number;
  downloadKbps: number;
  uploadKbps: number;
}

/** Official SSL 代理：拦截模式 | 绕行模式 */
export type SSLProxyMode = 'intercept' | 'bypass';

export interface SSLProxyProfile {
  id: string;
  name: string;
  mode: SSLProxyMode;
  /** Domain patterns (one per line in the editor). Supports * and ?. */
  rules: string[];
  /** Official「不显示绕行流量」. */
  hideBypassTraffic?: boolean;
  /** Built-in 全部拦截 / 全部绕行 — not editable. */
  locked?: boolean;
}

export const SSL_PROFILE_INTERCEPT_ALL = 'ssl_intercept_all';
export const SSL_PROFILE_BYPASS_ALL = 'ssl_bypass_all';
export const SSL_PROFILE_BYPASS_APPLE = 'ssl_bypass_apple';

/** Official Bypass Apple domain list (Reqable capture_ssl_proxying). */
export const DEFAULT_SSL_BYPASS_APPLE_RULES: string[] = [
  '*.apple.com',
  '*.icloud.com',
  '*.cdn-apple.com',
  '*.mzstatic.com',
  '*.vertexsmb.com',
  '*.apple-mapkit.com',
  '*.mzstatic.com',
  '*.apple-cloudkit.com',
  '*.apple-livephotoskit.com',
  '*.apzones.com',
  '*.icloud.com.cn',
  '*.icloud-content.com',
  'upload.appleschoolcontent.com',
  'icons.axm-usercontent-apple.com',
  'appldnld.apple.com.edgesuite.net',
  'itunes.com',
  'api.apple-cloudkit.com',
  'crl.entrust.net',
  'crl3.digicert.com',
  'crl4.digicert.com',
  'ocsp.digicert.cn',
  'ocsp.digicert.com',
  'ocsp.entrust.net',
  'app-site-association.networking.apple',
  'gateway.icloud.com',
  'h-adashx.dingtalkapps.com',
];

/** Askable-native SSL proxy JSON (single, array, or `{ profiles: [...] }`). */
export function exportSSLProxyProfile(profile: SSLProxyProfile): Omit<SSLProxyProfile, 'locked'> & {
  locked?: boolean;
} {
  return {
    id: profile.id,
    name: profile.name || '未命名',
    mode: profile.mode === 'bypass' ? 'bypass' : 'intercept',
    rules: [...(profile.rules || [])],
    hideBypassTraffic: Boolean(profile.hideBypassTraffic),
  };
}

export function parseSSLProxyImportPayload(raw: unknown): SSLProxyProfile[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object') {
    const obj = raw as { profiles?: unknown };
    if (Array.isArray(obj.profiles)) list = obj.profiles;
    else list = [raw];
  }

  const out: SSLProxyProfile[] = [];
  const stamp = Date.now();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<SSLProxyProfile>;
    const rules = Array.isArray(p.rules)
      ? p.rules.map((r) => String(r).trim()).filter(Boolean)
      : [];
    if (rules.length === 0) continue;
    out.push({
      id: `ssl_${stamp}_${i}`,
      name: String(p.name || '').trim() || '未命名',
      mode: p.mode === 'bypass' ? 'bypass' : 'intercept',
      rules,
      hideBypassTraffic: Boolean(p.hideBypassTraffic),
      locked: false,
    });
  }
  return out;
}

export function defaultSSLProxyProfiles(): SSLProxyProfile[] {
  return [
    {
      id: SSL_PROFILE_INTERCEPT_ALL,
      name: '全部拦截',
      mode: 'intercept',
      rules: ['*'],
      locked: true,
    },
    {
      id: SSL_PROFILE_BYPASS_ALL,
      name: '全部绕行',
      mode: 'bypass',
      rules: ['*'],
      locked: true,
    },
    {
      id: SSL_PROFILE_BYPASS_APPLE,
      name: 'Bypass Apple',
      mode: 'bypass',
      rules: [...DEFAULT_SSL_BYPASS_APPLE_RULES],
      hideBypassTraffic: true,
      locked: false,
    },
  ];
}

export function ensureSSLProxyProfiles(cfg: InterceptionConfig): InterceptionConfig {
  const defaults = defaultSSLProxyProfiles();
  const defaultById = new Map(defaults.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const next: SSLProxyProfile[] = [];

  const normalize = (p: SSLProxyProfile): SSLProxyProfile | null => {
    const id = (p.id || '').trim();
    if (!id || seen.has(id)) return null;
    const d = defaultById.get(id);
    if (d) {
      if (d.locked) {
        seen.add(id);
        return { ...p, id, name: d.name, mode: d.mode, rules: [...d.rules], locked: true };
      }
      seen.add(id);
      return {
        ...p,
        id,
        locked: false,
        name: p.name?.trim() || d.name,
        mode: p.mode || d.mode,
        rules: p.rules?.length ? [...p.rules] : [...d.rules],
      };
    }
    seen.add(id);
    return {
      ...p,
      id,
      locked: false,
      name: p.name?.trim() || '未命名',
      mode: p.mode === 'bypass' ? 'bypass' : 'intercept',
      rules: [...(p.rules || [])],
    };
  };

  // Preserve stored order (official allows reordering locked rows).
  for (const p of cfg.sslProxyProfiles || []) {
    const n = normalize(p);
    if (n) next.push(n);
  }
  for (const d of defaults) {
    if (seen.has(d.id)) continue;
    next.push({ ...d, rules: [...d.rules] });
  }

  let activeId = cfg.sslProxyActiveId || '';
  if (!activeId) {
    activeId = cfg.sslProxyingEnabled ? SSL_PROFILE_BYPASS_APPLE : SSL_PROFILE_BYPASS_ALL;
  }
  if (!next.some((p) => p.id === activeId)) {
    activeId = SSL_PROFILE_BYPASS_APPLE;
  }
  return {
    ...cfg,
    sslProxyProfiles: next,
    sslProxyActiveId: activeId,
    sslProxyingEnabled: activeId !== SSL_PROFILE_BYPASS_ALL,
  };
}

export interface InterceptionConfig {
  sslProxyingEnabled: boolean;
  sslProxyActiveId?: string;
  sslProxyProfiles?: SSLProxyProfile[];
  turboMode: boolean;
  incognitoMode: boolean;
  dnsCacheDisabled?: boolean;
  throttling: ThrottlingConfig;
  gatewayEnabled: boolean;
  gatewayRules: GatewayRule[];
  mirrorEnabled: boolean;
  mirrorRules: MirrorRule[];
  breakpointEnabled: boolean;
  breakpointRules: BreakpointRule[];
  scriptEnabled?: boolean;
  scriptRules?: ScriptRule[];
}

export interface BreakpointHit {
  hitId: string;
  recordId: string;
  ruleName: string;
  stage: 'request' | 'response';
  method: string;
  url: string;
  statusCode?: number;
  headers: HeaderEntry[];
  body: string;
  createdAt: number;
}

export interface BreakpointResolution {
  hitId: string;
  action: 'continue' | 'abort';
  method?: string;
  url?: string;
  statusCode?: number;
  headers?: HeaderEntry[];
  body?: string;
}

export type RewriteActionType = 0 | 1 | 2 | 3 | 4;
export type RewriteBodyType = 0 | 1 | 2;
export type RewriteModifyType = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface RewriteReplaceBody {
  type: RewriteBodyType;
  payload: string;
}

export interface RewriteModifyPayload {
  name?: string;
  value?: string;
  pattern?: string;
  replacement?: string;
  regex?: boolean;
  caseSensitive?: boolean;
  pattern1?: string;
  regex1?: boolean;
  caseSensitive1?: boolean;
  pattern2?: string;
  regex2?: boolean;
  caseSensitive2?: boolean;
}

export interface RewriteModifyItem {
  id: string;
  type: RewriteModifyType;
  isEnabled: boolean;
  modify: RewriteModifyPayload;
}

export interface RewriteAction {
  type: RewriteActionType;
  redirectUrl?: string;
  excludeUrl?: string;
  excludeWildcard?: boolean;
  preserveHost?: boolean;
  requestLineEnabled?: boolean;
  statusLineEnabled?: boolean;
  headersEnabled?: boolean;
  bodyEnabled?: boolean;
  method?: string;
  path?: string;
  code?: number;
  statusText?: string;
  headers?: HeaderEntry[];
  body: RewriteReplaceBody;
  modifies?: RewriteModifyItem[];
}

export interface RewriteFolder {
  id: string;
  name: string;
  isEnabled: boolean;
  order: number;
}

export interface RewriteRule {
  id: string;
  folderId?: string;
  name: string;
  isEnabled: boolean;
  order: number;
  method: string;
  url: string;
  wildcard: boolean;
  action: RewriteAction;
  createdAt?: number;
  updatedAt?: number;
}

export interface RewriteConfig {
  globalEnabled: boolean;
  folders: RewriteFolder[];
  rules: RewriteRule[];
}

export type SearchScope =
  | 'all'
  | 'url'
  | 'method'
  | 'req_type'
  | 'req_headers'
  | 'req_body'
  | 'resp_type'
  | 'resp_headers'
  | 'resp_body'
  | 'code'
  | 'server_addr'
  | 'client_addr'
  | 'highlight'
  | 'interceptor'
  | 'note'
  | 'console'
  | 'headers'
  | 'body'
  | 'host'
  | 'ip';

export type SearchOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'not_equals'
  | 'starts_with'
  | 'ends_with'
  | 'wildcard'
  | 'not_wildcard'
  | 'regex'
  | 'not_regex';

export interface SearchCondition {
  id: string;
  enabled: boolean;
  scope: SearchScope;
  operator?: SearchOperator;
  pattern?: string;
  values?: string[];
  regex: boolean;
  caseSensitive: boolean;
  deepSearch?: boolean;
}

export interface FilterQuery {
  schemeFilter?: string;
  protocolFilter?: string;
  mediaFilters?: MediaCategory[];
  statusGroups?: string[];
  onlyBookmarked?: boolean;
  onlyFavorited?: boolean;
  onlyRewritten?: boolean;
  /** selected bookmark hosts (OR) */
  selectedBookmarks?: string[];
  selectedDevices?: string[];
  selectedApps?: string[];
  selectedDomains?: string[];
  conditions?: SearchCondition[];
  quickKeyword?: string;
  headerKeys?: string[];
  knownAppIcons?: string[];
  omitWorkbench?: boolean;
}

export interface BookmarkItemNode {
  id: string;
  name: string;
  host: string;
  path?: string;
  count: number;
}

export interface BookmarkNode {
  id: string;
  name: string;
  color?: string;
  isDefault?: boolean;
  count: number;
  items?: BookmarkItemNode[];
}

export interface BookmarkConfig {
  folders: Array<{
    id: string;
    name: string;
    isDefault?: boolean;
    items: Array<{ id: string; host: string; name?: string }>;
  }>;
}

export interface DeviceNode {
  id: string;
  name: string;
  count: number;
}

export interface AppNode {
  appId: string;
  appName: string;
  appIcon?: string;
  count: number;
}

export interface DomainPathNode {
  key: string;
  segment?: string;
  pathPrefix: string;
  count: number;
  isLeaf?: boolean;
  mediaCategory?: MediaCategory;
  children?: DomainPathNode[];
}

export interface DomainNode {
  host: string;
  scheme: string;
  count: number;
  children?: DomainPathNode[];
}

export interface WorkbenchSnapshot {
  bookmarks: BookmarkNode[];
  devices?: DeviceNode[];
  applications: AppNode[];
  domains: DomainNode[];
  /** deviceId -> appIds，工作台设备→应用联动 */
  deviceApps?: Record<string, string[]>;
  /** appId/appName -> hosts，工作台应用→域名联动 */
  appHosts?: Record<string, string[]>;
  totalCount: number;
  filteredCount: number;
  favoriteCount?: number;
}

export interface TrafficQueryResult {
  items: TrafficSummary[];
  removedIds?: string[];
  incremental?: boolean;
  version?: number;
  totalCount: number;
  filteredCount: number;
  workbench: WorkbenchSnapshot;
  workbenchUnchanged?: boolean;
}

export interface ParkedSessionResult {
  sessionId: string;
  items: TrafficSummary[];
}

export interface ProxyStatus {
  running: boolean;
  host: string;
  port: number;
  listenAddr: string;
  overrideSystemProxy: boolean;
  recording: boolean;
  rewriteEnabled: boolean;
  caTrusted: boolean;
  caPath: string;
  caMessage: string;
}

export interface CAStatus {
  trusted: boolean;
  path: string;
  message: string;
  pem: string;
}

export interface AndroidDevice {
  serial: string;
  state: string;
  model: string;
  product: string;
  device: string;
  name: string;
  usb?: string;
}

export interface AndroidCertStatus {
  device: AndroidDevice;
  adbPath: string;
  subjectHash: string;
  systemInstalled: boolean;
  userInstalled: boolean;
  systemKnown: boolean;
  userKnown: boolean;
  rooted: boolean;
  rootKnown: boolean;
  systemMessage: string;
  userMessage: string;
}

export interface AndroidUserCertInstall {
  device: AndroidDevice;
  adbPath: string;
  remoteCer: string;
  proxy: string;
  message: string;
}

/** Global defaults for newly opened REST tabs (设置 → 设为全局). */
export interface RestRequestDefaults {
  protocol: string;
  redirectMax: number;
  proxyMode: 'none' | 'debug' | 'system';
  autoSaveHistory: boolean;
  useCookie: boolean;
  askableIdEnabled: boolean;
  sslVerify: boolean;
  omitParamEquals: boolean;
  /** gRPC: encode/decode bytes fields as Base64 in JSON. */
  grpcBytesBase64?: boolean;
}

export interface SecondaryProxyRule {
  id: string;
  name: string;
  enabled: boolean;
  pattern: string;
  url: string;
}

export interface ReverseProxyRule {
  id: string;
  name: string;
  enabled: boolean;
  listenPort: number;
  targetUrl: string;
  tls: boolean;
}

export interface ReverseProxyStatus {
  id: string;
  listenAddr: string;
  running: boolean;
  error?: string;
}

export interface DevicePeer {
  id: string;
  name: string;
  ip: string;
  port: number;
  collab: boolean;
  connected: boolean;
}

export interface ReportEntry {
  id: string;
  receivedAt: number;
  payload: unknown;
}

export interface MCPClientInfo {
  id: string;
  name: string;
  transport: string;
  connectedAt: string;
}

export interface MCPAccess {
  running: boolean;
  url: string;
  token: string;
}

export interface AppPrefs {
  proxyHost: string;
  proxyPort: number;
  proxyEnabled?: boolean;
  autoSystemProxy?: boolean;
  overrideSystemProxy: boolean;
  recording: boolean;
  rewriteEnabled: boolean;
  secondaryProxyUrl?: string;
  secondaryProxyRules?: SecondaryProxyRule[];
  reverseProxyEnabled?: boolean;
  reverseProxies?: ReverseProxyRule[];
  sslBypassHosts?: string[];
  themeMode: 'dark' | 'light' | 'system';
  accentColor: string;
  splitDirection: 'vertical' | 'horizontal';
  workbenchVisible: boolean;
  restDefaults?: RestRequestDefaults | null;
  deviceId?: string;
  deviceName?: string;
  deviceToken?: string;
  deviceCollab?: boolean;
  deviceDiscovery?: boolean;
  deviceQrAutoClose?: boolean;
  historyRetentionDays?: number;
  codeTheme?: string;
  uiScale?: number;
  language?: string;
  zenMode?: boolean;
  syncSplitLayout?: boolean;
  tableMode?: boolean;
  urlAutocomplete?: boolean;
  quickCreateHttp?: boolean;
  httpRawMode?: boolean;
  autoStartProxy?: boolean;
  debugLog?: boolean;
  updateChannel?: 'all' | 'stable' | 'none';
  apiServiceEnabled?: boolean;
  dataMasking?: boolean;
  localhostOnly?: boolean;
  uploadCrashLog?: boolean;
  uploadUsageStats?: boolean;
}

export interface UpdateStatus {
  phase: string;
  current: string;
  latest?: string;
  notes?: string;
  download?: string;
  sha256?: string;
  signature?: string;
  signatureKid?: string;
  platform?: string;
  arch?: string;
  percent: number;
  message: string;
  canInstall: boolean;
  prompt: boolean;
}

export interface RestHTTPInput {
  method: string;
  url: string;
  headers: HeaderEntry[];
  body: string;
  /** When true, `body` is base64-encoded binary (file / multipart). */
  bodyBase64?: boolean;
  useProxy: boolean;
  /** none | debug | system — system uses HTTP(S)_PROXY / env. */
  proxyMode?: 'none' | 'debug' | 'system';
  /** Max redirects; 0 disables following. Default 10. */
  redirectMax?: number;
  /** Persist / replay cookies via jar when true. */
  useCookie?: boolean;
  /** 自动 | HTTP/1.1 | HTTP/2 | HTTP/3 */
  protocol?: string;
  /** When false, skip TLS certificate verification. Default true. */
  sslVerify?: boolean;
  scriptEnabled?: boolean;
  script?: string;
  digestUser?: string;
  digestPass?: string;
  digestRealm?: string;
  digestAlgorithm?: string;
  digestQop?: string;
  digestNonce?: string;
  digestOpaque?: string;
  /** Correlates SSE chunks and lets the UI cancel this send. */
  streamId?: string;
}

export interface RestHTTPOutput {
  statusCode: number;
  statusText: string;
  protocol: string;
  durationMs: number;
  sizeBytes: number;
  headers: HeaderEntry[];
  bodyText: string;
  bodyHex: string;
  isBinary: boolean;
  contentType: string;
  timing?: TimingInfo;
  error?: string;
  /** Python script failed but HTTP still completed. */
  scriptError?: string;
  scriptLogs?: ScriptLogEntry[];
  /** Non-fatal notice (e.g. HTTP/3 proxy ignored). */
  warning?: string;
}

/** One REST send snapshot for the API history sidebar. */
export interface RestHistoryEntry {
  id: string;
  at: number;
  method: string;
  url: string;
  headers?: HeaderEntry[];
  body?: string;
  bodyType?: string;
  params?: HeaderEntry[];
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: 'header' | 'query' | string;
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  apiKind?: 'http' | 'raw' | 'websocket' | 'grpc' | string;
  grpcProtoSource?: string;
  grpcProtoPath?: string;
  grpcImportPaths?: string[];
  grpcMethod?: string;
  protocol?: string;
  statusCode?: number;
  statusText?: string;
  durationMs?: number;
  sizeBytes?: number;
  error?: string;
  folder?: string;
  name?: string;
  response?: RestHTTPOutput;
}

export interface DebugSessionMeta {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  recordCount: number;
}

export interface DebugSessionPayload {
  items: TrafficSummary[];
  records: TrafficRecord[];
}

export interface SavedSearchCondition {
  id: string;
  name: string;
  conditions: SearchCondition[];
  createdAt: string;
}

export interface WorkbenchEnvironment {
  id: string;
  name: string;
  variables?: Record<string, string>;
}

export interface WorkbenchNotification {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
}

export interface EnvVarItem {
  key: string;
  value: string;
  enabled: boolean;
  secret?: boolean;
}

export interface Environment {
  id: string;
  name: string;
  color?: string;
  isGlobal?: boolean;
  variables: Record<string, string>;
  items?: EnvVarItem[];
  selected?: boolean;
}

export interface SavedRequest {
  id: string;
  folder?: string;
  name: string;
  method: string;
  url: string;
  headers?: HeaderEntry[];
  body?: string;
  bodyType?: string;
  /** http | raw | websocket | grpc — raw opens HTTP (Raw) editor. */
  apiKind?: 'http' | 'raw' | 'websocket' | 'grpc' | string;
  params?: HeaderEntry[];
  scriptEnabled?: boolean;
  script?: string;
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: 'header' | 'query';
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  docs?: string;
  protocol?: string;
  redirectMax?: number;
  proxyMode?: 'none' | 'debug' | 'system';
  autoSaveHistory?: boolean;
  useCookie?: boolean;
  askableIdEnabled?: boolean;
  sslVerify?: boolean;
  omitParamEquals?: boolean;
  /** WebSocket ping interval seconds; 0 = off. */
  wsPingIntervalSec?: number;
  grpcProtoSource?: 'reflection' | 'local' | 'spec';
  grpcProtoPath?: string;
  grpcImportPaths?: string[];
  grpcMethod?: string;
  grpcBytesBase64?: boolean;
  bodyFileName?: string;
  bodyFileSize?: number;
  createdAt?: number;
  updatedAt?: number;
}

/** Protobuf specification file under a 规范文件夹. */
export interface SavedSpecFile {
  id: string;
  folder?: string;
  name: string;
  content?: string;
  createdAt?: number;
  updatedAt?: number;
}

/** Collection-level config (official 集合 Tab: 概览/参数/请求头/脚本/授权). */
export interface CollectionMeta {
  name: string;
  overview?: string;
  params?: HeaderEntry[];
  headers?: HeaderEntry[];
  scriptEnabled?: boolean;
  script?: string;
  authType?: 'none' | 'basic' | 'bearer' | 'apikey' | 'digest' | string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: 'header' | 'query';
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  updatedAt?: number;
}

export interface RecentFile {
  name: string;
  path?: string;
  at: number;
}

export type ScriptMode = 'mutate' | 'inspect' | 'mitm_codec' | 'on_demand';

export interface ScriptRule {
  id: string;
  name: string;
  method?: string;
  url: string;
  wildcard: boolean;
  enabled: boolean;
  onRequest: boolean;
  onResponse: boolean;
  mode?: ScriptMode;
  code: string;
}

export interface ScriptStoreEntry {
  key: string;
  value: unknown;
  updatedAtMs: number;
  expiresAtMs?: number;
}

export interface ScriptDryRunResult {
  ok: boolean;
  error?: string;
  wireModified: boolean;
  wireUrl?: string;
  wireBodyText?: string;
  shortCircuit?: {
    statusCode: number;
    headers?: Record<string, string>;
    bodyText?: string;
  };
  decoded?: DecodedPayload;
  logs?: ScriptLogEntry[];
}

export interface ScriptEnvironment {
  pythonPath: string;
  version: string;
  available: boolean;
  message: string;
}

export interface ToolboxResult {
  output: string;
  error?: string;
  meta?: string;
}

export interface IPLookupResult {
  query: string;
  ip: string;
  domain?: string;
  found: boolean;
  reason?: string;
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  isp?: string;
  org?: string;
  as?: string;
  timezone?: string;
  lat?: number;
  lon?: number;
}

export interface ProxyCommand {
  name: string;
  command: string;
}

export interface CAExport {
  content: string;
  fileName: string;
  mimeType: string;
  isBase64?: boolean;
}

export interface ReportServerStatus {
  running: boolean;
  addr: string;
}

export interface AuthUser {
  subject: string;
  name?: string;
  email?: string;
  preferredUsername?: string;
  picture?: string;
  organizationId?: string;
  roles?: string[];
  entitlements?: string[];
}

export interface AuthState {
  authenticated: boolean;
  signingIn: boolean;
  user?: AuthUser;
  error?: string;
}

export type SubscriptionPlan = 'free' | 'pro' | 'ultra';

export interface EntitlementSnapshot {
  plan: SubscriptionPlan;
  source?: 'free' | 'trial' | 'paid' | string;
  verified: boolean;
  deviceId: string;
  expiresAt?: number;
  planExpiresAt?: number;
  remainingDays?: number;
  trialEligible?: boolean;
  trialReason?: string;
  features: Record<string, boolean>;
  quotas: Record<string, number>;
  usage?: Record<string, number>;
}

export interface BillingTrialStatus {
  eligible: boolean;
  active: boolean;
  reason?: string;
  reasonText?: string;
  plan?: string;
  source?: string;
  deviceId?: string;
  remainingDays?: number;
}

export interface UpgradePromptState {
  reason: 'plan_required' | 'quota_exceeded';
  requiredPlan: SubscriptionPlan;
  key: string;
  limit?: number;
  rawMessage: string;
}

export interface BillingPlan {
  id: string;
  productId: string;
  tier: SubscriptionPlan;
  name: string;
  billingCycle: string;
  priceCents: number;
  currency: string;
  durationDays: number;
  maxDevices: number;
  active: boolean;
}

export interface BillingOrder {
  id: string;
  subject: string;
  productId: string;
  planId: string;
  amountCents: number;
  currency: string;
  provider: string;
  status: string;
  expiresAt: string;
  paidAt?: string;
  createdAt: string;
}

export interface BillingDeviceSeat {
  subject: string;
  productId: string;
  deviceId: string;
  deviceName?: string;
  platform?: string;
  lastSeenAt: string;
  createdAt: string;
  current: boolean;
}
