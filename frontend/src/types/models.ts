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

export interface TimingInfo {
  startMs: number;
  dnsMs: number;
  connectMs: number;
  tlsMs: number;
  sendMs: number;
  waitMs: number;
  receiveMs: number;
  totalMs: number;
}

export interface TLSInfo {
  version?: string;
  cipherSuite?: string;
  alpn?: string;
  serverName?: string;
  intercepted: boolean;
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
  matchedRuleNames?: string[];
  reqHeaders?: Record<string, string>;
  respHeaders?: Record<string, string>;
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
  tls?: TLSInfo;
  keepAlive: boolean;
  streamId?: string;
  bookmarked: boolean;
  bookmarkColor?: string;
  favorited?: boolean;
  highlight?: string;
  note?: string;
  matchedRules?: MatchedRuleRef[];
  wsFrames?: WSFrame[];
  streaming?: boolean;
}

export interface GatewayRule {
  id: string;
  name: string;
  enabled: boolean;
  url: string;
  wildcard: boolean;
  action: 'block' | 'allow';
}

export interface MirrorRule {
  id: string;
  name: string;
  enabled: boolean;
  sourceUrl: string;
  wildcard: boolean;
  targetUrl: string;
}

export interface BreakpointRule {
  id: string;
  name: string;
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

export interface InterceptionConfig {
  sslProxyingEnabled: boolean;
  turboMode: boolean;
  incognitoMode: boolean;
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
  totalCount: number;
  filteredCount: number;
  workbench: WorkbenchSnapshot;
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

export interface AppPrefs {
  proxyHost: string;
  proxyPort: number;
  autoSystemProxy?: boolean;
  overrideSystemProxy: boolean;
  recording: boolean;
  rewriteEnabled: boolean;
  secondaryProxyUrl?: string;
  sslBypassHosts?: string[];
  themeMode: 'dark' | 'light';
  accentColor: string;
  splitDirection: 'vertical' | 'horizontal';
  workbenchVisible: boolean;
}

export interface RestHTTPInput {
  method: string;
  url: string;
  headers: HeaderEntry[];
  body: string;
  useProxy: boolean;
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
  error?: string;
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

export interface Environment {
  id: string;
  name: string;
  variables: Record<string, string>;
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
  createdAt?: number;
  updatedAt?: number;
}

export interface RecentFile {
  name: string;
  path?: string;
  at: number;
}

export interface ScriptRule {
  id: string;
  name: string;
  url: string;
  wildcard: boolean;
  enabled: boolean;
  onRequest: boolean;
  onResponse: boolean;
  code: string;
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

export interface ProxyCommand {
  name: string;
  command: string;
}

export interface CAExport {
  content: string;
  fileName: string;
  mimeType: string;
}

export interface ReportServerStatus {
  running: boolean;
  addr: string;
}
