import { create } from 'zustand';
import { api } from '../services/api';
import { useAppStore } from './appStore';
import type {
  Environment,
  RecentFile,
  ReportServerStatus,
  SavedRequest,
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
  scriptEnv: ScriptEnvironment | null;
  scriptEnabled: boolean;

  environments: Environment[];
  collections: SavedRequest[];
  recentFiles: RecentFile[];
  scripts: ScriptRule[];
  reportStatus: ReportServerStatus;

  loadWorkspace: () => Promise<void>;
  refreshEnvironments: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshRecentFiles: () => Promise<void>;
  refreshScripts: () => Promise<void>;
  saveEnvironment: (env: Environment) => Promise<void>;
  deleteEnvironment: (id: string) => Promise<void>;
  selectEnvironment: (id: string | null) => Promise<void>;
  saveRequest: (req: SavedRequest) => Promise<void>;
  deleteRequest: (id: string) => Promise<void>;
  clearRecentFiles: () => Promise<void>;
  openToolbox: (tool?: string) => void;
  closeToolbox: () => void;
  showInfo: (title: string, lines: string | string[], copyable?: boolean) => void;
  closeInfo: () => void;
  openScriptModal: (draft?: ScriptRule | null) => void;
  closeScriptModal: () => void;
  saveScript: (rule: ScriptRule) => Promise<void>;
  deleteScript: (id: string) => Promise<void>;
  setScriptEnabled: (enabled: boolean) => Promise<void>;
  refreshReportStatus: () => Promise<void>;
  setReportStatus: (status: ReportServerStatus) => void;
}

const DEFAULT_ENV: ScriptEnvironment = {
  pythonPath: '',
  version: '',
  available: false,
  message: '',
};

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  toolboxOpen: false,
  toolboxTool: 'base64',
  infoModal: null,
  scriptModalOpen: false,
  scriptDraft: null,
  scriptEnv: null,
  scriptEnabled: false,

  environments: [],
  collections: [],
  recentFiles: [],
  scripts: [],
  reportStatus: { running: false, addr: '' },

  loadWorkspace: async () => {
    const [environments, collections, recentFiles, scripts, scriptEnv, reportStatus] = await Promise.all([
      api.listEnvironments().catch(() => []),
      api.listCollections().catch(() => []),
      api.listRecentFiles().catch(() => []),
      api.listScriptRules().catch(() => []),
      api.scriptEnvironment().catch(() => DEFAULT_ENV),
      api.reportStatus().catch(() => ({ running: false, addr: '' })),
    ]);
    const interception = useAppStore.getState().interceptionConfig;
    set({
      environments,
      collections,
      recentFiles,
      scripts,
      scriptEnv,
      reportStatus,
      scriptEnabled: Boolean(interception.scriptEnabled),
    });
  },

  refreshEnvironments: async () => set({ environments: await api.listEnvironments().catch(() => []) }),
  refreshCollections: async () => set({ collections: await api.listCollections().catch(() => []) }),
  refreshRecentFiles: async () => set({ recentFiles: await api.listRecentFiles().catch(() => []) }),
  refreshScripts: async () => set({ scripts: await api.listScriptRules().catch(() => []) }),

  saveEnvironment: async (env) => {
    const items = [...get().environments.filter((e) => e.id !== env.id), env];
    await api.saveEnvironments(items);
    await get().refreshEnvironments();
    useAppStore.getState().showToast(`环境已保存：${env.name}`);
  },
  deleteEnvironment: async (id) => {
    const items = get().environments.filter((e) => e.id !== id);
    await api.saveEnvironments(items);
    await get().refreshEnvironments();
  },
  selectEnvironment: async (id) => {
    const items = get().environments.map((e) => ({ ...e, selected: e.id === id }));
    await api.saveEnvironments(items);
    set({ environments: items });
    const env = items.find((e) => e.id === id);
    useAppStore.getState().showToast(env ? `已切换环境：${env.name}` : '已切换为无环境');
  },

  saveRequest: async (req) => {
    await api.saveRequest(req);
    await get().refreshCollections();
    useAppStore.getState().showToast(`已保存到集合：${req.name}`);
  },
  deleteRequest: async (id) => {
    await api.deleteRequest(id);
    await get().refreshCollections();
  },
  clearRecentFiles: async () => {
    await api.clearRecentFiles();
    await get().refreshRecentFiles();
  },

  openToolbox: (tool) => set({ toolboxOpen: true, toolboxTool: tool || 'base64' }),
  closeToolbox: () => set({ toolboxOpen: false }),
  showInfo: (title, lines, copyable = true) =>
    set({ infoModal: { title, lines: Array.isArray(lines) ? lines : [lines], copyable } }),
  closeInfo: () => set({ infoModal: null }),

  openScriptModal: (draft = null) =>
    set({ scriptModalOpen: true, scriptDraft: draft ?? ({
      id: '',
      name: '',
      url: '*',
      wildcard: true,
      enabled: true,
      onRequest: true,
      onResponse: false,
      code: '# ctx is a JSON object: method, url, headers, body(base64)\ndef handle(ctx):\n    return ctx\n',
    }) }),
  closeScriptModal: () => set({ scriptModalOpen: false, scriptDraft: null }),
  saveScript: async (rule) => {
    await api.saveScriptRule(rule);
    await get().refreshScripts();
    set({ scriptModalOpen: false, scriptDraft: null });
    useAppStore.getState().showToast(`脚本已保存：${rule.name}`);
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

export function downloadText(content: string, filename: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
