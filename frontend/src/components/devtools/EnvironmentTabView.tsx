import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import MuiMenu from '@mui/material/Menu';
import MuiMenuItem from '@mui/material/MenuItem';
import {
  Box as CubeIcon,
  Eye,
  EyeOff,
  FileText,
  Grid2x2,
  Lock,
  MinusCircle,
  MoreHorizontal,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ICON_SM } from '../../designsystem/iconSizes';
import { useAppStore, type EnvTabState } from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { EnvVarItem } from '../../types/models';
import { Checkbox, Scrollbar, TextInput, Tooltip, TooltipContent, TooltipTrigger } from '../ui';
import { CodeViewer } from './CodeViewer';

export const ENV_COLORS: Array<{ label: string; value: string }> = [
  { label: '绿色', value: '#4caf50' },
  { label: '青色', value: '#009688' },
  { label: '蓝色', value: '#2196f3' },
  { label: '靛青', value: '#3f51b5' },
  { label: '黄色', value: '#ffeb3b' },
  { label: '橙色', value: '#ff9800' },
  { label: '紫色', value: '#9c27b0' },
  { label: '粉红', value: '#e91e63' },
  { label: '红色', value: '#f44336' },
];

export const EnvironmentTabView: React.FC<{ tab: EnvTabState }> = ({ tab }) => {
  const updateEnvTab = useAppStore((s) => s.updateEnvTab);
  const saveEnvTab = useAppStore((s) => s.saveEnvTab);
  const resetEnvTab = useAppStore((s) => s.resetEnvTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const showToast = useAppStore((s) => s.showToast);
  const deleteEnvironment = useWorkspaceStore((s) => s.deleteEnvironment);
  const saveEnvironment = useWorkspaceStore((s) => s.saveEnvironment);
  const environments = useWorkspaceStore((s) => s.environments);
  const themeMode = useAppStore((s) => s.prefs.themeMode);

  const [editMode, setEditMode] = useState<'table' | 'text'>('table');
  const [bulkText, setBulkText] = useState('');
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [colorMenuAnchor, setColorMenuAnchor] = useState<HTMLElement | null>(null);
  const [moreMenuAnchor, setMoreMenuAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (tab.dirty) {
          void saveEnvTab(tab.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab.id, tab.dirty, saveEnvTab]);

  const toText = (items: EnvVarItem[]) =>
    items
      .filter((r) => r.key.trim() !== '' || r.value.trim() !== '')
      .map((r) => `${r.enabled ? '' : '// '}${r.secret ? '@' : ''}${r.key}: ${r.value}`)
      .join('\n');

  const fromText = (text: string): EnvVarItem[] => {
    const parsed: EnvVarItem[] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      let enabled = true;
      let body = line;
      if (body.startsWith('//')) {
        enabled = false;
        body = body.slice(2).trim();
      }
      const colonIdx = body.indexOf(':');
      const eqIdx = body.indexOf('=');
      const sepIdx =
        colonIdx >= 0 && eqIdx >= 0 ? Math.min(colonIdx, eqIdx) : colonIdx >= 0 ? colonIdx : eqIdx;
      if (sepIdx >= 0) {
        let key = body.slice(0, sepIdx).trim();
        const secret = key.startsWith('@');
        if (secret) key = key.slice(1).trim();
        parsed.push({
          key,
          value: body.slice(sepIdx + 1).trim(),
          enabled,
          secret: secret || undefined,
        });
      } else {
        let key = body;
        const secret = key.startsWith('@');
        if (secret) key = key.slice(1).trim();
        parsed.push({ key, value: '', enabled, secret: secret || undefined });
      }
    }
    return [...parsed, { key: '', value: '', enabled: true }];
  };

  const toggleMode = () => {
    if (editMode === 'table') {
      setBulkText(toText(tab.items));
      setEditMode('text');
    } else {
      const nextItems = fromText(bulkText);
      updateEnvTab(tab.id, { items: nextItems, dirty: true });
      setEditMode('table');
    }
  };

  const updateRow = (idx: number, patch: Partial<EnvVarItem>) => {
    const next = tab.items.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    const last = next[next.length - 1];
    if (!last || last.key !== '' || last.value !== '') {
      next.push({ key: '', value: '', enabled: true });
    }
    updateEnvTab(tab.id, { items: next, dirty: true });
  };

  const removeRow = (idx: number) => {
    const next = tab.items.filter((_, i) => i !== idx);
    if (next.length === 0) next.push({ key: '', value: '', enabled: true });
    updateEnvTab(tab.id, { items: next, dirty: true });
  };

  const handleClearRows = () => {
    setMoreMenuAnchor(null);
    updateEnvTab(tab.id, { items: [{ key: '', value: '', enabled: true }], dirty: true });
    if (editMode === 'text') setBulkText('');
  };

  const handleDeleteEnv = async () => {
    setMoreMenuAnchor(null);
    if (tab.isGlobal) return;
    await deleteEnvironment(tab.envId);
    closeTab(tab.id, { force: true });
    showToast(`已删除环境：${tab.title}`);
  };

  const handleSelectColor = async (color: string | undefined) => {
    setColorMenuAnchor(null);
    updateEnvTab(tab.id, { color });
    const existing = environments.find((e) => e.id === tab.envId);
    if (existing) {
      await saveEnvironment({ ...existing, color });
    } else {
      const cleanedItems = tab.items.filter((r) => r.key.trim() !== '' || r.value.trim() !== '');
      const variables: Record<string, string> = {};
      for (const r of cleanedItems) {
        const k = r.key.trim();
        if (k && r.enabled) variables[k] = r.value;
      }
      await saveEnvironment({
        id: tab.envId,
        name: tab.title.trim() || '未命名环境',
        color,
        isGlobal: tab.isGlobal,
        items: cleanedItems,
        variables,
      });
    }
  };

  const iconBtnSx = {
    width: 26,
    height: 26,
    borderRadius: '50%',
    color: 'var(--text-secondary)',
    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  } as const;

  const menuPaperSx = {
    minWidth: 136,
    borderRadius: '8px',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-strong)',
    boxShadow: 'var(--shadow-popup)',
    py: '4px',
  } as const;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', backgroundColor: 'var(--bg-canvas)' }}>
      {/* Top Bar */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '38px',
          flexShrink: 0,
          borderBottomWidth: '0.5px',
          borderBottomStyle: 'solid',
          borderColor: 'var(--border-subtle)',
          px: '0.875rem',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
          {tab.isGlobal ? (
            <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
              全局
            </Box>
          ) : (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onClick={(e) => setColorMenuAnchor(e.currentTarget)}
                    sx={{
                      width: 24,
                      height: 24,
                      borderRadius: '4px',
                      color: 'var(--text-secondary)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    {tab.color ? (
                      <Box
                        sx={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          backgroundColor: tab.color,
                        }}
                      />
                    ) : (
                      <CubeIcon size={16} />
                    )}
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>设置颜色</TooltipContent>
              </Tooltip>
              <TextInput
                value={tab.title}
                onChange={(e) => updateEnvTab(tab.id, { title: e.target.value, dirty: true })}
                onBlur={() => {
                  if (!tab.title.trim()) {
                    updateEnvTab(tab.id, { title: '未命名环境' });
                  }
                }}
                sx={{
                  height: '26px',
                  minWidth: 80,
                  maxWidth: 260,
                  borderRadius: '4px',
                  border: '1px solid transparent',
                  backgroundColor: 'transparent',
                  px: '6px',
                  fontSize: 'var(--fs-lg)',
                  color: 'var(--text-primary)',
                  outline: 'none',
                  '&:hover': { borderColor: 'var(--border-subtle)' },
                  '&:focus': { borderColor: 'var(--accent)', backgroundColor: 'var(--bg-input)' },
                }}
              />
            </>
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                disabled={!tab.dirty}
                onClick={() => void saveEnvTab(tab.id)}
                sx={{
                  ...iconBtnSx,
                  color: tab.dirty ? 'var(--text-secondary)' : 'var(--text-muted)',
                  opacity: tab.dirty ? 1 : 0.45,
                }}
              >
                <Save size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>保存 (⌘S)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={(e) => setMoreMenuAnchor(e.currentTarget)}
                sx={iconBtnSx}
              >
                <MoreHorizontal size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>更多操作</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      {/* Sub-header: 变量 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '32px',
          flexShrink: 0,
          px: '0.875rem',
        }}
      >
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          变量
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" onClick={toggleMode} sx={iconBtnSx}>
                {editMode === 'table' ? <FileText size={15} /> : <Grid2x2 size={15} />}
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>{editMode === 'table' ? '文本模式' : '表格模式'}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" onClick={handleClearRows} sx={iconBtnSx}>
                <Trash2 size={15} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>清除</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      {/* Editor Body */}
      {editMode === 'table' ? (
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', px: '0.875rem', pb: '0.875rem' }}>
          <Box
            sx={{
              borderWidth: '0.5px',
              borderStyle: 'solid',
              borderColor: 'var(--border-subtle)',
              borderRadius: '2px',
            }}
          >
            {tab.items.map((row, idx) => {
              const isTrailingEmpty = idx === tab.items.length - 1 && !row.key && !row.value;
              return (
                <Box
                  key={idx}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    height: '32px',
                    borderBottomWidth: idx === tab.items.length - 1 ? 0 : '0.5px',
                    borderBottomStyle: 'solid',
                    borderColor: 'var(--border-subtle)',
                    '&:hover .env-row-del': { opacity: 1 },
                  }}
                >
                  <Box
                    sx={{
                      width: 34,
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRightWidth: '0.5px',
                      borderRightStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                      flexShrink: 0,
                    }}
                  >
                    {!isTrailingEmpty && (
                      <Checkbox
                        checked={row.enabled}
                        onCheckedChange={(checked) => updateRow(idx, { enabled: checked })}
                      />
                    )}
                  </Box>

                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      height: '100%',
                      borderRightWidth: '0.5px',
                      borderRightStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <TextInput
                      value={row.key}
                      onChange={(e) => updateRow(idx, { key: e.target.value })}
                      placeholder={`名称 ${idx + 1}`}
                      sx={{
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        backgroundColor: 'transparent',
                        px: '0.625rem',
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-primary)',
                        outline: 'none',
                        '&::placeholder': { color: 'var(--text-muted)' },
                      }}
                    />
                  </Box>

                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      height: '100%',
                      borderRightWidth: '0.5px',
                      borderRightStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <TextInput
                      type={row.secret && !revealed[idx] ? 'password' : 'text'}
                      value={row.value}
                      onChange={(e) => updateRow(idx, { value: e.target.value })}
                      placeholder={`值 ${idx + 1}`}
                      sx={{
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        backgroundColor: 'transparent',
                        px: '0.625rem',
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-primary)',
                        outline: 'none',
                        '&::placeholder': { color: 'var(--text-muted)' },
                      }}
                    />
                  </Box>

                  <Box
                    sx={{
                      width: 34,
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRightWidth: '0.5px',
                      borderRightStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                      flexShrink: 0,
                    }}
                  >
                    {!isTrailingEmpty && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            onClick={() => updateRow(idx, { secret: !row.secret })}
                            sx={{ color: row.secret ? 'var(--accent)' : 'var(--text-muted)' }}
                          >
                            <Lock size={14} />
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent>{row.secret ? '取消密钥' : '标记为密钥'}</TooltipContent>
                      </Tooltip>
                    )}
                  </Box>

                  <Box
                    sx={{
                      width: 34,
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRightWidth: '0.5px',
                      borderRightStyle: 'solid',
                      borderColor: 'var(--border-subtle)',
                      flexShrink: 0,
                    }}
                  >
                    {!isTrailingEmpty && row.secret && (
                      <ButtonBase
                        type="button"
                        onClick={() => setRevealed((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                        sx={{ color: 'var(--text-muted)' }}
                      >
                        {revealed[idx] ? <EyeOff size={14} /> : <Eye size={14} />}
                      </ButtonBase>
                    )}
                  </Box>

                  <Box
                    sx={{
                      width: 34,
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {!isTrailingEmpty && (
                      <ButtonBase
                        type="button"
                        onClick={() => removeRow(idx)}
                        sx={{ color: 'var(--text-muted)', '&:hover': { color: '#fca5a5' } }}
                      >
                        <MinusCircle size={16} />
                      </ButtonBase>
                    )}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Scrollbar>
      ) : (
        <Box sx={{ flex: '1 1 0%', px: '0.875rem', pb: '0.875rem', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              border: '1px solid #3a3a3c',
              borderRadius: '4px',
              overflow: 'auto',
              backgroundColor: '#141414',
              '& .cm-editor': { height: '100%' },
              '& .cm-editor, & .cm-scroller, & .cm-gutters': {
                backgroundColor: '#141414 !important',
              },
            }}
          >
            <CodeViewer
              value={bulkText}
              language="kv"
              readOnly={false}
              wrap={true}
              themeMode={themeMode}
              onChange={(val) => {
                setBulkText(val);
                updateEnvTab(tab.id, { items: fromText(val), dirty: true });
              }}
            />
          </Box>
        </Box>
      )}

      {/* 颜色选择菜单 */}
      <MuiMenu
        anchorEl={colorMenuAnchor}
        open={Boolean(colorMenuAnchor)}
        onClose={() => setColorMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        <MuiMenuItem
          onClick={() => void handleSelectColor(undefined)}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.45rem',
            color: !tab.color ? 'var(--accent)' : 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <CubeIcon size={15} />
          <Box component="span">不设置</Box>
        </MuiMenuItem>
        {ENV_COLORS.map((c) => (
          <MuiMenuItem
            key={c.value}
            onClick={() => void handleSelectColor(c.value)}
            sx={{
              gap: '0.75rem',
              fontSize: 'var(--fs-base)',
              px: '0.875rem',
              py: '0.45rem',
              color: tab.color === c.value ? 'var(--accent)' : 'var(--text-primary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)' },
            }}
          >
            <Box
              sx={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                backgroundColor: c.value,
                flexShrink: 0,
              }}
            />
            <Box component="span">{c.label}</Box>
          </MuiMenuItem>
        ))}
      </MuiMenu>

      {/* 更多操作菜单: 重置 / 清除 / 删除 */}
      <MuiMenu
        anchorEl={moreMenuAnchor}
        open={Boolean(moreMenuAnchor)}
        onClose={() => setMoreMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        <MuiMenuItem
          onClick={() => {
            setMoreMenuAnchor(null);
            resetEnvTab(tab.id);
          }}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <RotateCcw size={15} style={{ color: 'var(--text-secondary)' }} />
          <Box component="span">重置</Box>
        </MuiMenuItem>
        <MuiMenuItem
          onClick={handleClearRows}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: 'var(--text-primary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <Trash2 size={15} style={{ color: 'var(--text-secondary)' }} />
          <Box component="span">清除</Box>
        </MuiMenuItem>
        <MuiMenuItem
          disabled={Boolean(tab.isGlobal)}
          onClick={() => void handleDeleteEnv()}
          sx={{
            gap: '0.75rem',
            fontSize: 'var(--fs-base)',
            px: '0.875rem',
            py: '0.5rem',
            color: '#ef4444',
            '&:hover': { backgroundColor: 'var(--bg-hover)' },
          }}
        >
          <Trash2 size={15} />
          <Box component="span">删除</Box>
        </MuiMenuItem>
      </MuiMenu>
    </Box>
  );
};
