import { ICON_SM, ICON_MD } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import MuiButton from '@mui/material/Button';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  Search,
} from 'lucide-react';
import { api } from '../../services/api';
import { exportRewriteRule, parseRewriteImportPayload } from '../../lib/ruleIO';
import { downloadText } from '../../store/workspaceStore';
import { useAppStore } from '../../store/appStore';
import {
  Button,
  Checkbox,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  AskableModalActionButton,
  TextInput,
  Scrollbar,
} from '../ui';
import {
  RewriteModifyReqIcon,
  RewriteModifyRespIcon,
  RewriteRedirectIcon,
  RewriteReplaceReqIcon,
  RewriteReplaceRespIcon,
} from '../atoms/AskableIcons';
import type { RewriteActionType, RewriteFolder, RewriteRule } from '../../types/models';

const ACTION_LABELS: Record<RewriteActionType, string> = {
  0: '重定向URL',
  1: '替换请求',
  2: '替换响应',
  3: '修改请求',
  4: '修改响应',
};

interface RewriteTypeOption {
  type: RewriteActionType;
  label: string;
  description: string;
  renderIcon: () => React.ReactNode;
}

/** 官方实测：分类卡片 455×380，格子 123×115，间距 21，底部提示区 54。 */
const TYPE_PICKER_WIDTH = 455;
/** SVG 图形偏收，38 的视觉大小接近官方 ~29px 实心笔画 */
const TYPE_PICKER_ICON = 38;
const TYPE_PICKER_ACCENT = '#eab242';

const REWRITE_TYPE_OPTIONS: RewriteTypeOption[] = [
  {
    type: 1,
    label: '替换请求',
    description: '使用预设的数据替换原始请求数据，可以替换请求方法、请求路径、请求头和请求体。',
    renderIcon: () => <RewriteReplaceReqIcon size={TYPE_PICKER_ICON} />,
  },
  {
    type: 2,
    label: '替换响应',
    description: '使用预设的数据替换原始响应数据，可以替换响应状态码，响应头和响应体。',
    renderIcon: () => <RewriteReplaceRespIcon size={TYPE_PICKER_ICON} />,
  },
  {
    type: 0,
    label: '重定向URL',
    description: '将匹配到请求URL重定向到一个新的URL。',
    renderIcon: () => <RewriteRedirectIcon size={TYPE_PICKER_ICON} />,
  },
  {
    type: 3,
    label: '修改请求',
    description: '设定数据匹配规则（例如正则表达式），动态地修改请求数据。',
    renderIcon: () => <RewriteModifyReqIcon size={TYPE_PICKER_ICON} />,
  },
  {
    type: 4,
    label: '修改响应',
    description: '设定数据匹配规则（例如正则表达式），动态地修改响应数据。',
    renderIcon: () => <RewriteModifyRespIcon size={TYPE_PICKER_ICON} />,
  },
];

function createEmptyRuleForType(
  type: RewriteActionType,
  order: number,
  folderId = ''
): RewriteRule {
  return {
    id: '',
    folderId,
    name: '未命名',
    isEnabled: true,
    order,
    method: '',
    url: '',
    wildcard: false,
    action: {
      type,
      redirectUrl: '',
      excludeUrl: '',
      excludeWildcard: false,
      preserveHost: false,
      requestLineEnabled: false,
      statusLineEnabled: false,
      headersEnabled: false,
      bodyEnabled: false,
      method: 'GET',
      path: '/',
      code: 200,
      statusText: 'OK',
      headers: [],
      body: { type: 1, payload: '' },
      modifies: [],
    },
  };
}

function isRuleConfigured(rule: RewriteRule): boolean {
  if (!rule.url.trim()) return false;
  const a = rule.action;
  switch (a.type) {
    case 0:
      return Boolean((a.redirectUrl ?? '').trim());
    case 1:
      return Boolean(a.requestLineEnabled || a.headersEnabled || a.bodyEnabled);
    case 2:
      return Boolean(a.statusLineEnabled || a.headersEnabled || a.bodyEnabled);
    case 3:
    case 4:
      return (a.modifies ?? []).some((m) => m.isEnabled);
    default:
      return false;
  }
}

