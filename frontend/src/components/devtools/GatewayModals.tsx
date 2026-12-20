import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import MuiButton from '@mui/material/Button';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import TextField from '@mui/material/TextField';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, Trash2 } from 'lucide-react';
import {
  GatewayAllowIcon,
  GatewayBlockIcon,
  GatewayBlockInIcon,
  GatewayBlockOutIcon,
  GatewayBypassIcon,
  GatewaySuspendInIcon,
  GatewaySuspendOutIcon,
  SearchIcon,
} from '../atoms/AskableIcons';
import {
  normalizeGatewayRule,
  parseGatewayHostPortFromUrl,
  useAppStore,
} from '../../store/appStore';
import { downloadText } from '../../store/workspaceStore';
import { exportGatewayRule, parseGatewayImportPayload } from '../../lib/ruleIO';
import type { GatewayAction, GatewayEntry, GatewayLayer, GatewayRule } from '../../types/models';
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

const TABLE_GRID = '36px minmax(100px, 0.8fr) 40px minmax(150px, 1.5fr) minmax(80px, 0.6fr)';

const GW_FOLDERS_KEY = 'askable.gatewayFolders.v1';
const GW_FOLDER_ENABLED_KEY = 'askable.gatewayFolderEnabled.v1';
const GW_ROOT_ORDER_KEY = 'askable.gatewayRootOrder.v1';

type GatewayRootItem =
  | { kind: 'rule'; id: string }
  | { kind: 'folder'; name: string };

export function gatewayActionLabel(action: GatewayAction, layer?: GatewayLayer): string {
  switch (action) {
    case 'allow':
      return '仅允许';
    case 'bypass':
      return '绕行';
    case 'block':
      return layer === 'L7' ? '屏蔽 (出)' : '屏蔽';
    case 'block_in':
      return '屏蔽 (入)';
    case 'suspend':
      return '挂起 (出)';
    case 'suspend_in':
      return '挂起 (入)';
    default:
      return action;
  }
}

function formatMatchSummary(rule: GatewayRule): string {
  const normalized = normalizeGatewayRule(rule);
  const parts = normalized.entries
    .filter((e) => e.enabled !== false)
    .map((e) => {
      const h = e.host?.trim() || '*';
      const p = e.port?.trim();
      return p ? `${h}:${p}` : h;
    });
  if (parts.length > 0) return parts.join(', ');
  if (rule.url?.trim()) return rule.url;
  return '—';
}

