import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AskableGlyph, GLYPH, SearchIcon } from '../atoms/AskableIcons';
import { useAppStore } from '../../store/appStore';
import { downloadText } from '../../store/workspaceStore';
import type { SSLProxyMode, SSLProxyProfile } from '../../types/models';
import {
  SSL_PROFILE_BYPASS_APPLE,
  ensureSSLProxyProfiles,
  exportSSLProxyProfile,
  parseSSLProxyImportPayload,
} from '../../types/models';
import {
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Radio,
  Scrollbar,
  TextInput,
} from '../ui';

const TABLE_GRID = '36px minmax(120px, 1fr) minmax(120px, 1.2fr) minmax(90px, 0.8fr)';

const MenuShortcut: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box component="span" sx={{ ml: 'auto', pl: '16px', fontSize: 'var(--fs-sm)', opacity: 0.55 }}>
    {children}
  </Box>
);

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

function modeLabel(mode: SSLProxyMode): string {
  return mode === 'bypass' ? '绕行模式' : '拦截模式';
}

function domainSummary(profile: SSLProxyProfile): string {
  const rules = (profile.rules || []).map((r) => r.trim()).filter(Boolean);
  if (rules.length === 0) return '—';
  if (rules.length === 1) return rules[0];
  return `${rules.length}项`;
}

function parseRulesText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Official「新建SSL代理 / 编辑SSL代理」. */
export const SSLProxyFormModal: React.FC = () => {
  const form = useAppStore((s) => s.sslProxyForm);
  const close = useAppStore((s) => s.closeSSLProxyForm);
  const config = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const showToast = useAppStore((s) => s.showToast);

  const [name, setName] = useState('未命名');
  const [mode, setMode] = useState<SSLProxyMode>('intercept');
  const [rulesText, setRulesText] = useState('');
  const [hideBypassTraffic, setHideBypassTraffic] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form) return;
    setName(form.draft.name || '未命名');
    setMode(form.draft.mode || 'intercept');
    setRulesText((form.draft.rules || []).join('\n'));
    setHideBypassTraffic(Boolean(form.draft.hideBypassTraffic));
    setSaving(false);
  }, [form]);

  const canSubmit = name.trim().length > 0 && parseRulesText(rulesText).length > 0 && !saving;

  const handleDone = async () => {
    if (!form || !canSubmit) return;
    if (form.draft.locked) {
      close();
      return;
    }
    setSaving(true);
    try {
      const ensured = ensureSSLProxyProfiles(config);
      const nextRule: SSLProxyProfile = {
        ...form.draft,
        id: form.mode === 'edit' && form.draft.id ? form.draft.id : `ssl_${Date.now()}`,
        name: name.trim() || '未命名',
        mode,
        rules: parseRulesText(rulesText),
        hideBypassTraffic,
        locked: false,
      };
      const profiles =
        form.mode === 'edit'
          ? ensured.sslProxyProfiles!.map((p) => (p.id === nextRule.id ? nextRule : p))
          : [...ensured.sslProxyProfiles!, nextRule];
      await saveConfig(
        ensureSSLProxyProfiles({
          ...ensured,
          sslProxyProfiles: profiles,
        })
      );
      close();
      showToast(form.mode === 'edit' ? 'SSL代理已更新' : 'SSL代理已创建');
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
      title={form?.mode === 'edit' ? '编辑SSL代理' : '新建SSL代理'}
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
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '14px', minHeight: 0, height: '100%' }}>
        <Box sx={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
          <Box sx={{ flex: '1 1 0%', minWidth: 0 }}>
            <Box sx={fieldLabelSx}>名称</Box>
            <TextInput
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              sx={fieldInputSx}
            />
          </Box>
          <Box sx={{ flexShrink: 0 }}>
            <Box sx={fieldLabelSx}>
              模式
              <Box component="span" sx={{ color: '#ef4444', ml: '2px' }}>
                *
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Radio
                name="ssl-proxy-mode"
                checked={mode === 'intercept'}
                label="拦截模式"
                onCheckedChange={(v) => v && setMode('intercept')}
              />
              <Radio
                name="ssl-proxy-mode"
                checked={mode === 'bypass'}
                label="绕行模式"
                onCheckedChange={(v) => v && setMode('bypass')}
              />
            </Box>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: '6px',
            }}
          >
            <Box sx={{ ...fieldLabelSx, mb: 0 }}>
              规则
              <Box component="span" sx={{ color: '#ef4444', ml: '2px' }}>
                *
              </Box>
            </Box>
            <Box
              component="label"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
              }}
            >
              <Checkbox
                checked={hideBypassTraffic}
                onCheckedChange={(v) => setHideBypassTraffic(Boolean(v))}
              />
              不显示绕行流量
            </Box>
          </Box>
          <Box
            sx={{
              flex: '1 1 0%',
              minHeight: 220,
              display: 'flex',
              borderRadius: '4px',
              border: '1px solid #464648',
              backgroundColor: '#1e1e20',
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{
                flexShrink: 0,
                width: 36,
                py: '8px',
                backgroundColor: '#252527',
                borderRight: '1px solid #3a3a3c',
                color: 'var(--text-muted)',
                fontSize: 'var(--fs-sm)',
                fontFamily: 'var(--font-mono)',
                textAlign: 'right',
                pr: '8px',
                lineHeight: '20px',
                userSelect: 'none',
              }}
            >
              {(rulesText.split(/\n/).length || 1) > 0
                ? Array.from({ length: Math.max(1, rulesText.split(/\n/).length) }, (_, i) => (
                    <Box key={i}>{i + 1}</Box>
                  ))
                : null}
            </Box>
            <Box
              component="textarea"
              value={rulesText}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRulesText(e.target.value)}
              placeholder="每行一个域名，支持通配符 * 和 ?"
              spellCheck={false}
              sx={{
                flex: '1 1 0%',
                minWidth: 0,
                m: 0,
                p: '8px 10px',
                border: 'none',
                resize: 'none',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-base)',
                lineHeight: '20px',
                outline: 'none',
              }}
            />
          </Box>
        </Box>
      </Box>
    </AskableModal>
  );
};