/** 叠在「重写列表」之上的分类选择层（对齐官方：管理弹窗上再盖一层，而不是独立 Dialog） */
const RewriteTypePickerOverlay: React.FC = () => {
  const open = useAppStore((s) => s.rewriteTypePickerOpen);
  const folderId = useAppStore((s) => s.rewriteTypePickerFolderId);
  const close = useAppStore((s) => s.closeRewriteTypePicker);
  const openRuleModal = useAppStore((s) => s.openRewriteRuleModal);
  const rulesCount = useAppStore((s) => s.rewriteConfig.rules.length);

  const [activeType, setActiveType] = useState<RewriteActionType>(1);

  useEffect(() => {
    if (open) setActiveType(1);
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
    REWRITE_TYPE_OPTIONS.find((opt) => opt.type === activeType) ?? REWRITE_TYPE_OPTIONS[0];

  const handleChoose = (type: RewriteActionType) => {
    const targetFolder = folderId;
    close();
    openRuleModal(createEmptyRuleForType(type, rulesCount, targetFolder));
  };

  return (
    <Box
      onMouseDown={(e) => {
        // 点遮罩关闭分类选择，保留底下的重写列表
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
        aria-label="选择重写类型"
        onMouseDown={(e) => e.stopPropagation()}
        sx={{
          position: 'relative',
          width: TYPE_PICKER_WIDTH,
          height: 380,
          borderRadius: '10px',
          backgroundColor: '#2f2f2f',
          boxShadow: '0 12px 40px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            display: 'grid',
            height: '100%',
            gridTemplateColumns: 'repeat(3, 123px)',
            gridTemplateRows: '115px 115px',
            columnGap: '21px',
            rowGap: '21px',
            // 官方：上 28 / 左右 20；底部留白给浮动提示条（一行约 37 / 两行约 54）
            pt: '28px',
            px: '20px',
            pb: '54px',
            justifyContent: 'center',
            alignContent: 'start',
          }}
        >
          {REWRITE_TYPE_OPTIONS.map((opt) => {
            const active = opt.type === activeType;
            return (
              <MuiButton
                key={opt.type}
                variant="text"
                disableElevation
                onMouseEnter={() => setActiveType(opt.type)}
                onFocus={() => setActiveType(opt.type)}
                onClick={() => handleChoose(opt.type)}
                sx={{
                  display: 'flex',
                  width: 123,
                  height: 115,
                  minWidth: 123,
                  boxSizing: 'border-box',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '14px',
                  padding: '0 !important',
                  margin: 0,
                  borderRadius: '6px',
                  textTransform: 'none',
                  fontWeight: 400,
                  lineHeight: 1,
                  // tokens.css 的 `* { border-width:0 }` / `button { border:0 }` 在 Emotion 之后，需 !important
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
                  '&:active': {
                    backgroundColor: 'transparent !important',
                  },
                  '&.Mui-focusVisible': {
                    border: `1px solid ${TYPE_PICKER_ACCENT} !important`,
                    outline: 'none',
                    color: '#ffffff',
                  },
                  '& .MuiTouchRipple-root': {
                    color: TYPE_PICKER_ACCENT,
                  },
                  '& .MuiTouchRipple-child': {
                    backgroundColor: TYPE_PICKER_ACCENT,
                  },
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
                    lineHeight: '12px',
                    letterSpacing: '0.01em',
                  }}
                >
                  {opt.label}
                </Box>
              </MuiButton>
            );
          })}
        </Box>

        {/* 官方：贴在卡片底部浮动，高度随一行/两行内容变化，卡片总高不变 */}
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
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

/** 官方重写列表：名称 / 匹配条件 / 行为，无操作列 */
const TABLE_GRID = '220px 1fr 140px';

const MenuShortcut: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box component="span" sx={{ ml: 'auto', pl: '16px', fontSize: 'var(--fs-sm)', opacity: 0.55 }}>
    {children}
  </Box>
);

export const RewriteManagerModal: React.FC = () => {
  const open = useAppStore((s) => s.rewriteModalOpen);
  const close = useAppStore((s) => s.closeRewriteManager);
  const ruleFormOpen = useAppStore((s) => s.rewriteRuleModalOpen);
  const config = useAppStore((s) => s.rewriteConfig);
  const setConfig = useAppStore((s) => s.setRewriteConfig);
  const openTypePicker = useAppStore((s) => s.openRewriteTypePicker);
  const typePickerOpen = useAppStore((s) => s.rewriteTypePickerOpen);
  const closeTypePicker = useAppStore((s) => s.closeRewriteTypePicker);
  const openRuleModal = useAppStore((s) => s.openRewriteRuleModal);
  const showToast = useAppStore((s) => s.showToast);

  const [selectedId, setSelectedId] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string>('');
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const importInputRef = useRef<HTMLInputElement>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);
  const renameFolderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setSearchOpen(false);
    setSearchQuery('');
    setCreatingFolder(false);
    setNewFolderName('');
    setRenamingFolderId('');
    setRenameFolderValue('');
  }, [open]);

  useEffect(() => {
    if (creatingFolder) {
      const t = window.setTimeout(() => newFolderInputRef.current?.focus(), 0);
      return () => window.clearTimeout(t);
    }
  }, [creatingFolder]);

  useEffect(() => {
    if (renamingFolderId) renameFolderInputRef.current?.focus();
  }, [renamingFolderId]);

  const needle = searchQuery.trim().toLowerCase();

  const matchesRule = (rule: RewriteRule) => {
    if (!needle) return true;
    const actionText = isRuleConfigured(rule) ? ACTION_LABELS[rule.action.type] ?? '' : '无效配置';
    return (
      (rule.name || '未命名').toLowerCase().includes(needle) ||
      rule.url.toLowerCase().includes(needle) ||
      actionText.toLowerCase().includes(needle)
    );
  };

  const unfolderedRules = useMemo(
    () => config.rules.filter((r) => !r.folderId).filter(matchesRule),
    [config.rules, needle]
  );

  const openCreateFolderDialog = () => {
    setNewFolderName('');
    setCreatingFolder(true);
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    const next = await api.saveRewriteFolder({
      id: '',
      name,
      isEnabled: true,
      order: config.folders.length,
    });
    setConfig(next);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const handleDeleteRule = async (id: string) => {
    const next = await api.deleteRewriteRule(id);
    setConfig(next);
    if (selectedId === id) setSelectedId('');
    showToast('已删除重写规则');
  };

  const handleDuplicateRule = async (id: string) => {
    const next = await api.duplicateRewriteRule(id);
    setConfig(next);
    showToast('已复制新建重写规则');
  };

  const startRenameFolder = (folder: RewriteFolder) => {
    setRenamingFolderId(folder.id);
    setRenameFolderValue(folder.name);
  };

  const commitRenameFolder = async () => {
    const id = renamingFolderId;
    if (!id) return;
    const folder = config.folders.find((f) => f.id === id);
    setRenamingFolderId('');
    if (!folder) return;
    const name = renameFolderValue.trim();
    if (!name || name === folder.name) return;
    const next = await api.saveRewriteFolder({ ...folder, name });
    setConfig(next);
  };

  const sortedFolders = useMemo(
    () => config.folders.slice().sort((a, b) => a.order - b.order),
    [config.folders]
  );

  const handleMoveFolder = async (folder: RewriteFolder, direction: -1 | 1) => {
    const list = sortedFolders;
    const idx = list.findIndex((f) => f.id === folder.id);
    const swap = list[idx + direction];
    if (idx < 0 || !swap) return;
    let latest = config;
    latest = await api.saveRewriteFolder({ ...folder, order: swap.order });
    latest = await api.saveRewriteFolder({ ...swap, order: folder.order });
    setConfig(latest);
  };

  const siblingRules = (rule: RewriteRule) =>
    config.rules
      .filter((r) => (r.folderId || '') === (rule.folderId || ''))
      .slice()
      .sort((a, b) => a.order - b.order || (a.createdAt ?? 0) - (b.createdAt ?? 0));

  const handleMoveRule = async (rule: RewriteRule, direction: -1 | 1) => {
    const list = siblingRules(rule);
    const idx = list.findIndex((r) => r.id === rule.id);
    const swap = list[idx + direction];
    if (idx < 0 || !swap) return;
    let latest = config;
    latest = await api.saveRewriteRule({ ...rule, order: swap.order });
    latest = await api.saveRewriteRule({ ...swap, order: rule.order });
    setConfig(latest);
  };

  const handleMoveRuleToFolder = async (rule: RewriteRule, folderId: string) => {
    const next = await api.saveRewriteRule({ ...rule, folderId });
    setConfig(next);
    if (folderId) {
      setCollapsedFolders((prev) => ({ ...prev, [folderId]: false }));
    }
  };

  const handleExportRule = (rule: RewriteRule) => {
    downloadText(
      JSON.stringify(exportRewriteRule(rule), null, 2),
      `${(rule.name || 'rewrite').replace(/[\\/:*?"<>|]/g, '_')}.json`,
      'application/json'
    );
    showToast('已导出重写规则');
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const chunks: RewriteRule[] = [];
      for (const file of files) {
        chunks.push(...parseRewriteImportPayload(JSON.parse(await file.text())));
      }
      if (chunks.length === 0) {
        showToast('未识别到有效的重写规则');
        return;
      }
      let latest = config;
      for (const item of chunks) {
        latest = await api.saveRewriteRule({
          ...item,
          id: '',
          folderId: item.folderId || undefined,
        });
      }
      setConfig(latest);
      showToast(`已导入 ${chunks.length} 条重写规则`);
    } catch (err: unknown) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    if (!open || ruleFormOpen || typePickerOpen || creatingFolder || renamingFolderId) return;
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
        const rule = config.rules.find((r) => r.id === selectedId);
        if (!rule) return;
        e.preventDefault();
        handleExportRule(rule);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, ruleFormOpen, typePickerOpen, creatingFolder, renamingFolderId, selectedId, config.rules]);

  const renderRuleRow = (rule: RewriteRule, indentPx: number) => {
    const configured = isRuleConfigured(rule);
    const active = config.globalEnabled && rule.isEnabled;
    const matchText = rule.method ? `${rule.method} ${rule.url}` : rule.url;
    const actionLabel = configured ? ACTION_LABELS[rule.action.type] ?? '重写' : '无效配置';
    const siblings = siblingRules(rule);
    const siblingIdx = siblings.findIndex((r) => r.id === rule.id);
    const canMoveUp = siblingIdx > 0;
    const canMoveDown = siblingIdx >= 0 && siblingIdx < siblings.length - 1;
    // 官方：无其他文件夹、且已在根目录时「移动到」不可用
    const canMoveTo = config.folders.length > 0;

    return (
      <ContextMenu
        key={rule.id}
        onOpenChange={(menuOpen) =>
          setSelectedId((prev) => (menuOpen ? rule.id : prev === rule.id ? '' : prev))
        }
      >
        <ContextMenuTrigger asChild>
          <Box
            onDoubleClick={() => openRuleModal(structuredClone(rule))}
            sx={{
              display: 'grid',
              gridTemplateColumns: TABLE_GRID,
              height: '32px',
              alignItems: 'center',
              cursor: 'pointer',
              fontSize: 'var(--fs-base)',
              boxSizing: 'border-box',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
            }}
          >
            {/* 名称 */}
            <Box
              sx={{
                display: 'flex',
                minWidth: 0,
                alignItems: 'center',
                gap: '6px',
                pl: `${indentPx}px`,
                pr: '10px',
                opacity: active ? 1 : 0.45,
              }}
            >
              <Box
                onClick={(e) => e.stopPropagation()}
                sx={{ display: 'inline-flex', ml: '-7.375px', flexShrink: 0 }}
              >
                <Checkbox
                  checked={rule.isEnabled}
                  onCheckedChange={(en) =>
                    void api.toggleRewriteRule(rule.id, en).then(setConfig)
                  }
                />
              </Box>
              <Box
                component="span"
                sx={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: 'var(--text-primary)',
                }}
              >
                {rule.name || '未命名'}
              </Box>
            </Box>

            {/* 匹配条件 */}
            <Box
              sx={{
                minWidth: 0,
                px: '10px',
                fontFamily: 'var(--font-mono)',
                fontVariantNumeric: 'tabular-nums',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'var(--text-secondary)',
                opacity: active ? 1 : 0.45,
              }}
            >
              {matchText || '-'}
            </Box>

            {/* 行为 */}
            <Box
              sx={{
                minWidth: 0,
                px: '10px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: configured ? 'var(--text-primary)' : '#ef4444',
                opacity: active ? 1 : 0.65,
              }}
            >
              {actionLabel}
            </Box>
          </Box>
        </ContextMenuTrigger>

        <ContextMenuContent sx={{ width: '196px' }}>
          {/* 官方：在规则行上右键时，新建/新建文件夹/重命名不可用 */}
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>新建</Box>
            <MenuShortcut>⌘N</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>新建文件夹</Box>
            <MenuShortcut>⇧⌘N</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void handleDuplicateRule(rule.id)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>复制新建</Box>
            <MenuShortcut>⌘D</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => void api.toggleRewriteRule(rule.id, !rule.isEnabled).then(setConfig)}
          >
            <Box component="span" sx={{ flex: '1 1 0%' }}>
              {rule.isEnabled ? '禁用' : '启用'}
            </Box>
            <MenuShortcut>Space</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => openRuleModal(structuredClone(rule))}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>编辑</Box>
            <MenuShortcut>⌘↵</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled>
            <Box component="span" sx={{ flex: '1 1 0%' }}>重命名</Box>
            <MenuShortcut>⌘R</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void handleDeleteRule(rule.id)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>删除</Box>
            <MenuShortcut>⌘⌫</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!canMoveUp} onSelect={() => void handleMoveRule(rule, -1)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>上移</Box>
            <MenuShortcut>⌘↑</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={!canMoveDown} onSelect={() => void handleMoveRule(rule, 1)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>下移</Box>
            <MenuShortcut>⌘↓</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!canMoveTo}>移动到</ContextMenuSubTrigger>
            <ContextMenuSubContent sx={{ width: '160px' }}>
              <ContextMenuItem
                disabled={!rule.folderId}
                onSelect={() => void handleMoveRuleToFolder(rule, '')}
              >
                根目录
              </ContextMenuItem>
              {config.folders.map((folder) => (
                <ContextMenuItem
                  key={folder.id}
                  disabled={rule.folderId === folder.id}
                  onSelect={() => void handleMoveRuleToFolder(rule, folder.id)}
                >
                  {folder.name}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => importInputRef.current?.click()}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>导入</Box>
            <MenuShortcut>⌘I</MenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => handleExportRule(rule)}>
            <Box component="span" sx={{ flex: '1 1 0%' }}>导出</Box>
            <MenuShortcut>⌘E</MenuShortcut>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        // 分类选择 / 新建文件夹弹层打开时，先收起内层，保留重写列表
        if (typePickerOpen) {
          closeTypePicker();
          return;
        }
        if (creatingFolder) {
          setCreatingFolder(false);
          return;
        }
        close();
      }}
    >
      <DialogContent
        sx={{
          position: 'relative',
          height: 'min(620px,86vh)',
          width: 'min(980px,92vw)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <RewriteTypePickerOverlay />
        {creatingFolder && (
          <Box
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCreatingFolder(false);
            }}
            sx={{
              position: 'absolute',
              inset: 0,
              zIndex: 25,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(0, 0, 0, 0.45)',
            }}
          >
            <Box
              role="dialog"
              aria-label="新建文件夹"
              onMouseDown={(e) => e.stopPropagation()}
              sx={{
                width: 420,
                borderRadius: '10px',
                border: '1px solid #48484a',
                backgroundColor: '#363636',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)',
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  height: 52,
                  alignItems: 'center',
                  justifyContent: 'center',
                  px: '16px',
                  fontSize: 'var(--fs-2xl)',
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                }}
              >
                新建文件夹
              </Box>
              <Box sx={{ px: '20px', pb: '8px' }}>
                <Box
                  sx={{
                    mb: '6px',
                    fontSize: 'var(--fs-base)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  名称{' '}
                  <Box component="span" sx={{ color: '#f87171' }}>
                    *
                  </Box>
                </Box>
                <TextInput
                  ref={newFolderInputRef}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateFolder();
                    if (e.key === 'Escape') setCreatingFolder(false);
                  }}
                  placeholder=""
                  sx={{
                    boxSizing: 'border-box',
                    height: '34px',
                    width: '100%',
                    borderRadius: '5px',
                    border: '1px solid #464648 !important',
                    backgroundColor: '#242426',
                    px: '12px',
                    fontSize: 'var(--fs-lg)',
                    color: 'var(--text-primary)',
                    outline: 'none',
                    '&:focus': { borderColor: 'var(--accent) !important' },
                  }}
                />
              </Box>
              <Box
                sx={{
                  display: 'flex',
                  height: 48,
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: '16px',
                  px: '18px',
                }}
              >
                <AskableModalActionButton onClick={() => setCreatingFolder(false)}>
                  取消
                </AskableModalActionButton>
                <AskableModalActionButton
                  disabled={!newFolderName.trim()}
                  onClick={() => void handleCreateFolder()}
                >
                  完成
                </AskableModalActionButton>
              </Box>
            </Box>
          </Box>
        )}

        <DialogHeader sx={{ justifyContent: 'center', borderBottom: 'none' }}>
          <DialogTitle>重写列表</DialogTitle>
        </DialogHeader>

        {/* Toolbar */}
        <Box
          sx={{
            display: 'flex',
            height: '36px',
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'space-between',
            px: '14px',
          }}
        >
          <Box
            onClick={() =>
              void api.setRewriteGlobalEnabled(!config.globalEnabled).then(setConfig)
            }
            sx={{
              display: 'flex',
              cursor: 'pointer',
              alignItems: 'center',
              gap: '8px',
              ml: '-7.375px',
            }}
          >
            <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'inline-flex', flexShrink: 0 }}>
              <Checkbox
                checked={config.globalEnabled}
                onCheckedChange={(next) =>
                  void api.setRewriteGlobalEnabled(next).then(setConfig)
                }
              />
            </Box>
            <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
              启用重写
            </Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {searchOpen && (
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }
                }}
                placeholder="搜索规则..."
                autoFocus
                sx={{ height: '24px', width: '190px', fontSize: 'var(--fs-sm)' }}
              />
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="搜索"
              onClick={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSearchQuery('');
              }}
            >
              <Search size={ICON_MD} />
            </Button>
          </Box>
        </Box>

        {/* Table Header + Zebra Body */}
        <Box
          sx={{
            display: 'flex',
            minHeight: 0,
            flex: '1 1 0%',
            flexDirection: 'column',
            borderTop: '1px solid var(--border-subtle)',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: TABLE_GRID,
              height: '28px',
              flexShrink: 0,
              alignItems: 'center',
              borderBottom: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-sidebar)',
              fontSize: 'var(--fs-sm)',
              color: 'var(--text-secondary)',
            }}
          >
            <Box sx={{ display: 'flex', height: '100%', alignItems: 'center', borderRight: '1px solid var(--border-subtle)', px: '14px' }}>
              名称
            </Box>
            <Box sx={{ display: 'flex', height: '100%', alignItems: 'center', borderRight: '1px solid var(--border-subtle)', px: '10px' }}>
              匹配条件
            </Box>
            <Box sx={{ display: 'flex', height: '100%', alignItems: 'center', px: '10px' }}>
              行为
            </Box>
          </Box>

          <ContextMenu>
            <ContextMenuTrigger asChild>
              <Scrollbar
                scrollX={false}
                defer={false}
                sx={{
                  flex: '1 1 0%',
                  minHeight: 0,
                }}
              >
                <Box
                  onContextMenu={(e) => {
                    // 仅空白区域清空选中；点到行/文件夹时由子项自己处理
                    if (e.target === e.currentTarget) setSelectedId('');
                  }}
                  sx={{
                    minHeight: '100%',
                    backgroundImage:
                      'repeating-linear-gradient(to bottom, var(--bg-panel) 0px, var(--bg-panel) 32px, var(--bg-panel-alt) 32px, var(--bg-panel-alt) 64px)',
                    backgroundAttachment: 'local',
                  }}
                >
                {sortedFolders.map((folder, folderIdx) => {
                  const allFolderRules = config.rules.filter((r) => r.folderId === folder.id);
                  const folderRules = allFolderRules.filter(matchesRule);
                  if (
                    needle &&
                    folderRules.length === 0 &&
                    !folder.name.toLowerCase().includes(needle)
                  ) {
                    return null;
                  }
                  const expanded = !collapsedFolders[folder.id];
                  const canFolderUp = folderIdx > 0;
                  const canFolderDown = folderIdx < sortedFolders.length - 1;
                  const isRenamingFolder = renamingFolderId === folder.id;
                  return (
                    <React.Fragment key={folder.id}>
                      <ContextMenu>
                        <ContextMenuTrigger asChild>
                          <Box
                            onClick={() =>
                              setCollapsedFolders((prev) => ({
                                ...prev,
                                [folder.id]: expanded,
                              }))
                            }
                            sx={{
                              display: 'grid',
                              gridTemplateColumns: TABLE_GRID,
                              height: '32px',
                              alignItems: 'center',
                              cursor: 'pointer',
                              fontSize: 'var(--fs-base)',
                              '&:hover': { backgroundColor: 'var(--bg-hover)' },
                              '&[data-state="open"]': { boxShadow: 'inset 0 0 0 1.5px var(--accent)' },
                            }}
                          >
                            <Box
                              sx={{
                                display: 'flex',
                                minWidth: 0,
                                alignItems: 'center',
                                gap: '4px',
                                pl: '10px',
                                pr: '10px',
                                opacity: config.globalEnabled && folder.isEnabled ? 1 : 0.5,
                              }}
                            >
                              <Box
                                component="span"
                                sx={{
                                  display: 'inline-flex',
                                  color: 'var(--text-muted)',
                                  flexShrink: 0,
                                }}
                              >
                                {expanded ? (
                                  <ChevronDown size={ICON_SM} />
                                ) : (
                                  <ChevronRight size={ICON_SM} />
                                )}
                              </Box>
                              <Box
                                onClick={(e) => e.stopPropagation()}
                                sx={{ display: 'inline-flex', flexShrink: 0 }}
                              >
                                <Checkbox
                                  checked={folder.isEnabled}
                                  onCheckedChange={(en) =>
                                    void api.toggleRewriteFolder(folder.id, en).then(setConfig)
                                  }
                                />
                              </Box>
                              <Folder
                                size={ICON_SM}
                                style={{ color: 'var(--accent)', flexShrink: 0 }}
                              />
                              {isRenamingFolder ? (
                                <Input
                                  ref={renameFolderInputRef}
                                  value={renameFolderValue}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setRenameFolderValue(e.target.value)}
                                  onBlur={() => void commitRenameFolder()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void commitRenameFolder();
                                    } else if (e.key === 'Escape') {
                                      setRenamingFolderId('');
                                    }
                                  }}
                                  sx={{
                                    height: '22px',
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
                                    fontWeight: 500,
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {folder.name}
                                </Box>
                              )}
                            </Box>

                            <Box
                              sx={{ px: '10px', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}
                            >
                              {allFolderRules.length} 条规则
                            </Box>

                            <Box
                              sx={{ px: '10px', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}
                            >
                              文件夹
                            </Box>
                          </Box>
                        </ContextMenuTrigger>
                        <ContextMenuContent sx={{ width: '196px' }}>
                          <ContextMenuItem onSelect={() => openTypePicker(folder.id)}>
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
                              void api
                                .toggleRewriteFolder(folder.id, !folder.isEnabled)
                                .then(setConfig)
                            }
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>
                              {folder.isEnabled ? '禁用' : '启用'}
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
                          <ContextMenuItem onSelect={() => startRenameFolder(folder)}>
                            <Box component="span" sx={{ flex: '1 1 0%' }}>
                              重命名
                            </Box>
                            <MenuShortcut>⌘R</MenuShortcut>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              void api.deleteRewriteFolder(folder.id).then(setConfig)
                            }
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>
                              删除
                            </Box>
                            <MenuShortcut>⌘⌫</MenuShortcut>
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            disabled={!canFolderUp}
                            onSelect={() => void handleMoveFolder(folder, -1)}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>
                              上移
                            </Box>
                            <MenuShortcut>⌘↑</MenuShortcut>
                          </ContextMenuItem>
                          <ContextMenuItem
                            disabled={!canFolderDown}
                            onSelect={() => void handleMoveFolder(folder, 1)}
                          >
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

                      {expanded && folderRules.map((rule) => renderRuleRow(rule, 32))}
                    </React.Fragment>
                  );
                })}

                {unfolderedRules.map((rule) => renderRuleRow(rule, 14))}
                </Box>
              </Scrollbar>
            </ContextMenuTrigger>
            {/* 空白区域右键：仅新建/新建文件夹/导入可用 */}
            <ContextMenuContent sx={{ width: '196px' }}>
              <ContextMenuItem onSelect={() => openTypePicker('')}>
                <Box component="span" sx={{ flex: '1 1 0%' }}>
                  新建
                </Box>
                <MenuShortcut>⌘N</MenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem onSelect={openCreateFolderDialog}>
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

        {/* Bottom Footer */}
        <Box
          sx={{
            display: 'flex',
            height: '48px',
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'space-between',
            px: '14px',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Button variant="secondary" size="sm" onClick={() => openTypePicker('')}>
              新建
            </Button>
            <Button variant="secondary" size="sm" onClick={openCreateFolderDialog}>
              新建文件夹
            </Button>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json,text/plain,*/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFiles(e)}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => importInputRef.current?.click()}
            >
              导入
            </Button>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
};
