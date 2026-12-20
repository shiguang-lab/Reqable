import { create } from 'zustand';
import { api } from '../services/api';
import { useAppStore } from './appStore';
import type {
  Environment,
  RecentFile,
  ReportServerStatus,
  RestHistoryEntry,
  SavedRequest,
  SavedSpecFile,
  ScriptEnvironment,
  ScriptRule,
} from '../types/models';

export interface InfoModalState {
  title: string;
  lines: string[];
  copyable?: boolean;
}

interface WorkspaceState {
  toolboxOpen: boolean;
  toolboxTool: string;
  infoModal: InfoModalState | null;
  scriptModalOpen: boolean;
  scriptDraft: ScriptRule | null;
  scriptTemplatesOpen: boolean;
  /** When set,「脚本模板」应用到此回调（REST 编辑器），否则写入 scriptDraft。 */
  scriptTemplateConsumer: ((code: string, name: string) => void) | null;
  scriptEnv: ScriptEnvironment | null;
  scriptEnabled: boolean;
  scriptManagerOpen: boolean;
  liveScriptLogs: import('../types/models').ScriptLogEntry[];

  environments: Environment[];
  collections: SavedRequest[];
  collectionFolders: string[];
  specs: SavedSpecFile[];
  specFolders: string[];
  recentFiles: RecentFile[];
  restHistory: RestHistoryEntry[];
  scripts: ScriptRule[];
  reportStatus: ReportServerStatus;

  loadWorkspace: () => Promise<void>;
  refreshEnvironments: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshCollectionFolders: () => Promise<void>;
  refreshSpecs: () => Promise<void>;
  refreshSpecFolders: () => Promise<void>;
  refreshRecentFiles: () => Promise<void>;
  refreshRestHistory: () => Promise<void>;
  refreshScripts: () => Promise<void>;
  saveEnvironment: (env: Environment) => Promise<void>;
  deleteEnvironment: (id: string) => Promise<void>;
  selectEnvironment: (id: string | null) => Promise<void>;
  saveRequest: (req: SavedRequest) => Promise<void>;
  createCollectionFolder: (name: string) => Promise<string>;
  renameCollectionFolder: (oldName: string, newName: string) => Promise<string>;
  deleteCollectionFolder: (name: string) => Promise<void>;
  deleteRequest: (id: string) => Promise<void>;
  saveSpec: (spec: SavedSpecFile) => Promise<void>;
  createSpecFolder: (name: string) => Promise<string>;
  deleteSpec: (id: string) => Promise<void>;
  clearRecentFiles: () => Promise<void>;
  clearRestHistory: () => Promise<void>;
  deleteRestHistory: (id: string) => Promise<void>;
  addRestHistory: (entry: RestHistoryEntry) => Promise<void>;
  openToolbox: (tool?: string) => void;
  closeToolbox: () => void;
  showInfo: (title: string, lines: string | string[], copyable?: boolean) => void;
  closeInfo: () => void;
  openScriptModal: (draft?: ScriptRule | null) => void;
  closeScriptModal: () => void;
  setScriptManagerOpen: (open: boolean) => void;
  appendLiveScriptLogs: (logs: import('../types/models').ScriptLogEntry[]) => void;
  clearLiveScriptLogs: () => void;
  decodeRecordWithScript: (recordId: string, ruleId: string) => Promise<import('../types/models').TrafficRecord>;
  setScriptDraft: (draft: ScriptRule | null) => void;
  patchScriptDraft: (patch: Partial<ScriptRule>) => void;
  setScriptTemplatesOpen: (open: boolean) => void;
  setScriptTemplateConsumer: (fn: ((code: string, name: string) => void) | null) => void;
  saveScript: (rule: ScriptRule, opts?: { keepOpen?: boolean }) => Promise<ScriptRule>;
  deleteScript: (id: string) => Promise<void>;
  setScriptEnabled: (enabled: boolean) => Promise<void>;
  refreshReportStatus: () => Promise<void>;
  setReportStatus: (status: ReportServerStatus) => void;
}

export const GLOBAL_ENV_ID = '__global__';

