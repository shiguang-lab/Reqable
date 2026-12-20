import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { SearchIcon } from '../atoms/AskableIcons';
import { normalizeMirrorRule, useAppStore } from '../../store/appStore';
import { downloadText } from '../../store/workspaceStore';
import { exportMirrorRule, parseMirrorImportPayload } from '../../lib/ruleIO';
import type { MirrorRewriteMode, MirrorRule } from '../../types/models';
import {
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Radio,
  Scrollbar,
  TextInput,
} from '../ui';

const MenuShortcut: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box component="span" sx={{ ml: 'auto', pl: '16px', fontSize: 'var(--fs-sm)', opacity: 0.55 }}>
    {children}
  </Box>
);

const emptyFolderCheckboxSx = {
  color: 'var(--text-secondary)',
  '&:hover': {
    backgroundColor: 'color-mix(in srgb, var(--text-secondary) 14%, transparent)',
  },
  '&.Mui-checked, &.MuiCheckbox-indeterminate': {
    color: 'var(--text-secondary)',
  },
} as const;

const TABLE_GRID = '36px minmax(100px, 0.8fr) minmax(140px, 1.2fr) minmax(140px, 1.2fr)';

const MR_FOLDERS_KEY = 'askable.mirrorFolders.v1';
const MR_FOLDER_ENABLED_KEY = 'askable.mirrorFolderEnabled.v1';
const MR_ROOT_ORDER_KEY = 'askable.mirrorRootOrder.v1';

type MirrorRootItem =
  | { kind: 'rule'; id: string }
  | { kind: 'folder'; name: string };