/** Official「SSL代理」manager list. */
export const SSLProxyManagerModal: React.FC = () => {
  const open = useAppStore((s) => s.sslProxyManagerOpen);
  const close = useAppStore((s) => s.closeSSLProxyManager);
  const formOpen = useAppStore((s) => Boolean(s.sslProxyForm));
  const rawConfig = useAppStore((s) => s.interceptionConfig);
  const saveConfig = useAppStore((s) => s.saveInterceptionConfig);
  const search = useAppStore((s) => s.sslProxySearch);
  const setSearch = useAppStore((s) => s.setSSLProxySearch);
  const openCreate = useAppStore((s) => s.openSSLProxyCreate);
  const openEdit = useAppStore((s) => s.openSSLProxyEdit);
  const showToast = useAppStore((s) => s.showToast);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const config = useMemo(() => ensureSSLProxyProfiles(rawConfig), [rawConfig]);
  const profiles = config.sslProxyProfiles || [];
  const activeId = config.sslProxyActiveId || '';

  useEffect(() => {
    if (!open) setSelectedId(null);
  }, [open]);

  const q = search.trim().toLowerCase();
  const visible = profiles.filter((p) => {
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      modeLabel(p.mode).includes(q) ||
      (p.rules || []).some((r) => r.toLowerCase().includes(q))
    );
  });

  const setActive = async (id: string) => {
    await saveConfig(ensureSSLProxyProfiles({ ...config, sslProxyActiveId: id }));
  };

  const handleDelete = async (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target || target.locked) return;
    const next = profiles.filter((p) => p.id !== id);
    let nextActive = activeId;
    if (nextActive === id) nextActive = SSL_PROFILE_BYPASS_APPLE;
    await saveConfig(
      ensureSSLProxyProfiles({
        ...config,
        sslProxyProfiles: next,
        sslProxyActiveId: nextActive,
      })
    );
    if (selectedId === id) setSelectedId(null);
    showToast('已删除 SSL 代理');
  };

  const handleDuplicate = async (profile: SSLProxyProfile) => {
    const copy: SSLProxyProfile = {
      id: `ssl_${Date.now()}`,
      name: `${profile.name || '未命名'} 副本`,
      mode: profile.mode === 'bypass' ? 'bypass' : 'intercept',
      rules: [...(profile.rules || [])],
      hideBypassTraffic: Boolean(profile.hideBypassTraffic),
      locked: false,
    };
    const idx = profiles.findIndex((p) => p.id === profile.id);
    const next = [...profiles];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, copy);
    await saveConfig(ensureSSLProxyProfiles({ ...config, sslProxyProfiles: next }));
    showToast('已复制新建 SSL 代理');
  };

  const handleMove = async (profile: SSLProxyProfile, delta: -1 | 1) => {
    const idx = profiles.findIndex((p) => p.id === profile.id);
    if (idx < 0) return;
    const to = idx + delta;
    if (to < 0 || to >= profiles.length) return;
    const next = [...profiles];
    const [row] = next.splice(idx, 1);
    next.splice(to, 0, row);
    await saveConfig(ensureSSLProxyProfiles({ ...config, sslProxyProfiles: next }));
    setSelectedId(profile.id);
  };

  const handleExport = (profile: SSLProxyProfile) => {
    downloadText(
      JSON.stringify(exportSSLProxyProfile(profile), null, 2),
      `${(profile.name || 'ssl-proxy').replace(/[\\/:*?"<>|]/g, '_')}.json`,
      'application/json'
    );
    showToast('已导出 SSL 代理');
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const chunks: SSLProxyProfile[] = [];
      for (const file of files) {
        chunks.push(...parseSSLProxyImportPayload(JSON.parse(await file.text())));
      }
      if (chunks.length === 0) {
        showToast('未识别到有效的 SSL 代理');
        return;
      }
      // Re-stamp ids so multi-file batches stay unique.
      const stamp = Date.now();
      const imported = chunks.map((p, i) => ({ ...p, id: `ssl_${stamp}_${i}`, locked: false }));
      await saveConfig(
        ensureSSLProxyProfiles({
          ...config,
          sslProxyProfiles: [...profiles, ...imported],
        })
      );
      setSelectedId(imported[imported.length - 1].id);
      showToast(`已导入 ${imported.length} 条 SSL 代理`);
    } catch (err: unknown) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Bind official list shortcuts while manager is focused (not when edit form is open).
  useEffect(() => {
    if (!open || formOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
      if (typing) return;

      const mod = e.metaKey || e.ctrlKey;
      const selected = selectedId ? profiles.find((p) => p.id === selectedId) : undefined;
      const idx = selected ? profiles.findIndex((p) => p.id === selected.id) : -1;

      if (mod && !e.shiftKey && !e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        openCreate();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === 'd' || e.key === 'D') && selected) {
        e.preventDefault();
        void handleDuplicate(selected);
        return;
      }
      if (!mod && !e.shiftKey && !e.altKey && e.key === ' ' && selected) {
        e.preventDefault();
        void setActive(selected.id);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key === 'Enter' && selected && !selected.locked) {
        e.preventDefault();
        openEdit(selected.id);
        return;
      }
      if (
        mod &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === 'Backspace' || e.key === 'Delete') &&
        selected &&
        !selected.locked
      ) {
        e.preventDefault();
        void handleDelete(selected.id);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key === 'ArrowUp' && selected && idx > 0) {
        e.preventDefault();
        void handleMove(selected, -1);
        return;
      }
      if (
        mod &&
        !e.shiftKey &&
        !e.altKey &&
        e.key === 'ArrowDown' &&
        selected &&
        idx >= 0 &&
        idx < profiles.length - 1
      ) {
        e.preventDefault();
        void handleMove(selected, 1);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        importInputRef.current?.click();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === 'e' || e.key === 'E') && selected) {
        e.preventDefault();
        handleExport(selected);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // Handlers close over latest profiles/selection; rebind when list state changes.
  }, [open, formOpen, selectedId, profiles, config, openCreate, openEdit]);

  return (
    <>
      <AskableModal
        open={open}
        onOpenChange={(o) => !o && close()}
        title="SSL代理"
        width={760}
        height={560}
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
              onClick={() => openCreate()}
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
              py: '8px',
            }}
          >
            <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
              配置SSL流量的拦截策略
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {searchOpen ? (
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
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
                      flex: '1 1 0%',
                      minWidth: 0,
                      height: '100%',
                      m: 0,
                      p: 0,
                      border: 'none !important',
                      backgroundColor: 'transparent',
                      fontSize: 'var(--fs-base)',
                      color: 'var(--text-primary)',
                      outline: 'none',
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
              <Box>域名</Box>
              <Box>模式</Box>
            </Box>
            <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
              <Box
                sx={{
                  minHeight: '100%',
                  backgroundImage:
                    'repeating-linear-gradient(to bottom, #2B2B2B 0px, #2B2B2B 32px, #262628 32px, #262628 64px)',
                  backgroundAttachment: 'local',
                }}
              >
                {visible.map((p) => {
                  const active = activeId === p.id;
                  const index = profiles.findIndex((x) => x.id === p.id);
                  const canMoveUp = index > 0;
                  const canMoveDown = index >= 0 && index < profiles.length - 1;
                  return (
                    <ContextMenu
                      key={p.id}
                      onOpenChange={(menuOpen) =>
                        setSelectedId((prev) => (menuOpen ? p.id : prev === p.id ? null : prev))
                      }
                    >
                      <ContextMenuTrigger asChild>
                        <Box
                          onDoubleClick={() => {
                            if (!p.locked) openEdit(p.id);
                          }}
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: TABLE_GRID,
                            alignItems: 'center',
                            height: 32,
                            boxSizing: 'border-box',
                            px: '8px',
                            cursor: 'pointer',
                            '&:hover': {
                              backgroundColor: 'var(--bg-hover)',
                            },
                            '&[data-state="open"]': {
                              boxShadow: 'inset 0 0 0 1.5px var(--accent)',
                            },
                          }}
                        >
                          <Box onClick={(e) => e.stopPropagation()} sx={{ ml: '-5px' }}>
                            <Radio
                              name="ssl-proxy-active"
                              checked={active}
                              aria-label={`启用 ${p.name}`}
                              onCheckedChange={(v) => {
                                if (v) void setActive(p.id);
                              }}
                            />
                          </Box>
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              overflow: 'hidden',
                              pr: '8px',
                              color: 'var(--text-primary)',
                              fontSize: 'var(--fs-base)',
                            }}
                          >
                            <Box
                              component="span"
                              sx={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {p.name}
                            </Box>
                            {p.locked ? (
                              <Box component="span" sx={{ flexShrink: 0, opacity: 0.7, display: 'inline-flex' }}>
                                <AskableGlyph code={GLYPH.LOCK_FIXED} size={ICON_SM} />
                              </Box>
                            ) : null}
                          </Box>
                          <Box
                            sx={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontFamily: 'var(--font-mono)',
                              fontSize: 'var(--fs-sm)',
                              color: 'var(--text-primary)',
                              pr: '8px',
                            }}
                            title={(p.rules || []).join('\n')}
                          >
                            {domainSummary(p)}
                          </Box>
                          <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
                            {modeLabel(p.mode)}
                          </Box>
                        </Box>
                      </ContextMenuTrigger>
                      <ContextMenuContent sx={{ width: '196px' }}>
                        <ContextMenuItem onSelect={() => openCreate()}>
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            新建
                          </Box>
                          <MenuShortcut>⌘N</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuItem onSelect={() => void handleDuplicate(p)}>
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            复制新建
                          </Box>
                          <MenuShortcut>⌘D</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          onSelect={() => {
                            // Official label is always「启用/禁用」; radio list → activate this profile.
                            void setActive(p.id);
                          }}
                        >
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            启用/禁用
                          </Box>
                          <MenuShortcut>Space</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem disabled={p.locked} onSelect={() => openEdit(p.id)}>
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            编辑
                          </Box>
                          <MenuShortcut>⌘↵</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuItem
                          disabled={p.locked}
                          onSelect={() => void handleDelete(p.id)}
                        >
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            删除
                          </Box>
                          <MenuShortcut>⌘⌫</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          disabled={!canMoveUp}
                          onSelect={() => void handleMove(p, -1)}
                        >
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            上移
                          </Box>
                          <MenuShortcut>⌘↑</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuItem
                          disabled={!canMoveDown}
                          onSelect={() => void handleMove(p, 1)}
                        >
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            下移
                          </Box>
                          <MenuShortcut>⌘↓</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => importInputRef.current?.click()}>
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            导入
                          </Box>
                          <MenuShortcut>⌘I</MenuShortcut>
                        </ContextMenuItem>
                        <ContextMenuItem onSelect={() => handleExport(p)}>
                          <Box component="span" sx={{ flex: '1 1 0%' }}>
                            导出
                          </Box>
                          <MenuShortcut>⌘E</MenuShortcut>
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  );
                })}
              </Box>
            </Scrollbar>
          </Box>
        </Box>
      </AskableModal>
      <SSLProxyFormModal />
    </>
  );
};