function loadGatewayFolders(): string[] {
  try {
    const raw = localStorage.getItem(GW_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveGatewayFolders(folders: string[]) {
  try {
    localStorage.setItem(GW_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

function loadFolderEnabled(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(GW_FOLDER_ENABLED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveFolderEnabled(map: Record<string, boolean>) {
  try {
    localStorage.setItem(GW_FOLDER_ENABLED_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function loadGatewayRootOrder(): GatewayRootItem[] {
  try {
    const raw = localStorage.getItem(GW_ROOT_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is GatewayRootItem => {
      if (!x || typeof x !== 'object') return false;
      if (x.kind === 'rule' && typeof x.id === 'string') return true;
      if (x.kind === 'folder' && typeof x.name === 'string') return true;
      return false;
    });
  } catch {
    return [];
  }
}

function saveGatewayRootOrder(order: GatewayRootItem[]) {
  try {
    localStorage.setItem(GW_ROOT_ORDER_KEY, JSON.stringify(order));
  } catch {
    // ignore
  }
}

function appendGatewayRootItem(item: GatewayRootItem) {
  const order = loadGatewayRootOrder();
  const exists =
    item.kind === 'rule'
      ? order.some((x) => x.kind === 'rule' && x.id === item.id)
      : order.some((x) => x.kind === 'folder' && x.name === item.name);
  if (!exists) saveGatewayRootOrder([...order, item]);
}

function removeGatewayRootItem(item: GatewayRootItem) {
  saveGatewayRootOrder(
    loadGatewayRootOrder().filter((x) =>
      item.kind === 'rule'
        ? !(x.kind === 'rule' && x.id === item.id)
        : !(x.kind === 'folder' && x.name === item.name)
    )
  );
}

function renameGatewayRootFolder(from: string, to: string) {
  saveGatewayRootOrder(
    loadGatewayRootOrder().map((x) =>
      x.kind === 'folder' && x.name === from ? { kind: 'folder' as const, name: to } : x
    )
  );
}

/** Keep root order in sync; missing items append at end (creation order). */
function reconcileGatewayRootOrder(folders: string[], rootRuleIds: string[]): GatewayRootItem[] {
  const folderSet = new Set(folders);
  const ruleSet = new Set(rootRuleIds);
  const seenFolders = new Set<string>();
  const seenRules = new Set<string>();
  const next: GatewayRootItem[] = [];
  for (const item of loadGatewayRootOrder()) {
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
  saveGatewayRootOrder(next);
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

/** Official dark outlined field — accent border when focused. */
const muiFieldSx = {
  width: '100%',
  '& .MuiOutlinedInput-root': {
    height: 34,
    borderRadius: '4px',
    backgroundColor: '#242426',
    fontSize: 'var(--fs-lg)',
    fontFamily: 'var(--font-sans)',
    color: 'var(--text-primary)',
    '& fieldset': { borderColor: '#464648' },
    '&:hover fieldset': { borderColor: '#5a5a5c' },
    '&.Mui-focused fieldset': { borderColor: 'var(--accent)', borderWidth: 1 },
  },
  '& .MuiOutlinedInput-input': {
    py: 0,
    px: '10px',
    height: 34,
    boxSizing: 'border-box',
  },
  '& .MuiOutlinedInput-input::placeholder': {
    color: 'var(--text-muted)',
    opacity: 1,
  },
} as const;

const muiCellFieldSx = {
  width: '100%',
  '& .MuiOutlinedInput-root': {
    height: 28,
    borderRadius: '3px',
    backgroundColor: '#242426',
    fontSize: 'var(--fs-base)',
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-primary)',
    '& fieldset': { borderColor: '#464648' },
    '&:hover fieldset': { borderColor: '#5a5a5c' },
    '&.Mui-focused fieldset': { borderColor: 'var(--accent)', borderWidth: 1 },
  },
  '& .MuiOutlinedInput-input': {
    py: 0,
    px: '8px',
    height: 28,
    boxSizing: 'border-box',
  },
  '& .MuiOutlinedInput-input::placeholder': {
    color: 'var(--text-muted)',
    opacity: 1,
  },
} as const;

type GatewayTypeOption = {
  key: string;
  layer: GatewayLayer;
  action: GatewayAction;
  label: string;
  description: string;
  renderIcon: () => React.ReactNode;
};

/** 官方：分类卡片约 455 宽；格子约 123×96；底栏固定，内容不滚动。 */
const TYPE_PICKER_WIDTH = 455;
const TYPE_PICKER_ICON = 34;
const TYPE_PICKER_ACCENT = '#eab242';
const TYPE_CELL_W = 123;
const TYPE_CELL_H = 96;

const GATEWAY_TYPE_OPTIONS: GatewayTypeOption[] = [
  {
    key: 'L4-allow',
    layer: 'L4',
    action: 'allow',
    label: '仅允许',
    description: '只抓包指定的流量，忽略其它的流量（绕行策略）。',
    renderIcon: () => <GatewayAllowIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L4-bypass',
    layer: 'L4',
    action: 'bypass',
    label: '绕行',
    description: '匹配的流量不经过代理，直接连接目标服务器。',
    renderIcon: () => <GatewayBypassIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L4-block',
    layer: 'L4',
    action: 'block',
    label: '屏蔽',
    description: '屏蔽匹配的流量，客户端将无法访问目标服务器。',
    renderIcon: () => <GatewayBlockIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-allow',
    layer: 'L7',
    action: 'allow',
    label: '仅允许',
    description: '只抓包指定的流量，忽略其它的流量（绕行策略）。',
    renderIcon: () => <GatewayAllowIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-bypass',
    layer: 'L7',
    action: 'bypass',
    label: '绕行',
    description: '匹配的流量不经过代理，直接连接目标服务器。',
    renderIcon: () => <GatewayBypassIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-block',
    layer: 'L7',
    action: 'block',
    label: '屏蔽 (出)',
    description: '屏蔽匹配的出站请求，客户端将无法发起该请求。',
    renderIcon: () => <GatewayBlockOutIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-block_in',
    layer: 'L7',
    action: 'block_in',
    label: '屏蔽 (入)',
    description: '屏蔽匹配的入站响应，客户端将无法收到该响应。',
    renderIcon: () => <GatewayBlockInIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-suspend',
    layer: 'L7',
    action: 'suspend',
    label: '挂起 (出)',
    description: '挂起匹配的出站请求，等待手动放行或丢弃。',
    renderIcon: () => <GatewaySuspendOutIcon size={TYPE_PICKER_ICON} />,
  },
  {
    key: 'L7-suspend_in',
    layer: 'L7',
    action: 'suspend_in',
    label: '挂起 (入)',
    description: '挂起匹配的入站响应，等待手动放行或丢弃。',
    renderIcon: () => <GatewaySuspendInIcon size={TYPE_PICKER_ICON} />,
  },
];

const L4_OPTIONS = GATEWAY_TYPE_OPTIONS.filter((o) => o.layer === 'L4');
const L7_OPTIONS = GATEWAY_TYPE_OPTIONS.filter((o) => o.layer === 'L7');

const GatewayTypePickerOverlay: React.FC = () => {
  const open = useAppStore((s) => s.gatewayTypePickerOpen);
  const folder = useAppStore((s) => s.gatewayTypePickerFolder);
  const close = useAppStore((s) => s.closeGatewayTypePicker);
  const openCreate = useAppStore((s) => s.openGatewayCreate);
  const [activeKey, setActiveKey] = useState(GATEWAY_TYPE_OPTIONS[0]?.key ?? 'L4-allow');

  useEffect(() => {
    if (open) setActiveKey(GATEWAY_TYPE_OPTIONS[0]?.key ?? 'L4-allow');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  if (!open) return null;

  const activeOption =
    GATEWAY_TYPE_OPTIONS.find((opt) => opt.key === activeKey) ?? GATEWAY_TYPE_OPTIONS[0];

  const choose = (opt: GatewayTypeOption) => {
    close();
    openCreate({
      folder,
      layer: opt.layer,
      action: opt.action,
      name: '未命名',
    });
  };

  const renderTile = (opt: GatewayTypeOption) => {
    const active = opt.key === activeKey;
    return (
      <MuiButton
        key={opt.key}
        variant="text"
        disableElevation
        onMouseEnter={() => setActiveKey(opt.key)}
        onFocus={() => setActiveKey(opt.key)}
        onClick={() => choose(opt)}
        sx={{
          display: 'flex',
          width: TYPE_CELL_W,
          height: TYPE_CELL_H,
          minWidth: TYPE_CELL_W,
          boxSizing: 'border-box',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          padding: '0 !important',
          margin: 0,
          borderRadius: '6px',
          textTransform: 'none',
          fontWeight: 400,
          lineHeight: 1,
          border: active
            ? `1px solid ${TYPE_PICKER_ACCENT} !important`
            : '1px solid transparent !important',
          backgroundColor: 'transparent !important',
          color: active ? '#ffffff' : '#c8c8c8',
          overflow: 'hidden',
          transition: 'border-color 80ms, color 80ms',
          '&:hover': {
            border: `1px solid ${TYPE_PICKER_ACCENT} !important`,
            backgroundColor: 'transparent !important',
            color: '#ffffff',
          },
          '&:active': { backgroundColor: 'transparent !important' },
          '&.Mui-focusVisible': {
            border: `1px solid ${TYPE_PICKER_ACCENT} !important`,
            outline: 'none',
            color: '#ffffff',
          },
          '& .MuiTouchRipple-root': { color: TYPE_PICKER_ACCENT },
          '& .MuiTouchRipple-child': { backgroundColor: TYPE_PICKER_ACCENT },
        }}
      >
        <Box
          sx={{
            display: 'flex',
            width: TYPE_PICKER_ICON,
            height: TYPE_PICKER_ICON,
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'center',
            color: '#ffffff',
            '& svg': { display: 'block' },
          }}
        >
          {opt.renderIcon()}
        </Box>
        <Box
          component="span"
          sx={{
            fontSize: 12,
            fontWeight: 400,
            lineHeight: '14px',
            letterSpacing: '0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          {opt.label}
        </Box>
      </MuiButton>
    );
  };

  return (
    <Box
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      sx={{
        position: 'absolute',
        inset: 0,
        zIndex: 20,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
      }}
    >
      <Box
        role="dialog"
        aria-label="选择网关类型"
        onMouseDown={(e) => e.stopPropagation()}
        sx={{
          position: 'relative',
          width: TYPE_PICKER_WIDTH,
          borderRadius: '10px',
          backgroundColor: '#2f2f2f',
          boxShadow: '0 12px 40px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            boxSizing: 'border-box',
            pt: '18px',
            px: '20px',
            pb: '12px',
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              mb: '6px',
              fontSize: 12,
              lineHeight: '16px',
              color: '#989898',
            }}
          >
            传输层 (L4)
          </Box>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: `repeat(3, ${TYPE_CELL_W}px)`,
              columnGap: '21px',
              justifyContent: 'center',
              mb: '12px',
            }}
          >
            {L4_OPTIONS.map(renderTile)}
          </Box>

          <Box
            sx={{
              mb: '6px',
              fontSize: 12,
              lineHeight: '16px',
              color: '#989898',
            }}
          >
            应用层 (L7)
          </Box>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: `repeat(3, ${TYPE_CELL_W}px)`,
              gridTemplateRows: `repeat(2, ${TYPE_CELL_H}px)`,
              columnGap: '21px',
              rowGap: '10px',
              justifyContent: 'center',
            }}
          >
            {L7_OPTIONS.map(renderTile)}
          </Box>
        </Box>

        <Box
          sx={{
            boxSizing: 'border-box',
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            backgroundColor: '#393939',
            px: '16px',
            py: '12px',
            fontSize: 12,
            lineHeight: 1.35,
            color: '#787878',
          }}
        >
          {activeOption.description}
        </Box>
      </Box>
    </Box>
  );
};

const emptyGatewayEntry = (): GatewayEntry => ({ enabled: true, host: '', port: '' });

function entryIsBlank(e: GatewayEntry): boolean {
  return !e.host.trim() && !e.port.trim();
}

/** Official: always keep one blank trailing row for continued input. */
function withTrailingEmptyRow(list: GatewayEntry[]): GatewayEntry[] {
  if (list.length === 0) return [emptyGatewayEntry()];
  const last = list[list.length - 1];
  if (!entryIsBlank(last)) return [...list, emptyGatewayEntry()];
  return list;
}

function removeGatewayEntry(list: GatewayEntry[], idx: number): GatewayEntry[] {
  if (list.length <= 1) return [emptyGatewayEntry()];
  return withTrailingEmptyRow(list.filter((_, i) => i !== idx));
}

export const GatewayFormModal: React.FC = () => {
  const form = useAppStore((s) => s.gatewayForm);
  const close = useAppStore((s) => s.closeGatewayForm);
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const showToast = useAppStore((s) => s.showToast);

  const [name, setName] = useState('未命名');
  const [matchType, setMatchType] = useState<'domain' | 'ip'>('domain');
  const [entries, setEntries] = useState<GatewayEntry[]>([emptyGatewayEntry()]);
  const [saving, setSaving] = useState(false);
  const [ruleTypeMenuOpen, setRuleTypeMenuOpen] = useState(false);
  const ruleTypeBtnRef = useRef<HTMLButtonElement>(null);

  const layer = form?.draft.layer || 'L4';
  const action = form?.draft.action || 'block';
  const hostLabel = matchType === 'ip' ? 'IP/CIDR' : '域名';

  useEffect(() => {
    if (!form) return;
    const n = normalizeGatewayRule(form.draft);
    setName(n.name || '未命名');
    setMatchType(n.matchType || 'domain');
    setEntries(
      withTrailingEmptyRow(
        n.entries.length > 0 ? n.entries.map((e) => ({ ...e })) : [emptyGatewayEntry()]
      )
    );
    setSaving(false);
    setRuleTypeMenuOpen(false);
  }, [form]);

  useEffect(() => {
    if (!ruleTypeMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ruleTypeBtnRef.current?.contains(t)) return;
      const menu = document.getElementById('gateway-rule-type-menu');
      if (menu?.contains(t)) return;
      setRuleTypeMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRuleTypeMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [ruleTypeMenuOpen]);

  const hasValidEntry = entries.some((e) => e.enabled !== false && e.host.trim().length > 0);
  const canSubmit = hasValidEntry && !saving;

  const handleDone = async () => {
    if (!form || !canSubmit) return;
    setSaving(true);
    try {
      const nextRule: GatewayRule = normalizeGatewayRule({
        ...form.draft,
        id: form.mode === 'edit' && form.draft.id ? form.draft.id : `gw_${Date.now()}`,
        name: name.trim() || '未命名',
        layer,
        action,
        matchType,
        entries: entries
          .filter((e) => e.host.trim())
          .map((e) => ({ ...e, host: e.host.trim(), port: e.port.trim() })),
        enabled: form.draft.enabled ?? true,
      });
      const rules =
        form.mode === 'edit'
          ? config.gatewayRules.map((r) => (r.id === nextRule.id ? nextRule : r))
          : [...config.gatewayRules, nextRule];
      if (form.mode !== 'edit' && !(nextRule.folder || '')) {
        appendGatewayRootItem({ kind: 'rule', id: nextRule.id });
      }
      await saveConfig({
        ...config,
        gatewayEnabled: true,
        gatewayRules: rules,
      });
      close();
      showToast(form.mode === 'edit' ? '网关规则已更新' : '网关规则已创建');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '保存失败'));
    } finally {
      setSaving(false);
    }
  };

  const title = `${layer} - ${gatewayActionLabel(action, layer)}`;

  return (
    <AskableModal
      open={Boolean(form)}
      onOpenChange={(o) => !o && close()}
      title={title}
      width={720}
      height={520}
      showClose={false}
      zIndex={1400}
      inset={false}
      bodySx={{ px: '20px', pt: '4px', pb: '8px' }}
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
          <TextField
            autoFocus
            fullWidth
            size="small"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
            sx={muiFieldSx}
          />
        </Box>

        <Box sx={{ position: 'relative' }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              mb: '8px',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', flexShrink: 0 }}>
                规则类型
              </Box>
              <Box sx={{ position: 'relative' }}>
                <ButtonBase
                  ref={ruleTypeBtnRef}
                  type="button"
                  onClick={() => setRuleTypeMenuOpen((v) => !v)}
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    height: 28,
                    px: '2px',
                    fontSize: 'var(--fs-lg)',
                    color: 'var(--text-primary)',
                    '&:hover': { color: 'var(--accent)' },
                  }}
                >
                  {matchType === 'ip' ? 'IP/CIDR' : '域名'}
                  <ChevronDown size={ICON_SM} style={{ opacity: 0.7 }} />
                </ButtonBase>
                {ruleTypeMenuOpen && (
                  <Box
                    id="gateway-rule-type-menu"
                    sx={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      zIndex: 20,
                      mt: '4px',
                      minWidth: 120,
                      py: '4px',
                      borderRadius: '6px',
                      border: '1px solid #48484a',
                      backgroundColor: '#3a3a3c',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                    }}
                  >
                    {(
                      [
                        { id: 'domain', label: '域名' },
                        { id: 'ip', label: 'IP/CIDR' },
                      ] as const
                    ).map((opt, idx) => {
                      const active = matchType === opt.id;
                      return (
                        <React.Fragment key={opt.id}>
                          {idx > 0 && (
                            <Box sx={{ my: '4px', borderTop: '1px solid #4a4a4c' }} />
                          )}
                          <ButtonBase
                            type="button"
                            onClick={() => {
                              setMatchType(opt.id);
                              setRuleTypeMenuOpen(false);
                            }}
                            sx={{
                              display: 'flex',
                              width: '100%',
                              justifyContent: 'flex-start',
                              px: '12px',
                              py: '8px',
                              fontSize: 'var(--fs-base)',
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                              backgroundColor: active
                                ? 'color-mix(in srgb, var(--accent) 12%, transparent)'
                                : 'transparent',
                              '&:hover': {
                                backgroundColor: 'var(--bg-hover)',
                              },
                            }}
                          >
                            {opt.label}
                          </ButtonBase>
                        </React.Fragment>
                      );
                    })}
                  </Box>
                )}
              </Box>
            </Box>
            <ButtonBase
              type="button"
              title="清空条目"
              onClick={() => setEntries([emptyGatewayEntry()])}
              sx={{
                display: 'inline-flex',
                width: 28,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
              }}
            >
              <Trash2 size={ICON_MD} />
            </ButtonBase>
          </Box>

          <Box
            sx={{
              borderRadius: '6px',
              border: '1px solid #424244',
              overflow: 'hidden',
              backgroundImage:
                'repeating-linear-gradient(to bottom, #2B2B2B 0px, #2B2B2B 32px, #262628 32px, #262628 64px)',
              backgroundAttachment: 'local',
            }}
          >
            {entries.map((entry, idx) => (
              <Box
                key={idx}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '36px 1fr 120px 36px',
                  px: '8px',
                  height: 32,
                  gap: '6px',
                  alignItems: 'center',
                  boxSizing: 'border-box',
                }}
              >
                <Checkbox
                  checked={entry.enabled !== false}
                  onCheckedChange={(v) =>
                    setEntries((prev) =>
                      prev.map((e, i) => (i === idx ? { ...e, enabled: Boolean(v) } : e))
                    )
                  }
                />
                <TextField
                  size="small"
                  fullWidth
                  value={entry.host}
                  placeholder={`${hostLabel} ${idx + 1}`}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEntries((prev) =>
                      withTrailingEmptyRow(
                        prev.map((en, i) => (i === idx ? { ...en, host: next } : en))
                      )
                    );
                  }}
                  sx={muiCellFieldSx}
                />
                <TextField
                  size="small"
                  fullWidth
                  value={entry.port}
                  placeholder={`端口 ${idx + 1}`}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEntries((prev) =>
                      withTrailingEmptyRow(
                        prev.map((en, i) => (i === idx ? { ...en, port: next } : en))
                      )
                    );
                  }}
                  sx={muiCellFieldSx}
                />
                {!entryIsBlank(entry) ? (
                  <ButtonBase
                    type="button"
                    onClick={() => setEntries((prev) => removeGatewayEntry(prev, idx))}
                    sx={{
                      color: 'var(--text-muted)',
                      display: 'inline-flex',
                      justifyContent: 'center',
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        width: 16,
                        height: 16,
                        borderRadius: '50%',
                        border: '1.5px solid currentColor',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        lineHeight: 1,
                      }}
                    >
                      −
                    </Box>
                  </ButtonBase>
                ) : (
                  <Box />
                )}
              </Box>
            ))}
          </Box>

          <Box sx={{ mt: '10px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <Box sx={{ display: 'flex', gap: '4px' }}>
              <Box component="span" sx={{ color: '#ef4444' }}>
                *
              </Box>
              <Box>
                {matchType === 'ip'
                  ? 'IP/CIDR 支持通配与网段，例如 192.168.0.0/24。'
                  : '域名支持通配符 * 和 ?, 例如 *.askable.com。'}
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: '4px' }}>
              <Box component="span" sx={{ color: '#ef4444' }}>
                *
              </Box>
              <Box>
                端口留空表示匹配所有端口，英文逗号分隔多个端口，例如 80, 8080, 9090-65535。
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>
    </AskableModal>
  );
};

export const GatewayFolderModal: React.FC = () => {
  const open = useAppStore((s) => s.gatewayFolderFormOpen);
  const setOpen = useAppStore((s) => s.setGatewayFolderFormOpen);
  const showToast = useAppStore((s) => s.showToast);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setName('');
  }, [open]);

  const canSubmit = name.trim().length > 0;

  const handleDone = () => {
    if (!canSubmit) return;
    const folders = loadGatewayFolders();
    const next = name.trim();
    if (!folders.includes(next)) {
      saveGatewayFolders([...folders, next]);
      appendGatewayRootItem({ kind: 'folder', name: next });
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
        <TextField
          autoFocus
          fullWidth
          size="small"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSubmit) handleDone();
          }}
          sx={muiFieldSx}
        />
      </Box>
    </AskableModal>
  );
};