function loadMirrorFolders(): string[] {
  try {
    const raw = localStorage.getItem(MR_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveMirrorFolders(folders: string[]) {
  try {
    localStorage.setItem(MR_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

function loadFolderEnabled(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(MR_FOLDER_ENABLED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveFolderEnabled(map: Record<string, boolean>) {
  try {
    localStorage.setItem(MR_FOLDER_ENABLED_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function loadMirrorRootOrder(): MirrorRootItem[] {
  try {
    const raw = localStorage.getItem(MR_ROOT_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is MirrorRootItem => {
      if (!x || typeof x !== 'object') return false;
      if (x.kind === 'rule' && typeof x.id === 'string') return true;
      if (x.kind === 'folder' && typeof x.name === 'string') return true;
      return false;
    });
  } catch {
    return [];
  }
}

function saveMirrorRootOrder(order: MirrorRootItem[]) {
  try {
    localStorage.setItem(MR_ROOT_ORDER_KEY, JSON.stringify(order));
  } catch {
    // ignore
  }
}

function appendMirrorRootItem(item: MirrorRootItem) {
  const order = loadMirrorRootOrder();
  const exists =
    item.kind === 'rule'
      ? order.some((x) => x.kind === 'rule' && x.id === item.id)
      : order.some((x) => x.kind === 'folder' && x.name === item.name);
  if (!exists) saveMirrorRootOrder([...order, item]);
}

function removeMirrorRootItem(item: MirrorRootItem) {
  saveMirrorRootOrder(
    loadMirrorRootOrder().filter((x) =>
      item.kind === 'rule'
        ? !(x.kind === 'rule' && x.id === item.id)
        : !(x.kind === 'folder' && x.name === item.name)
    )
  );
}

function renameMirrorRootFolder(from: string, to: string) {
  saveMirrorRootOrder(
    loadMirrorRootOrder().map((x) =>
      x.kind === 'folder' && x.name === from ? { kind: 'folder' as const, name: to } : x
    )
  );
}

/** Keep root order in sync; missing items append at end (creation order). */
function reconcileMirrorRootOrder(folders: string[], rootRuleIds: string[]): MirrorRootItem[] {
  const folderSet = new Set(folders);
  const ruleSet = new Set(rootRuleIds);
  const seenFolders = new Set<string>();
  const seenRules = new Set<string>();
  const next: MirrorRootItem[] = [];
  for (const item of loadMirrorRootOrder()) {
    if (item.kind === 'folder') {
      if (folderSet.has(item.name) && !seenFolders.has(item.name)) {
        next.push(item);
        seenFolders.add(item.name);
      }
    } else if (ruleSet.has(item.id) && !seenRules.has(item.id)) {
      next.push(item);
      seenRules.add(item.id);
    }
  }
  for (const id of rootRuleIds) {
    if (!seenRules.has(id)) next.push({ kind: 'rule', id });
  }
  for (const name of folders) {
    if (!seenFolders.has(name)) next.push({ kind: 'folder', name });
  }
  saveMirrorRootOrder(next);
  return next;
}

const fieldLabelSx = {
  mb: '6px',
  fontSize: 'var(--fs-base)',
  color: 'var(--text-secondary)',
} as const;

const fieldInputSx = {
  boxSizing: 'border-box',
  height: '34px',
  width: '100%',
  m: 0,
  borderRadius: '4px',
  border: '1px solid #464648 !important',
  backgroundColor: '#242426',
  px: '10px',
  fontSize: 'var(--fs-lg)',
  fontFamily: 'var(--font-sans)',
  color: 'var(--text-primary)',
  outline: 'none',
  '&:hover': { borderColor: '#5a5a5c !important' },
  '&:focus': { borderColor: 'var(--accent) !important' },
} as const;

function MirrorModeRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: MirrorRewriteMode;
  options: { value: MirrorRewriteMode; label: string }[];
  onChange: (v: MirrorRewriteMode) => void;
}) {
  return (
    <Box>
      <Box sx={fieldLabelSx}>{label}</Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
        {options.map((opt) => (
          <Radio
            key={opt.value}
            name={`mirror-mode-${label}`}
            checked={value === opt.value}
            label={opt.label}
            onCheckedChange={(v) => v && onChange(opt.value)}
          />
        ))}
      </Box>
    </Box>
  );
}

/** Official「新建镜像 / 编辑镜像」form — stacked above manager. */
export const MirrorFormModal: React.FC = () => {
  const form = useAppStore((s) => s.mirrorForm);
  const close = useAppStore((s) => s.closeMirrorForm);
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const showToast = useAppStore((s) => s.showToast);

  const [name, setName] = useState('未命名');
  const [domain, setDomain] = useState('');
  const [target, setTarget] = useState('');
  const [hostHeader, setHostHeader] = useState<MirrorRewriteMode>('preserve');
  const [sni, setSni] = useState<MirrorRewriteMode>('preserve');
  const [certCN, setCertCN] = useState<MirrorRewriteMode>('preserve');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form) return;
    const draft = normalizeMirrorRule(form.draft);
    setName(draft.name || '未命名');
    setDomain(draft.domain || '');
    setTarget(draft.target || '');
    setHostHeader(draft.hostHeader);
    setSni(draft.sni);
    setCertCN(draft.certCN);
    setSaving(false);
  }, [form]);

  const canSubmit = domain.trim().length > 0 && target.trim().length > 0 && !saving;

  const handleDone = async () => {
    if (!form || !canSubmit) return;
    setSaving(true);
    try {
      const nextRule: MirrorRule = {
        ...normalizeMirrorRule(form.draft),
        id: form.mode === 'edit' && form.draft.id ? form.draft.id : `mr_${Date.now()}`,
        name: name.trim() || '未命名',
        domain: domain.trim(),
        target: target.trim(),
        hostHeader,
        sni,
        certCN,
        enabled: form.draft.enabled ?? true,
      };
      const rules =
        form.mode === 'edit'
          ? config.mirrorRules.map((r) => (r.id === nextRule.id ? nextRule : r))
          : [...config.mirrorRules, nextRule];
      if (form.mode !== 'edit' && !(nextRule.folder || '')) {
        appendMirrorRootItem({ kind: 'rule', id: nextRule.id });
      }
      await saveConfig({
        ...config,
        mirrorEnabled: true,
        mirrorRules: rules,
      });
      close();
      showToast(form.mode === 'edit' ? '镜像已更新' : '镜像已创建');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '保存失败'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AskableModal
      open={Boolean(form)}
      onOpenChange={(o) => !o && close()}
      title={form?.mode === 'edit' ? '编辑镜像' : '新建镜像'}
      width={640}
      height={520}
      showClose={false}
      zIndex={1400}
      bodySx={{ p: '14px 16px' }}
      footerRight={
        <>
          <AskableModalActionButton onClick={close}>取消</AskableModalActionButton>
          <AskableModalActionButton disabled={!canSubmit} onClick={() => void handleDone()}>
            {saving ? '保存中…' : '完成'}
          </AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <Box>
          <Box sx={fieldLabelSx}>名称</Box>
          <TextInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            sx={fieldInputSx}
          />
        </Box>

        <Box>
          <Box sx={fieldLabelSx}>域名</Box>
          <TextInput
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="www.example.com (支持通配符 * 和 ?)"
            sx={fieldInputSx}
          />
        </Box>

        <Box>
          <Box sx={fieldLabelSx}>映射到</Box>
          <TextInput
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="www.mirror.com"
            sx={fieldInputSx}
          />
        </Box>

        <MirrorModeRow
          label="Host头部"
          value={hostHeader}
          onChange={setHostHeader}
          options={[
            { value: 'preserve', label: '保留' },
            { value: 'connect', label: '使用CONNECT地址' },
            { value: 'mirror', label: '使用镜像地址' },
          ]}
        />
        <MirrorModeRow
          label="SNI"
          value={sni}
          onChange={setSni}
          options={[
            { value: 'preserve', label: '保留' },
            { value: 'connect', label: '使用CONNECT域名' },
            { value: 'mirror', label: '使用镜像域名' },
          ]}
        />
        <MirrorModeRow
          label="证书CN"
          value={certCN}
          onChange={setCertCN}
          options={[
            { value: 'preserve', label: '保留' },
            { value: 'connect', label: '使用CONNECT域名' },
            { value: 'mirror', label: '使用镜像域名' },
          ]}
        />
      </Box>
    </AskableModal>
  );
};

/** Official「新建文件夹」for mirror groups. */
export const MirrorFolderModal: React.FC = () => {
  const open = useAppStore((s) => s.mirrorFolderFormOpen);
  const setOpen = useAppStore((s) => s.setMirrorFolderFormOpen);
  const showToast = useAppStore((s) => s.showToast);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setName('');
  }, [open]);

  const canSubmit = name.trim().length > 0;

  const handleDone = () => {
    if (!canSubmit) return;
    const folders = loadMirrorFolders();
    const next = name.trim();
    if (!folders.includes(next)) {
      saveMirrorFolders([...folders, next]);
      appendMirrorRootItem({ kind: 'folder', name: next });
      const enabled = loadFolderEnabled();
      enabled[next] = true;
      saveFolderEnabled(enabled);
    }
    setOpen(false);
    showToast(`已新建文件夹：${next}`);
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="新建文件夹"
      width={420}
      showClose={false}
      zIndex={1400}
      inset={false}
      footerRight={
        <>
          <AskableModalActionButton onClick={() => setOpen(false)}>取消</AskableModalActionButton>
          <AskableModalActionButton disabled={!canSubmit} onClick={handleDone}>
            完成
          </AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ px: '20px', pt: '4px', pb: '8px' }}>
        <Box component="label" sx={fieldLabelSx}>
          名称
          <Box component="span" sx={{ color: '#ef4444', ml: '2px' }}>
            *
          </Box>
        </Box>
        <TextInput
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSubmit) handleDone();
          }}
          sx={fieldInputSx}
        />
      </Box>
    </AskableModal>
  );
};

/** Official「镜像列表」manager. */
export const MirrorManagerModal: React.FC = () => {
  const open = useAppStore((s) => s.mirrorManagerOpen);
  const close = useAppStore((s) => s.closeMirrorManager);
  const formOpen = useAppStore((s) => Boolean(s.mirrorForm));
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const search = useAppStore((s) => s.mirrorSearch);
  const setSearch = useAppStore((s) => s.setMirrorSearch);
  const openCreate = useAppStore((s) => s.openMirrorCreate);
  const openEdit = useAppStore((s) => s.openMirrorEdit);
  const setFolderFormOpen = useAppStore((s) => s.setMirrorFolderFormOpen);
  const folderFormOpen = useAppStore((s) => s.mirrorFolderFormOpen);
  const showToast = useAppStore((s) => s.showToast);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [folders, setFolders] = useState<string[]>(() => loadMirrorFolders());
  const [folderEnabled, setFolderEnabled] = useState<Record<string, boolean>>(() =>
    loadFolderEnabled()
  );
  const [rootOrder, setRootOrder] = useState<MirrorRootItem[]>(() => loadMirrorRootOrder());
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const syncRootOrder = (nextFolders: string[], rules: MirrorRule[]) => {
    const rootIds = rules.filter((r) => !(r.folder || '')).map((r) => r.id);
    setRootOrder(reconcileMirrorRootOrder(nextFolders, rootIds));
  };

  useEffect(() => {
    if (open) {
      const nextFolders = loadMirrorFolders();
      setFolders(nextFolders);
      setFolderEnabled(loadFolderEnabled());
      syncRootOrder(nextFolders, config.mirrorRules || []);
      setSelectedId(null);
      setSelectedFolder(null);
      setRenamingFolder(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!folderFormOpen) {
      const nextFolders = loadMirrorFolders();
      setFolders(nextFolders);
      setFolderEnabled(loadFolderEnabled());
      syncRootOrder(nextFolders, config.mirrorRules || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderFormOpen]);

  useEffect(() => {
    if (!open) return;
    syncRootOrder(folders, config.mirrorRules || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mirrorRules, folders, open]);

  const q = search.trim().toLowerCase();

  const matchesRule = (r: MirrorRule) => {
    if (!q) return true;
    const n = normalizeMirrorRule(r);
    return (
      n.name.toLowerCase().includes(q) ||
      n.domain.toLowerCase().includes(q) ||
      n.target.toLowerCase().includes(q) ||
      (n.folder || '').toLowerCase().includes(q)
    );
  };

  const allRules = config.mirrorRules || [];

  const persistFolders = (next: string[]) => {
    saveMirrorFolders(next);
    setFolders(next);
  };

  const persistFolderEnabled = (next: Record<string, boolean>) => {
    saveFolderEnabled(next);
    setFolderEnabled(next);
  };

  const patchRule = async (id: string, patch: Partial<MirrorRule>) => {
    await saveConfig({
      ...config,
      mirrorRules: config.mirrorRules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const setFolderEnabledState = async (folderName: string, enabled: boolean) => {
    persistFolderEnabled({ ...folderEnabled, [folderName]: enabled });
    const hasRules = allRules.some((r) => (r.folder || '') === folderName);
    if (hasRules) {
      await saveConfig({
        ...config,
        mirrorRules: config.mirrorRules.map((r) =>
          (r.folder || '') === folderName ? { ...r, enabled } : r
        ),
      });
    }
  };

  const siblingRules = (rule: MirrorRule) => {
    const folder = rule.folder || '';
    return allRules.filter((r) => (r.folder || '') === folder);
  };

  const handleDuplicateRule = async (rule: MirrorRule) => {
    const copy: MirrorRule = {
      ...rule,
      id: `mr_${Date.now()}`,
      name: `${rule.name || '未命名'} 副本`,
    };
    const idx = allRules.findIndex((r) => r.id === rule.id);
    const next = [...allRules];
    next.splice(idx + 1, 0, copy);
    if (!(copy.folder || '')) {
      const order = loadMirrorRootOrder();
      const at = order.findIndex((x) => x.kind === 'rule' && x.id === rule.id);
      const item: MirrorRootItem = { kind: 'rule', id: copy.id };
      if (at >= 0) order.splice(at + 1, 0, item);
      else order.push(item);
      saveMirrorRootOrder(order);
      setRootOrder(order);
    }
    await saveConfig({ ...config, mirrorRules: next });
    setSelectedId(copy.id);
    showToast('已复制新建镜像');
  };

  const handleDeleteRule = async (ruleId: string) => {
    removeMirrorRootItem({ kind: 'rule', id: ruleId });
    setRootOrder(loadMirrorRootOrder());
    await saveConfig({
      ...config,
      mirrorRules: allRules.filter((r) => r.id !== ruleId),
    });
    if (selectedId === ruleId) setSelectedId(null);
  };

  const persistRootOrder = (next: MirrorRootItem[]) => {
    saveMirrorRootOrder(next);
    setRootOrder(next);
  };

  const handleMoveRootItem = (item: MirrorRootItem, direction: -1 | 1) => {
    const idx = rootOrder.findIndex((x) =>
      item.kind === 'rule'
        ? x.kind === 'rule' && x.id === item.id
        : x.kind === 'folder' && x.name === item.name
    );
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= rootOrder.length) return;
    const next = [...rootOrder];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    persistRootOrder(next);
  };

  const handleMoveRule = async (rule: MirrorRule, direction: -1 | 1) => {
    if (!(rule.folder || '')) {
      handleMoveRootItem({ kind: 'rule', id: rule.id }, direction);
      return;
    }
    const siblings = siblingRules(rule);
    const siblingIdx = siblings.findIndex((r) => r.id === rule.id);
    const swapIdx = siblingIdx + direction;
    if (siblingIdx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const a = siblings[siblingIdx];
    const b = siblings[swapIdx];
    const ia = allRules.findIndex((r) => r.id === a.id);
    const ib = allRules.findIndex((r) => r.id === b.id);
    const next = [...allRules];
    next[ia] = b;
    next[ib] = a;
    await saveConfig({ ...config, mirrorRules: next });
  };

  const handleMoveRuleToFolder = async (rule: MirrorRule, folderName: string) => {
    const fromRoot = !(rule.folder || '');
    const toRoot = !folderName;
    if (fromRoot && !toRoot) {
      removeMirrorRootItem({ kind: 'rule', id: rule.id });
      setRootOrder(loadMirrorRootOrder());
    } else if (!fromRoot && toRoot) {
      appendMirrorRootItem({ kind: 'rule', id: rule.id });
      setRootOrder(loadMirrorRootOrder());
    }
    await patchRule(rule.id, { folder: folderName });
    if (folderName) {
      setCollapsedFolders((prev) => ({ ...prev, [folderName]: false }));
    }
  };

  const handleDeleteFolder = async (folderName: string) => {
    persistFolders(folders.filter((f) => f !== folderName));
    removeMirrorRootItem({ kind: 'folder', name: folderName });
    const released = allRules.filter((r) => (r.folder || '') === folderName);
    let order = loadMirrorRootOrder();
    for (const r of released) {
      if (!order.some((x) => x.kind === 'rule' && x.id === r.id)) {
        order = [...order, { kind: 'rule', id: r.id }];
      }
    }
    persistRootOrder(order);
    const nextEnabled = { ...folderEnabled };
    delete nextEnabled[folderName];
    persistFolderEnabled(nextEnabled);
    await saveConfig({
      ...config,
      mirrorRules: allRules.map((r) =>
        (r.folder || '') === folderName ? { ...r, folder: '' } : r
      ),
    });
    if (selectedFolder === folderName) setSelectedFolder(null);
  };

  const handleMoveFolder = (folderName: string, direction: -1 | 1) => {
    handleMoveRootItem({ kind: 'folder', name: folderName }, direction);
  };

  const commitRenameFolder = async () => {
    const from = renamingFolder;
    if (!from) return;
    const to = renameValue.trim();
    setRenamingFolder(null);
    if (!to || to === from) return;
    if (folders.includes(to)) {
      showToast('文件夹已存在');
      return;
    }
    persistFolders(folders.map((f) => (f === from ? to : f)));
    renameMirrorRootFolder(from, to);
    setRootOrder(loadMirrorRootOrder());
    const nextEnabled = { ...folderEnabled };
    if (from in nextEnabled) {
      nextEnabled[to] = nextEnabled[from];
      delete nextEnabled[from];
      persistFolderEnabled(nextEnabled);
    }
    await saveConfig({
      ...config,
      mirrorRules: allRules.map((r) =>
        (r.folder || '') === from ? { ...r, folder: to } : r
      ),
    });
    if (selectedFolder === from) setSelectedFolder(to);
  };

  const handleExportRule = (rule: MirrorRule) => {
    downloadText(
      JSON.stringify(exportMirrorRule(normalizeMirrorRule(rule)), null, 2),
      `${(rule.name || 'mirror').replace(/[\\/:*?"<>|]/g, '_')}.json`,
      'application/json'
    );
    showToast('已导出镜像规则');
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const chunks: MirrorRule[] = [];
      for (const file of files) {
        chunks.push(...parseMirrorImportPayload(JSON.parse(await file.text())));
      }
      const imported = chunks.map((item) => {
        const n = normalizeMirrorRule(item);
        return {
          ...n,
          id: item.id || `mr_${Date.now()}`,
          name: n.name?.trim() || '未命名',
          folder: n.folder || '',
          enabled: n.enabled ?? true,
        };
      });
      if (imported.length === 0) {
        showToast('未识别到有效的镜像规则');
        return;
      }
      const folderNames = new Set(folders);
      for (const item of imported) {
        if (item.folder && !folderNames.has(item.folder)) {
          folderNames.add(item.folder);
        }
      }
      const nextFolders = [...folderNames];
      persistFolders(nextFolders);
      for (const name of folderNames) {
        if (!folders.includes(name)) appendMirrorRootItem({ kind: 'folder', name });
      }
      for (const item of imported) {
        if (!(item.folder || '')) appendMirrorRootItem({ kind: 'rule', id: item.id });
      }
      setRootOrder(loadMirrorRootOrder());
      await saveConfig({
        ...config,
        mirrorEnabled: true,
        mirrorRules: [...allRules, ...imported],
      });
      setSelectedId(imported[imported.length - 1].id);
      showToast(`已导入 ${imported.length} 条镜像规则`);
    } catch (err: unknown) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    if (!open || formOpen || folderFormOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.shiftKey || e.altKey) return;
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        importInputRef.current?.click();
        return;
      }
      if ((e.key === 'e' || e.key === 'E') && selectedId) {
        const rule = allRules.find((r) => r.id === selectedId);
        if (!rule) return;
        e.preventDefault();
        handleExportRule(rule);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, formOpen, folderFormOpen, selectedId, allRules]);

  const folderedRuleIds = useMemo(() => {
    const set = new Set<string>();
    for (const folder of folders) {
      for (const r of allRules) {
        if ((r.folder || '') === folder) set.add(r.id);
      }
    }
    return set;
  }, [folders, allRules]);

  const rootRuleById = useMemo(() => {
    const map = new Map<string, MirrorRule>();
    for (const r of allRules) {
      if (!folderedRuleIds.has(r.id)) map.set(r.id, r);
    }
    return map;
  }, [allRules, folderedRuleIds]);

  const visibleRootItems = useMemo(() => {
    return rootOrder.filter((item) => {
      if (item.kind === 'rule') {
        const r = rootRuleById.get(item.id);
        return Boolean(r && matchesRule(r));
      }
      const folderRules = allRules.filter((r) => (r.folder || '') === item.name && matchesRule(r));
      if (!q) return folders.includes(item.name);
      return (
        folders.includes(item.name) &&
        (folderRules.length > 0 || item.name.toLowerCase().includes(q))
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- matchesRule closes over q
  }, [rootOrder, rootRuleById, allRules, folders, q]);

  const isEmpty = visibleRootItems.length === 0;

  const renderRuleRow = (r: MirrorRule, opts?: { indent?: boolean }) => {
    const indent = Boolean(opts?.indent);
    const isRoot = !(r.folder || '');
    let canMoveUp = false;
    let canMoveDown = false;
    if (isRoot) {
      const idx = rootOrder.findIndex((x) => x.kind === 'rule' && x.id === r.id);
      canMoveUp = idx > 0;
      canMoveDown = idx >= 0 && idx < rootOrder.length - 1;
    } else {
      const siblings = siblingRules(r);
      const siblingIdx = siblings.findIndex((x) => x.id === r.id);
      canMoveUp = siblingIdx > 0;
      canMoveDown = siblingIdx >= 0 && siblingIdx < siblings.length - 1;
    }
    const canMoveTo = folders.length > 0;

    return (
      <ContextMenu
        key={r.id}
        onOpenChange={(menuOpen) =>
          setSelectedId((prev) => (menuOpen ? r.id : prev === r.id ? null : prev))
        }
      >
        <ContextMenuTrigger asChild>
          <Box
            onDoubleClick={() => openEdit(r.id)}
            sx={{
              display: 'grid',
              gridTemplateColumns: TABLE_GRID,
              alignItems: 'center',
              height: 32,
              boxSizing: 'border-box',
              px: '8px',
              cursor: 'pointer',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            <Box onClick={(e) => e.stopPropagation()} sx={indent ? { pl: '12px' } : undefined}>
              <Checkbox
                checked={r.enabled}
                onCheckedChange={(v) => void patchRule(r.id, { enabled: Boolean(v) })}
              />
            </Box>
            <Box
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
                pr: '8px',
                pl: indent ? '18px' : 0,
              }}
            >
              {r.name || '未命名'}
            </Box>
            <Box
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-sm)',
                pr: '8px',
              }}
              title={normalizeMirrorRule(r).domain}
            >
              {normalizeMirrorRule(r).domain || '—'}
            </Box>
            <Box
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-sm)',
                pr: '8px',
              }}
              title={normalizeMirrorRule(r).target}
            >
              {normalizeMirrorRule(r).target || '—'}
            </Box>
          </Box>
        </ContextMenuTrigger>
        <ContextMenuContent sx={{ width: '196px' }}>
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              新建
            </Box>
            <MenuShortcut>⌘N</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              新建文件夹
            </Box>
            <MenuShortcut>⇧⌘N</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void handleDuplicateRule(r)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              复制新建
            </Box>
            <MenuShortcut>⌘D</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void patchRule(r.id, { enabled: !r.enabled })}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              {r.enabled ? '禁用' : '启用'}
            </Box>
            <MenuShortcut>Space</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => openEdit(r.id)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              编辑
            </Box>
            <MenuShortcut>⌘↵</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              重命名
            </Box>
            <MenuShortcut>⌘R</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void handleDeleteRule(r.id)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              删除
            </Box>
            <MenuShortcut>⌘⌫</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!canMoveUp} onSelect={() => void handleMoveRule(r, -1)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              上移
            </Box>
            <MenuShortcut>⌘↑</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={!canMoveDown} onSelect={() => void handleMoveRule(r, 1)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              下移
            </Box>
            <MenuShortcut>⌘↓</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!canMoveTo}>移动到</ContextMenuSubTrigger>
            <ContextMenuSubContent sx={{ width: '160px' }}>
              <ContextMenuItem
                disabled={!r.folder}
                onSelect={() => void handleMoveRuleToFolder(r, '')}
              >
                根目录
              </ContextMenuItem>
              {folders.map((folder) => (
                <ContextMenuItem
                  key={folder}
                  disabled={(r.folder || '') === folder}
                  onSelect={() => void handleMoveRuleToFolder(r, folder)}
                >
                  {folder}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => importInputRef.current?.click()}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              导入
            </Box>
            <MenuShortcut>⌘I</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => handleExportRule(r)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              导出
            </Box>
            <MenuShortcut>⌘E</MenuShortcut>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  };

  return (
    <>
      <AskableModal
        open={open}
        onOpenChange={(o) => !o && close()}
        title="镜像列表"
        width={880}
        height={640}
        showClose
        bodySx={{
          p: 0,
          margin: '0 18px',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          border: 'none',
          backgroundColor: 'transparent',
        }}
        footerLeft={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ButtonBase
              type="button"
              onClick={() => openCreate(selectedFolder ? { folder: selectedFolder } : undefined)}
              sx={{
                height: 28,
                px: '12px',
                borderRadius: '4px',
                border: '1px solid #4a4a4c',
                backgroundColor: '#2f2f31',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
                '&:hover': { backgroundColor: 'var(--bg-hover)' },
              }}
            >
              新建
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => {
                setFolders(loadMirrorFolders());
                setFolderFormOpen(true);
              }}
              sx={{
                height: 28,
                px: '12px',
                borderRadius: '4px',
                border: '1px solid #4a4a4c',
                backgroundColor: '#2f2f31',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
                '&:hover': { backgroundColor: 'var(--bg-hover)' },
              }}
            >
              新建文件夹
            </ButtonBase>
          </Box>
        }
        footerRight={
          <ButtonBase
            type="button"
            onClick={() => importInputRef.current?.click()}
            sx={{
              height: 28,
              px: '12px',
              borderRadius: '4px',
              border: '1px solid #4a4a4c',
              backgroundColor: '#2f2f31',
              color: 'var(--text-primary)',
              fontSize: 'var(--fs-base)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
            }}
          >
            导入
          </ButtonBase>
        }
      >
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json,text/plain,*/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFiles(e)}
        />
        <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <Box
            sx={{
              display: 'flex',
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              px: 0,
              py: '8px',
            }}
          >
            <Box
              component="label"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
              }}
            >
              <Checkbox
                checked={config.mirrorEnabled}
                onCheckedChange={(v) =>
                  void saveConfig({ ...config, mirrorEnabled: Boolean(v) })
                }
              />
              启用镜像
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {searchOpen ? (
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: 200,
                    height: 28,
                    px: '8px',
                    borderRadius: '4px',
                    border: '1px solid var(--accent)',
                    backgroundColor: '#242426',
                  }}
                >
                  <Box
                    sx={{
                      display: 'inline-flex',
                      flexShrink: 0,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <SearchIcon size={ICON_MD} />
                  </Box>
                  <TextInput
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onBlur={() => {
                      if (!search.trim()) setSearchOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearch('');
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="搜索"
                    sx={{
                      boxSizing: 'border-box',
                      flex: '1 1 0%',
                      minWidth: 0,
                      height: '100%',
                      m: 0,
                      p: 0,
                      border: 'none !important',
                      backgroundColor: 'transparent',
                      fontSize: 'var(--fs-base)',
                      fontFamily: 'var(--font-sans)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                      '&:hover, &:focus': { border: 'none !important' },
                    }}
                  />
                </Box>
              ) : (
                <ButtonBase
                  type="button"
                  title="搜索"
                  onClick={() => setSearchOpen(true)}
                  sx={{
                    display: 'inline-flex',
                    width: 28,
                    height: 28,
                    flexShrink: 0,
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'visible',
                    borderRadius: '4px',
                    color: 'var(--text-secondary)',
                    '&:hover': {
                      color: 'var(--text-primary)',
                      backgroundColor: 'var(--bg-hover)',
                    },
                  }}
                >
                  <SearchIcon size={ICON_MD} />
                </ButtonBase>
              )}
            </Box>
          </Box>

          <Box
            sx={{
              mx: 0,
              mb: 0,
              display: 'flex',
              flex: '1 1 0%',
              minHeight: 0,
              flexDirection: 'column',
              borderRadius: '6px',
              border: '1px solid #424244',
              backgroundColor: '#2B2B2B',
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: TABLE_GRID,
                alignItems: 'center',
                height: 32,
                flexShrink: 0,
                px: '8px',
                borderBottom: '1px solid #3a3a3c',
                color: 'var(--text-secondary)',
                fontSize: 'var(--fs-base)',
              }}
            >
              <Box />
              <Box>名称</Box>
              <Box>域名</Box>
              <Box>镜像</Box>
            </Box>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column' }}>
                  <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
                    <Box
                      sx={{
                        minHeight: '100%',
                        backgroundImage:
                          'repeating-linear-gradient(to bottom, #2B2B2B 0px, #2B2B2B 32px, #262628 32px, #262628 64px)',
                        backgroundAttachment: 'local',
                      }}
                    >
                      {isEmpty
                        ? null
                        : visibleRootItems.map((item) => {
                          if (item.kind === 'rule') {
                            const r = rootRuleById.get(item.id);
                            return r ? renderRuleRow(r) : null;
                          }
                          const folder = item.name;
                          const folderIdx = rootOrder.findIndex(
                            (x) => x.kind === 'folder' && x.name === folder
                          );
                          const folderRules = allRules.filter(
                            (r) => (r.folder || '') === folder && matchesRule(r)
                          );
                          const expanded = !collapsedFolders[folder];
                          const emptyFolder = folderRules.length === 0;
                          const folderOn = folderEnabled[folder] !== false;
                          const allEnabled = emptyFolder
                            ? folderOn
                            : folderRules.every((r) => r.enabled);
                          const canFolderUp = folderIdx > 0;
                          const canFolderDown = folderIdx >= 0 && folderIdx < rootOrder.length - 1;
                          const isRenaming = renamingFolder === folder;
                          return (
                            <React.Fragment key={`folder:${folder}`}>
                              <ContextMenu
                                onOpenChange={(menuOpen) =>
                                  setSelectedFolder((prev) =>
                                    menuOpen ? folder : prev === folder ? null : prev
                                  )
                                }
                              >
                                <ContextMenuTrigger asChild>
                                  <Box
                                    onClick={() => {
                                      if (!isRenaming) {
                                        setCollapsedFolders((prev) => ({
                                          ...prev,
                                          [folder]: expanded,
                                        }));
                                      }
                                    }}
                                    sx={{
                                      display: 'grid',
                                      gridTemplateColumns: TABLE_GRID,
                                      alignItems: 'center',
                                      height: 32,
                                      boxSizing: 'border-box',
                                      px: '8px',
                                      cursor: 'pointer',
                                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                                      '&[data-state="open"]': {
                                        boxShadow: 'inset 0 0 0 1.5px var(--accent)',
                                      },
                                    }}
                                  >
                                    <Box onClick={(e) => e.stopPropagation()}>
                                      <Checkbox
                                        checked={allEnabled}
                                        onCheckedChange={(v) =>
                                          void setFolderEnabledState(folder, Boolean(v))
                                        }
                                        sx={emptyFolder ? emptyFolderCheckboxSx : undefined}
                                      />
                                    </Box>
                                    <Box
                                      sx={{
                                        display: 'flex',
                                        minWidth: 0,
                                        alignItems: 'center',
                                        gap: '6px',
                                        pr: '8px',
                                        color: 'var(--text-primary)',
                                        fontSize: 'var(--fs-base)',
                                        fontWeight: 500,
                                      }}
                                    >
                                      <FolderOpen
                                        size={ICON_SM}
                                        style={{ color: 'var(--text-primary)', flexShrink: 0 }}
                                      />
                                      {isRenaming ? (
                                        <TextInput
                                          autoFocus
                                          value={renameValue}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) => setRenameValue(e.target.value)}
                                          onBlur={() => void commitRenameFolder()}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              void commitRenameFolder();
                                            } else if (e.key === 'Escape') {
                                              setRenamingFolder(null);
                                            }
                                          }}
                                          sx={{
                                            ...fieldInputSx,
                                            height: '24px',
                                            flex: '1 1 0%',
                                            minWidth: 0,
                                            px: '6px',
                                            fontSize: 'var(--fs-base)',
                                          }}
                                        />
                                      ) : (
                                        <Box
                                          component="span"
                                          sx={{
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {folder}
                                        </Box>
                                      )}
                                    </Box>
                                    <Box />
                                    <Box />
                                    <Box />
                                  </Box>
                                </ContextMenuTrigger>
                                <ContextMenuContent sx={{ width: '196px' }}>
                                  <ContextMenuItem onSelect={() => openCreate({ folder })}>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      新建
                                    </Box>
                                    <MenuShortcut>⌘N</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem disabled>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      新建文件夹
                                    </Box>
                                    <MenuShortcut>⇧⌘N</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem disabled>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      复制新建
                                    </Box>
                                    <MenuShortcut>⌘D</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuSeparator />
                                  <ContextMenuItem
                                    onSelect={() =>
                                      void setFolderEnabledState(folder, !allEnabled)
                                    }
                                  >
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      {allEnabled ? '禁用' : '启用'}
                                    </Box>
                                    <MenuShortcut>Space</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuSeparator />
                                  <ContextMenuItem disabled>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      编辑
                                    </Box>
                                    <MenuShortcut>⌘↵</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem
                                    onSelect={() => {
                                      setRenamingFolder(folder);
                                      setRenameValue(folder);
                                    }}
                                  >
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      重命名
                                    </Box>
                                    <MenuShortcut>⌘R</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem onSelect={() => void handleDeleteFolder(folder)}>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      删除
                                    </Box>
                                    <MenuShortcut>⌘⌫</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuSeparator />
                                  <ContextMenuItem
                                    disabled={!canFolderUp}
                                    onSelect={() => handleMoveFolder(folder, -1)}
                                  >
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      上移
                                    </Box>
                                    <MenuShortcut>⌘↑</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem
                                    disabled={!canFolderDown}
                                    onSelect={() => handleMoveFolder(folder, 1)}
                                  >
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      下移
                                    </Box>
                                    <MenuShortcut>⌘↓</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuSub>
                                    <ContextMenuSubTrigger disabled>移动到</ContextMenuSubTrigger>
                                    <ContextMenuSubContent sx={{ width: '160px' }}>
                                      <ContextMenuItem disabled>根目录</ContextMenuItem>
                                    </ContextMenuSubContent>
                                  </ContextMenuSub>
                                  <ContextMenuSeparator />
                                  <ContextMenuItem
                                    onSelect={() => importInputRef.current?.click()}
                                  >
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      导入
                                    </Box>
                                    <MenuShortcut>⌘I</MenuShortcut>
                                  </ContextMenuItem>
                                  <ContextMenuItem disabled>
                                    <Box component="span" sx={{ flex: '1 1 0%' }}>
                                      导出
                                    </Box>
                                    <MenuShortcut>⌘E</MenuShortcut>
                                  </ContextMenuItem>
                                </ContextMenuContent>
                              </ContextMenu>
                              {expanded &&
                                folderRules.map((r) => renderRuleRow(r, { indent: true }))}
                            </React.Fragment>
                          );
                        })}
                    </Box>
                  </Scrollbar>
                </Box>
              </ContextMenuTrigger>
              <ContextMenuContent sx={{ width: '196px' }}>
                <ContextMenuItem
                  onSelect={() =>
                    openCreate(selectedFolder ? { folder: selectedFolder } : undefined)
                  }
                >
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    新建
                  </Box>
                  <MenuShortcut>⌘N</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => setFolderFormOpen(true)}>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    新建文件夹
                  </Box>
                  <MenuShortcut>⇧⌘N</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    复制新建
                  </Box>
                  <MenuShortcut>⌘D</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    禁用
                  </Box>
                  <MenuShortcut>Space</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    编辑
                  </Box>
                  <MenuShortcut>⌘↵</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    重命名
                  </Box>
                  <MenuShortcut>⌘R</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    删除
                  </Box>
                  <MenuShortcut>⌘⌫</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    上移
                  </Box>
                  <MenuShortcut>⌘↑</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    下移
                  </Box>
                  <MenuShortcut>⌘↓</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>移动到</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => importInputRef.current?.click()}>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    导入
                  </Box>
                  <MenuShortcut>⌘I</MenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem disabled>
                  <Box component="span" sx={{ flex: '1 1 0%' }}>
                    导出
                  </Box>
                  <MenuShortcut>⌘E</MenuShortcut>
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </Box>
        </Box>
      </AskableModal>

      <MirrorFormModal />
      <MirrorFolderModal />
    </>
  );
};