function ensureGlobalEnv(list: Environment[]): Environment[] {
  const normalized = (list || []).map((e) =>
    e.id === GLOBAL_ENV_ID || e.isGlobal ? { ...e, id: GLOBAL_ENV_ID, name: '全局', isGlobal: true } : e
  );
  const global = normalized.find((e) => e.id === GLOBAL_ENV_ID);
  const custom = normalized.filter((e) => e.id !== GLOBAL_ENV_ID);
  return [
    global ?? { id: GLOBAL_ENV_ID, name: '全局', isGlobal: true, variables: {}, items: [] },
    ...custom,
  ];
}

const DEFAULT_ENV: ScriptEnvironment = {
  pythonPath: '',
  version: '',
  available: false,
  message: '',
};

/** Askable starter script shown in the script editor. */
export const DEFAULT_SCRIPT_CODE = `# Visit https://askable.com/scripting to learn more about scripting.
# There are some examples to help you get started.

from askable import *

def onRequest(context, request):
  # Prints the request url. More information can be found in the debugging console.
  # print(request.url)

  # Update the request url.
  # request.url = 'https://www.httpbin.org/get'

  # Update the request query parameters.
  # request.queries['foo'] = 'bar'
  # request.queries['hello'] = None # delete this query

  # Update the request method.
  # request.method = 'GET'

  # Update the request headers.
  # request.headers['foo'] = 'bar'
  # request.headers['hello'] = None # delete this header
  # request.headers['cookie'] = 'foo=bar; hello=world' # update cookies

  # Update the request body.
  # request.body = 'Hello World' # binary type
  # request.body = 'Hello World'.encode() # binary type
  # request.body = 'Hello World' # text type
  # request.body = {'foo': 'bar'} # json type
  # request.body = '<foo>bar</foo>' # xml type
  # request.body = 'foo=bar&hello=world' # form type
  # request.body = None # empty content
  # request.body = 'payload.bin' # from a file

  # Done
  return request

# def onResponse(context, response):
#   return response
`;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  toolboxOpen: false,
  toolboxTool: 'base64',
  infoModal: null,
  scriptModalOpen: false,
  scriptDraft: null,
  scriptTemplatesOpen: false,
  scriptTemplateConsumer: null,
  scriptEnv: null,
  scriptEnabled: false,
  scriptManagerOpen: false,
  liveScriptLogs: [],

  environments: [],
  collections: [],
  collectionFolders: [],
  specs: [],
  specFolders: [],
  recentFiles: [],
  restHistory: [],
  scripts: [],
  reportStatus: { running: false, addr: '' },

  loadWorkspace: async () => {
    const [
      environments,
      collections,
      collectionFolders,
      specs,
      specFolders,
      recentFiles,
      restHistory,
      scripts,
      scriptEnv,
      reportStatus,
    ] = await Promise.all([
      api.listEnvironments().catch(() => []),
      api.listCollections().catch(() => []),
      api.listCollectionFolders().catch(() => []),
      api.listSpecs().catch(() => []),
      api.listSpecFolders().catch(() => []),
      api.listRecentFiles().catch(() => []),
      api.listRestHistory().catch(() => []),
      api.listScriptRules().catch(() => []),
      api.scriptEnvironment().catch(() => DEFAULT_ENV),
      api.reportStatus().catch(() => ({ running: false, addr: '' })),
    ]);
    const interception = useAppStore.getState().interceptionConfig;
    set({
      environments: ensureGlobalEnv(environments),
      collections,
      collectionFolders,
      specs,
      specFolders,
      recentFiles,
      restHistory,
      scripts,
      scriptEnv,
      reportStatus,
      scriptEnabled: Boolean(interception.scriptEnabled),
    });
  },

  refreshEnvironments: async () =>
    set({ environments: ensureGlobalEnv(await api.listEnvironments().catch(() => [])) }),
  refreshCollections: async () => set({ collections: await api.listCollections().catch(() => []) }),
  refreshCollectionFolders: async () =>
    set({ collectionFolders: await api.listCollectionFolders().catch(() => []) }),
  refreshSpecs: async () => set({ specs: await api.listSpecs().catch(() => []) }),
  refreshSpecFolders: async () => set({ specFolders: await api.listSpecFolders().catch(() => []) }),
  refreshRecentFiles: async () => set({ recentFiles: await api.listRecentFiles().catch(() => []) }),
  refreshRestHistory: async () => set({ restHistory: await api.listRestHistory().catch(() => []) }),
  refreshScripts: async () => set({ scripts: await api.listScriptRules().catch(() => []) }),

  saveEnvironment: async (env) => {
    const id = env.id || `env_${Date.now()}`;
    const nextEnv: Environment = { ...env, id };
    const existing = ensureGlobalEnv(get().environments);
    const exists = existing.some((e) => e.id === id);
    const items = exists
      ? existing.map((e) => (e.id === id ? nextEnv : e))
      : [...existing, nextEnv];
    await api.saveEnvironments(items);
    set({ environments: ensureGlobalEnv(items) });
    useAppStore.getState().showToast(`环境已保存：${nextEnv.name}`);
  },
  deleteEnvironment: async (id) => {
    if (id === GLOBAL_ENV_ID) return;
    const items = ensureGlobalEnv(get().environments).filter((e) => e.id !== id);
    await api.saveEnvironments(items);
    set({ environments: items });
  },
  selectEnvironment: async (id) => {
    const items = ensureGlobalEnv(get().environments).map((e) => ({
      ...e,
      selected: !e.isGlobal && e.id === id,
    }));
    await api.saveEnvironments(items);
    set({ environments: items });
    const env = items.find((e) => !e.isGlobal && e.id === id);
    useAppStore.getState().showToast(env ? `已切换环境：${env.name}` : '已切换为无环境');
  },

  saveRequest: async (req) => {
    await api.saveRequest(req);
    await Promise.all([get().refreshCollections(), get().refreshCollectionFolders()]);
    useAppStore.getState().showToast(`已保存到集合：${req.name}`);
  },
  createCollectionFolder: async (name) => {
    const folders = await api.createCollectionFolder(name);
    set({ collectionFolders: folders });
    useAppStore.getState().showToast(`已新建集合：${name}`);
    return name;
  },
  renameCollectionFolder: async (oldName, newName) => {
    const folders = await api.renameCollectionFolder(oldName, newName);
    set({ collectionFolders: folders });
    await get().refreshCollections();
    useAppStore.getState().showToast(`已重命名集合：${newName}`);
    return newName;
  },
  deleteCollectionFolder: async (name) => {
    const folders = await api.deleteCollectionFolder(name);
    set({ collectionFolders: folders });
    await get().refreshCollections();
    useAppStore.getState().showToast(`已删除集合：${name}`);
  },
  deleteRequest: async (id) => {
    await api.deleteRequest(id);
    await get().refreshCollections();
  },
  saveSpec: async (spec) => {
    await api.saveSpec(spec);
    await Promise.all([get().refreshSpecs(), get().refreshSpecFolders()]);
    useAppStore.getState().showToast(`已保存规范文件：${spec.name}`);
  },
  createSpecFolder: async (name) => {
    const folders = await api.createSpecFolder(name);
    set({ specFolders: folders });
    useAppStore.getState().showToast(`已新建规范文件夹：${name}`);
    return name;
  },
  deleteSpec: async (id) => {
    await api.deleteSpec(id);
    await get().refreshSpecs();
  },
  clearRecentFiles: async () => {
    await api.clearRecentFiles();
    await get().refreshRecentFiles();
  },
  clearRestHistory: async () => {
    await api.clearRestHistory();
    await get().refreshRestHistory();
  },
  deleteRestHistory: async (id) => {
    const restHistory = await api.deleteRestHistory(id);
    set({ restHistory });
  },
  addRestHistory: async (entry) => {
    const restHistory = await api.addRestHistory(entry);
    set({ restHistory });
  },

  openToolbox: (tool) => set({ toolboxOpen: true, toolboxTool: tool || 'base64' }),
  closeToolbox: () => set({ toolboxOpen: false }),
  showInfo: (title, lines, copyable = true) =>
    set({ infoModal: { title, lines: Array.isArray(lines) ? lines : [lines], copyable } }),
  closeInfo: () => set({ infoModal: null }),

  openScriptModal: (draft = null) => {
    const base: ScriptRule = {
      id: '',
      name: '未命名',
      method: '',
      url: '',
      wildcard: false,
      enabled: true,
      onRequest: true,
      onResponse: false,
      mode: 'mutate',
      code: DEFAULT_SCRIPT_CODE,
    };
    const next = draft ? { ...base, ...draft } : base;
    if (!next.mode) next.mode = 'mutate';
    if (!next.code?.trim()) next.code = DEFAULT_SCRIPT_CODE;
    if (!next.name?.trim()) next.name = '未命名';
    set({
      scriptModalOpen: true,
      scriptTemplatesOpen: false,
      scriptDraft: next,
    });
  },
  closeScriptModal: () => set({ scriptModalOpen: false, scriptDraft: null, scriptTemplatesOpen: false }),
  setScriptManagerOpen: (open) => set({ scriptManagerOpen: open }),
  appendLiveScriptLogs: (logs) =>
    set((s) => ({
      liveScriptLogs: [...s.liveScriptLogs, ...(logs || [])].slice(-200),
    })),
  clearLiveScriptLogs: () => set({ liveScriptLogs: [] }),
  decodeRecordWithScript: async (recordId, ruleId) => {
    const rec = await api.decodeTrafficRecord(recordId, ruleId);
    if (rec && rec.id) {
      if (useAppStore.getState().selectedDetail?.id === rec.id) {
        useAppStore.setState({ selectedDetail: rec });
      }
      void useAppStore.getState().refreshTraffic();
    }
    return rec;
  },
  setScriptDraft: (draft) => set({ scriptDraft: draft }),
  patchScriptDraft: (patch) => {
    const cur = get().scriptDraft;
    if (!cur) return;
    set({ scriptDraft: { ...cur, ...patch } });
  },
  setScriptTemplatesOpen: (open) =>
    set((s) => ({
      scriptTemplatesOpen: open,
      scriptTemplateConsumer: open ? s.scriptTemplateConsumer : null,
    })),
  setScriptTemplateConsumer: (fn) => set({ scriptTemplateConsumer: fn }),
  saveScript: async (rule, opts) => {
    const toSave: ScriptRule = {
      ...rule,
      id: rule.id?.trim() ? rule.id : `script_${Date.now()}`,
      name: rule.name?.trim() || '未命名',
    };
    const list = await api.saveScriptRule(toSave);
    set({ scripts: list });
    if (opts?.keepOpen) {
      const saved = list.find((r) => r.id === toSave.id) ?? toSave;
      set({ scriptDraft: saved });
    } else {
      set({ scriptModalOpen: false, scriptDraft: null, scriptTemplatesOpen: false });
      useAppStore.getState().showToast(`脚本已保存：${toSave.name}`);
    }
    return toSave;
  },
  deleteScript: async (id) => {
    await api.deleteScriptRule(id);
    await get().refreshScripts();
  },
  setScriptEnabled: async (enabled) => {
    const cfg = await api.setScriptEnabled(enabled);
    set({ scriptEnabled: Boolean((cfg as unknown as { scriptEnabled?: boolean }).scriptEnabled) });
    useAppStore.setState((s) => ({ interceptionConfig: { ...s.interceptionConfig, ...cfg } }));
  },
  refreshReportStatus: async () => set({ reportStatus: await api.reportStatus().catch(() => ({ running: false, addr: '' })) }),
  setReportStatus: (status) => set({ reportStatus: status }),
}));

export function downloadText(content: string, filename: string, mime = 'text/plain', isBase64 = false) {
  let blobPart: BlobPart = content;
  if (isBase64) {
    const raw = atob(content);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      bytes[i] = raw.charCodeAt(i);
    }
    blobPart = bytes;
  }
  const blob = new Blob([blobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