export const GatewayManagerModal: React.FC = () => {
  const open = useAppStore((s) => s.gatewayManagerOpen);
  const close = useAppStore((s) => s.closeGatewayManager);
  const formOpen = useAppStore((s) => Boolean(s.gatewayForm));
  const typePickerOpen = useAppStore((s) => s.gatewayTypePickerOpen);
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const search = useAppStore((s) => s.gatewaySearch);
  const setSearch = useAppStore((s) => s.setGatewaySearch);
  const openEdit = useAppStore((s) => s.openGatewayEdit);
  const openTypePicker = useAppStore((s) => s.openGatewayTypePicker);
  const setFolderFormOpen = useAppStore((s) => s.setGatewayFolderFormOpen);
  const folderFormOpen = useAppStore((s) => s.gatewayFolderFormOpen);
  const showToast = useAppStore((s) => s.showToast);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [folders, setFolders] = useState<string[]>(() => loadGatewayFolders());
  const [folderEnabled, setFolderEnabled] = useState<Record<string, boolean>>(() => loadFolderEnabled());
  const [rootOrder, setRootOrder] = useState<GatewayRootItem[]>(() => loadGatewayRootOrder());
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const syncRootOrder = (nextFolders: string[], rules: GatewayRule[]) => {
    const rootIds = rules.filter((r) => !(r.folder || '')).map((r) => r.id);
    setRootOrder(reconcileGatewayRootOrder(nextFolders, rootIds));
  };

  useEffect(() => {
    if (open) {
      const nextFolders = loadGatewayFolders();
      setFolders(nextFolders);
      setFolderEnabled(loadFolderEnabled());
      syncRootOrder(nextFolders, config.gatewayRules || []);
      setSelectedId(null);
      setSelectedFolder(null);
      setRenamingFolder(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!folderFormOpen) {
      const nextFolders = loadGatewayFolders();
      setFolders(nextFolders);
      setFolderEnabled(loadFolderEnabled());
      syncRootOrder(nextFolders, config.gatewayRules || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderFormOpen]);

  useEffect(() => {
    if (!open) return;
    syncRootOrder(folders, config.gatewayRules || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.gatewayRules, folders, open]);

  const q = search.trim().toLowerCase();
  const allRules = (config.gatewayRules || []).map(normalizeGatewayRule);

  const matchesRule = (r: GatewayRule) => {
    if (!q) return true;
    const summary = formatMatchSummary(r);
    return (
      r.name.toLowerCase().includes(q) ||
      summary.toLowerCase().includes(q) ||
      (r.folder || '').toLowerCase().includes(q) ||
      gatewayActionLabel(r.action, r.layer).includes(q)
    );
  };

  const persistFolders = (next: string[]) => {
    saveGatewayFolders(next);
    setFolders(next);
  };

  const persistFolderEnabled = (next: Record<string, boolean>) => {
    saveFolderEnabled(next);
    setFolderEnabled(next);
  };

  const patchRule = async (id: string, patch: Partial<GatewayRule>) => {
    await saveConfig({
      ...config,
      gatewayRules: config.gatewayRules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const setFolderEnabledState = async (folderName: string, enabled: boolean) => {
    persistFolderEnabled({ ...folderEnabled, [folderName]: enabled });
    const hasRules = allRules.some((r) => (r.folder || '') === folderName);
    if (hasRules) {
      await saveConfig({
        ...config,
        gatewayRules: config.gatewayRules.map((r) =>
          (r.folder || '') === folderName ? { ...r, enabled } : r
        ),
      });
    }
  };

  const siblingRules = (rule: GatewayRule) => {
    const folder = rule.folder || '';
    return allRules.filter((r) => (r.folder || '') === folder);
  };

  const handleDuplicateRule = async (rule: GatewayRule) => {
    const copy: GatewayRule = {
      ...normalizeGatewayRule(rule),
      id: `gw_${Date.now()}`,
      name: `${rule.name || '未命名'} 副本`,
    };
    const idx = allRules.findIndex((r) => r.id === rule.id);
    const rawNext = [...config.gatewayRules];
    const insertAt = rawNext.findIndex((r) => r.id === rule.id);
    rawNext.splice(insertAt >= 0 ? insertAt + 1 : rawNext.length, 0, copy);
    if (!(copy.folder || '')) {
      const order = loadGatewayRootOrder();
      const at = order.findIndex((x) => x.kind === 'rule' && x.id === rule.id);
      const item: GatewayRootItem = { kind: 'rule', id: copy.id };
      if (at >= 0) order.splice(at + 1, 0, item);
      else order.push(item);
      saveGatewayRootOrder(order);
      setRootOrder(order);
    }
    await saveConfig({ ...config, gatewayRules: rawNext });
    setSelectedId(copy.id);
    showToast('已复制新建网关规则');
    void idx;
  };

  const handleDeleteRule = async (ruleId: string) => {
    removeGatewayRootItem({ kind: 'rule', id: ruleId });
    setRootOrder(loadGatewayRootOrder());
    await saveConfig({
      ...config,
      gatewayRules: config.gatewayRules.filter((r) => r.id !== ruleId),
    });
    if (selectedId === ruleId) setSelectedId(null);
  };

  const persistRootOrder = (next: GatewayRootItem[]) => {
    saveGatewayRootOrder(next);
    setRootOrder(next);
  };

  const handleMoveRootItem = (item: GatewayRootItem, direction: -1 | 1) => {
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

  const handleMoveRule = async (rule: GatewayRule, direction: -1 | 1) => {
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
    const ia = config.gatewayRules.findIndex((r) => r.id === a.id);
    const ib = config.gatewayRules.findIndex((r) => r.id === b.id);
    const next = [...config.gatewayRules];
    next[ia] = b;
    next[ib] = a;
    await saveConfig({ ...config, gatewayRules: next });
  };

  const handleMoveRuleToFolder = async (rule: GatewayRule, folderName: string) => {
    const fromRoot = !(rule.folder || '');
    const toRoot = !folderName;
    if (fromRoot && !toRoot) {
      removeGatewayRootItem({ kind: 'rule', id: rule.id });
      setRootOrder(loadGatewayRootOrder());
    } else if (!fromRoot && toRoot) {
      appendGatewayRootItem({ kind: 'rule', id: rule.id });
      setRootOrder(loadGatewayRootOrder());
    }
    await patchRule(rule.id, { folder: folderName });
    if (folderName) {
      setCollapsedFolders((prev) => ({ ...prev, [folderName]: false }));
    }
  };

  const handleDeleteFolder = async (folderName: string) => {
    persistFolders(folders.filter((f) => f !== folderName));
    removeGatewayRootItem({ kind: 'folder', name: folderName });
    const released = (config.gatewayRules || []).filter((r) => (r.folder || '') === folderName);
    let order = loadGatewayRootOrder();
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
      gatewayRules: config.gatewayRules.map((r) =>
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
    renameGatewayRootFolder(from, to);
    setRootOrder(loadGatewayRootOrder());
    const nextEnabled = { ...folderEnabled };
    if (from in nextEnabled) {
      nextEnabled[to] = nextEnabled[from];
      delete nextEnabled[from];
      persistFolderEnabled(nextEnabled);
    }
    await saveConfig({
      ...config,
      gatewayRules: config.gatewayRules.map((r) =>
        (r.folder || '') === from ? { ...r, folder: to } : r
      ),
    });
    if (selectedFolder === from) setSelectedFolder(to);
  };

  const handleExportRule = (rule: GatewayRule) => {
    downloadText(
      JSON.stringify(exportGatewayRule(normalizeGatewayRule(rule)), null, 2),
      `${(rule.name || 'gateway').replace(/[\\/:*?"<>|]/g, '_')}.json`,
      'application/json'
    );
    showToast('已导出网关规则');
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const chunks: GatewayRule[] = [];
      for (const file of files) {
        chunks.push(...parseGatewayImportPayload(JSON.parse(await file.text())));
      }
      const imported = chunks.map((item) =>
        normalizeGatewayRule({
          ...item,
          id: item.id || `gw_${Date.now()}`,
          name: item.name?.trim() || '未命名',
          folder: item.folder || '',
          enabled: item.enabled ?? true,
        })
      );
      if (imported.length === 0) {
        showToast('未识别到有效的网关规则');
        return;
      }
      const folderNames = new Set(folders);
      for (const item of imported) {
        if (item.folder && !folderNames.has(item.folder)) folderNames.add(item.folder);
      }
      persistFolders([...folderNames]);
      for (const name of folderNames) {
        if (!folders.includes(name)) appendGatewayRootItem({ kind: 'folder', name });
      }
      for (const item of imported) {
        if (!(item.folder || '')) appendGatewayRootItem({ kind: 'rule', id: item.id });
      }
      setRootOrder(loadGatewayRootOrder());
      await saveConfig({
        ...config,
        gatewayEnabled: true,
        gatewayRules: [...config.gatewayRules, ...imported],
      });
      setSelectedId(imported[imported.length - 1].id);
      showToast(`已导入 ${imported.length} 条网关规则`);
    } catch (err: unknown) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    if (!open || formOpen || folderFormOpen || typePickerOpen) return;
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
  }, [open, formOpen, folderFormOpen, typePickerOpen, selectedId, allRules]);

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
    const map = new Map<string, GatewayRule>();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootOrder, rootRuleById, allRules, folders, q]);

  const isEmpty = visibleRootItems.length === 0;

  const renderRuleRow = (r: GatewayRule, opts?: { indent?: boolean }) => {
    const normalized = normalizeGatewayRule(r);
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
            <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{normalized.layer}</Box>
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
              title={formatMatchSummary(normalized)}
            >
              {formatMatchSummary(normalized)}
            </Box>
            <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>
              {gatewayActionLabel(normalized.action, normalized.layer)}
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
        title="网关列表"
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
          position: 'relative',
        }}
        footerLeft={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ButtonBase
              type="button"
              onClick={() =>
                openTypePicker(selectedFolder ? selectedFolder : undefined)
              }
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
                setFolders(loadGatewayFolders());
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
                checked={config.gatewayEnabled}
                onCheckedChange={(v) =>
                  void saveConfig({ ...config, gatewayEnabled: Boolean(v) })
                }
              />
              启用网关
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
                  <SearchIcon size={ICON_MD} />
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
                      flex: 1,
                      minWidth: 0,
                      border: 'none !important',
                      backgroundColor: 'transparent',
                      fontSize: 'var(--fs-base)',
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
                    width: 28,
                    height: 28,
                    borderRadius: '4px',
                    color: 'var(--text-secondary)',
                    '&:hover': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
                  }}
                >
                  <SearchIcon size={ICON_MD} />
                </ButtonBase>
              )}
            </Box>
          </Box>

          <Box
            sx={{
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
              <Box>层级</Box>
              <Box>匹配条件</Box>
              <Box>行为</Box>
            </Box>
            <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
              {isEmpty ? (
                <Box
                  sx={{
                    py: '48px',
                    textAlign: 'center',
                    color: 'var(--text-disabled)',
                    fontSize: 'var(--fs-base)',
                  }}
                >
                  暂无网关规则
                </Box>
              ) : (
                <Box
                  sx={{
                    minHeight: '100%',
                    backgroundImage:
                      'repeating-linear-gradient(to bottom, #2B2B2B 0px, #2B2B2B 32px, #262628 32px, #262628 64px)',
                    backgroundAttachment: 'local',
                  }}
                >
                  {visibleRootItems.map((item) => {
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
                                  color: '#ffffff',
                                  fontSize: 'var(--fs-base)',
                                }}
                              >
                                <FolderOpen size={ICON_SM} color="#ffffff" />
                                {isRenaming ? (
                                  <TextInput
                                    autoFocus
                                    value={renameValue}
                                    onChange={(e) => setRenameValue(e.target.value)}
                                    onBlur={() => void commitRenameFolder()}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') void commitRenameFolder();
                                      if (e.key === 'Escape') setRenamingFolder(null);
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    sx={{
                                      ...fieldInputSx,
                                      height: 26,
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
                            <ContextMenuItem onSelect={() => openTypePicker(folder)}>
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
                        {expanded && folderRules.map((r) => renderRuleRow(r, { indent: true }))}
                      </React.Fragment>
                    );
                  })}

                </Box>
              )}
            </Scrollbar>
          </Box>
        </Box>
        <GatewayTypePickerOverlay />
      </AskableModal>

      <GatewayFormModal />
      <GatewayFolderModal />
    </>
  );
};

// re-export for tests
export { parseGatewayHostPortFromUrl };