import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import React, { useEffect, useRef, useState } from 'react';
import {
  FileOutput,
  MoreHorizontal,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { ScriptWrapIcon } from '../atoms/AskableIcons';
import { useAppStore, type ProtoTabState } from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { CodeViewer } from './CodeViewer';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui';

const toolIconSx = {
  width: 28,
  height: 28,
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
} as const;

function ensureProtoExt(name: string): string {
  const trimmed = name.trim() || '未命名.proto';
  return trimmed.toLowerCase().endsWith('.proto') ? trimmed : `${trimmed}.proto`;
}

export const ProtoEditorView: React.FC<{ tab: ProtoTabState }> = ({ tab }) => {
  const prefs = useAppStore((s) => s.prefs);
  const updateProtoTab = useAppStore((s) => s.updateProtoTab);
  const openSaveProtoModal = useAppStore((s) => s.openSaveProtoModal);
  const closeTab = useAppStore((s) => s.closeTab);
  const showToast = useAppStore((s) => s.showToast);
  const saveSpec = useWorkspaceStore((s) => s.saveSpec);
  const deleteSpec = useWorkspaceStore((s) => s.deleteSpec);

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(tab.title);
  const [moreEl, setMoreEl] = useState<null | HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  const [wrap, setWrap] = useState(true);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const commitRename = () => {
    const next = ensureProtoExt(nameDraft);
    setNameDraft(next);
    setRenaming(false);
    if (next !== tab.title) {
      updateProtoTab(tab.id, { title: next, dirty: true });
    }
  };

  const handleSave = async () => {
    if (tab.folder && tab.savedFileId) {
      setSaving(true);
      try {
        await saveSpec({
          id: tab.savedFileId,
          folder: tab.folder,
          name: ensureProtoExt(tab.title),
          content: tab.content,
        });
        updateProtoTab(tab.id, {
          title: ensureProtoExt(tab.title),
          dirty: false,
          savedContent: tab.content,
        });
      } catch (err) {
        showToast(String((err as Error)?.message || err || '保存失败'), { variant: 'error' });
      } finally {
        setSaving(false);
      }
      return;
    }
    openSaveProtoModal({
      protoTabId: tab.id,
      defaultName: ensureProtoExt(tab.title),
      initialFolder: tab.folder,
      showDiscard: false,
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleReset = () => {
    setMoreEl(null);
    updateProtoTab(tab.id, {
      content: tab.savedContent ?? '',
      dirty: false,
    });
  };

  const handleExport = () => {
    setMoreEl(null);
    const blob = new Blob([tab.content || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = ensureProtoExt(tab.title);
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    setMoreEl(null);
    try {
      if (tab.savedFileId) {
        await deleteSpec(tab.savedFileId);
      }
      closeTab(tab.id, { force: true });
    } catch (err) {
      showToast(String((err as Error)?.message || err || '删除失败'), { variant: 'error' });
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: 36,
          flexShrink: 0,
          px: '12px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-panel)',
        }}
      >
        {renaming ? (
          <Box
            component="input"
            ref={nameInputRef}
            value={nameDraft}
            autoFocus
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNameDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setNameDraft(tab.title);
                setRenaming(false);
              }
            }}
            sx={{
              boxSizing: 'border-box',
              height: 26,
              minWidth: 140,
              maxWidth: 280,
              px: '8px',
              borderRadius: '4px',
              border: '1px solid var(--accent)',
              backgroundColor: 'var(--bg-input)',
              color: 'var(--text-primary)',
              fontSize: 'var(--fs-base)',
              fontFamily: 'var(--font-sans)',
              lineHeight: '24px',
              outline: 'none',
            }}
          />
        ) : (
          <ButtonBase
            type="button"
            onClick={() => {
              setNameDraft(tab.title);
              setRenaming(true);
            }}
            sx={{
              boxSizing: 'border-box',
              height: 26,
              minWidth: 140,
              maxWidth: 280,
              px: '8px',
              borderRadius: '4px',
              border: '1px solid transparent',
              color: 'var(--text-secondary)',
              fontSize: 'var(--fs-base)',
              fontFamily: 'var(--font-sans)',
              lineHeight: '24px',
              justifyContent: 'flex-start',
              '&:hover': { color: 'var(--text-primary)' },
            }}
          >
            {tab.title}
          </ButtonBase>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={[toolIconSx, wrap ? { color: 'var(--accent)' } : null]}
                onClick={() => setWrap((v) => !v)}
              >
                <ScriptWrapIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>自动换行</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={{
                  ...toolIconSx,
                  color: saving ? 'var(--text-muted)' : 'var(--text-secondary)',
                  opacity: saving ? 0.45 : 1,
                }}
                disabled={saving}
                onClick={() => void handleSave()}
              >
                <Save size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>保存 (⌘S)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" sx={toolIconSx} onClick={(e) => setMoreEl(e.currentTarget)}>
                <MoreHorizontal size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>更多</TooltipContent>
          </Tooltip>
          <Menu
            open={Boolean(moreEl)}
            anchorEl={moreEl}
            onClose={() => setMoreEl(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{
              paper: {
                sx: {
                  mt: '4px',
                  minWidth: 140,
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '6px',
                },
              },
            }}
          >
            <MenuItem
              onClick={handleReset}
              disabled={!tab.dirty && tab.content === (tab.savedContent ?? '')}
              sx={{ fontSize: 'var(--fs-base)', gap: '8px', color: 'var(--text-secondary)' }}
            >
              <RotateCcw size={ICON_SM} />
              重置
            </MenuItem>
            <MenuItem
              onClick={handleExport}
              sx={{ fontSize: 'var(--fs-base)', gap: '8px', color: 'var(--text-primary)' }}
            >
              <FileOutput size={ICON_SM} />
              导出
            </MenuItem>
            <MenuItem
              onClick={() => void handleDelete()}
              sx={{ fontSize: 'var(--fs-base)', gap: '8px', color: '#ef4444' }}
            >
              <Trash2 size={ICON_SM} />
              删除
            </MenuItem>
          </Menu>
        </Box>
      </Box>

      <Box
        sx={{
          flex: '1 1 0%',
          minHeight: 0,
          overflow: 'hidden',
          backgroundColor: 'var(--bg-panel)',
          '& .cm-editor': { height: '100%' },
        }}
      >
        <CodeViewer
          value={tab.content}
          language="proto"
          readOnly={false}
          wrap={wrap}
          themeMode={prefs.themeMode}
          onChange={(content) => updateProtoTab(tab.id, { content, dirty: true })}
        />
      </Box>
    </Box>
  );
};
