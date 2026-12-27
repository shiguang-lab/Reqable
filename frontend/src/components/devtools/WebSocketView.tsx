import { ICON_LG, ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Loader2, Plug, Save, Send, Unplug } from 'lucide-react';
import {
  applyParamsToUrl,
  useAppStore,
  type RestTabState,
} from '../../store/appStore';
import type { RestRequestDefaults } from '../../types/models';
import {
  countHiddenBuiltins,
  countRestHeaders,
  ensureBuiltinHeaders,
  isForceEnabledBuiltin,
  textToHeaders,
  headersToText,
} from '../../lib/restHeaders';
import { CodeViewer } from './CodeViewer';
import {
  DocsPane,
  KeyValueEditor,
  orderHeadersForEditor,
  restPersistFields,
  textToParamRows,
} from './RestView';
import { api } from '../../services/api';
import { AskableGlyph, GLYPH, SleepingClipboardIcon } from '../atoms/AskableIcons';
import { expandEnvVars } from '../../store/appStore';
import { mergeHeaderRows } from '../../lib/collectionInherit';
import { activeWorkspaceEnvVars } from '../../lib/workspaceEnv';
import { toggleFollowDebug } from '../../lib/restProxy';
import { applyCollectionAuth } from '../../lib/collectionAuth';
import {
  Button,
  Checkbox,
  HighlightedUrlInput,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';

type WsSubTab = 'send' | 'params' | 'headers' | 'docs' | 'settings';

type WsMsg = {
  id: string;
  dir: 'in' | 'out' | 'sys';
  text: string;
  at: number;
};

const SUB_TABS: Array<{ id: WsSubTab; label: string }> = [
  { id: 'send', label: '发送' },
  { id: 'params', label: '参数' },
  { id: 'headers', label: '请求头' },
  { id: 'docs', label: '文档' },
  { id: 'settings', label: '设置' },
];

const toolIconSx = {
  width: 28,
  height: 28,
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
} as const;

/** Official WebSocket settings — Ping / proxy / autosave / SSL / omit `=`. */
const WS_PING_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '关闭' },
  { value: 5, label: '5秒' },
  { value: 10, label: '10秒' },
  { value: 15, label: '15秒' },
  { value: 30, label: '30秒' },
  { value: 60, label: '60秒' },
  { value: 120, label: '120秒' },
];

const FACTORY_WS_SETTINGS = {
  wsPingIntervalSec: 30,
  proxyMode: 'none' as RestTabState['proxyMode'],
  autoSaveHistory: true,
  sslVerify: true,
  omitParamEquals: true,
};

function wsSettingsBaseline(restDefaults?: RestRequestDefaults | null) {
  const d = restDefaults;
  return {
    wsPingIntervalSec: FACTORY_WS_SETTINGS.wsPingIntervalSec,
    proxyMode: d?.proxyMode ?? FACTORY_WS_SETTINGS.proxyMode,
    autoSaveHistory: d?.autoSaveHistory ?? FACTORY_WS_SETTINGS.autoSaveHistory,
    sslVerify: d?.sslVerify ?? FACTORY_WS_SETTINGS.sslVerify,
    omitParamEquals: d?.omitParamEquals ?? FACTORY_WS_SETTINGS.omitParamEquals,
  };
}

function isWsSettingsDirty(tab: RestTabState, restDefaults?: RestRequestDefaults | null) {
  const b = wsSettingsBaseline(restDefaults);
  return (
    (tab.wsPingIntervalSec ?? 30) !== b.wsPingIntervalSec ||
    (tab.proxyMode || 'none') !== b.proxyMode ||
    (tab.autoSaveHistory !== false) !== b.autoSaveHistory ||
    (tab.sslVerify !== false) !== b.sslVerify ||
    (tab.omitParamEquals !== false) !== b.omitParamEquals
  );
}

function resolveWsUrl(raw: string, params: RestTabState['params'], omitEquals: boolean): string {
  const withParams = applyParamsToUrl(raw || '', params || [], { omitEquals });
  const trimmed = withParams.trim();
  if (!trimmed) return '';
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  if (/^https:\/\//i.test(trimmed)) return `wss://${trimmed.slice('https://'.length)}`;
  if (/^http:\/\//i.test(trimmed)) return `ws://${trimmed.slice('http://'.length)}`;
  return trimmed.includes('://') ? trimmed : `wss://${trimmed}`;
}

export const WebSocketView: React.FC<{ tab: RestTabState }> = ({ tab }) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const showToast = useAppStore((s) => s.showToast);
  const openCollectionTab = useAppStore((s) => s.openCollectionTab);
  const prefs = useAppStore((s) => s.prefs);
  const openSaveApiModal = useAppStore((s) => s.openSaveApiModal);
  const [subTab, setSubTab] = useState<WsSubTab>('send');
  const [urlEditing, setUrlEditing] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const messages = tab.wsMessages || [];
  const followDebug = tab.followDebug === true || tab.proxyMode === 'debug';
  const settingsDirty = isWsSettingsDirty(tab, prefs.restDefaults);

  const params = tab.params?.length ? tab.params : [{ key: '', value: '' }];
  const headerRows = useMemo(
    () => orderHeadersForEditor(ensureBuiltinHeaders(tab.headers)),
    [tab.headers],
  );
  const headerCount = countRestHeaders(headerRows);
  const hiddenBuiltinCount = countHiddenBuiltins(headerRows);
  const hideBuiltins = Boolean(tab.hideDisabledHeaders);

  /** Text / JSON / Binary(raw) — maps onto RestBodyType without a new enum value. */
  const dataType = tab.bodyType === 'json' ? 'json' : tab.bodyType === 'raw' ? 'binary' : 'text';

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

  const pushMsg = (dir: WsMsg['dir'], text: string) => {
    const next: WsMsg = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dir,
      text,
      at: Date.now(),
    };
    const prev = useAppStore.getState().tabs.find((t) => t.id === tab.id);
    const list =
      prev && prev.kind === 'rest' && Array.isArray(prev.wsMessages) ? prev.wsMessages : [];
    updateRestTab(tab.id, { wsMessages: [...list, next].slice(-2000) });
  };

  const handleSave = async () => {
    if (tab.collectionFolder && tab.savedRequestId) {
      try {
        const { useWorkspaceStore } = await import('../../store/workspaceStore');
        await useWorkspaceStore.getState().saveRequest({
          id: tab.savedRequestId,
          folder: tab.collectionFolder,
          name: tab.title || '未命名',
          ...restPersistFields(tab),
          method: 'GET',
          apiKind: 'websocket',
        });
        updateRestTab(tab.id, { dirty: false });
      } catch (err) {
        showToast(String((err as Error)?.message || err || '保存失败'), { variant: 'error' });
      }
      return;
    }
    let defaultName = tab.title?.trim() || '';
    if (!defaultName) {
      try {
        defaultName = new URL(tab.url).host || '未命名';
      } catch {
        defaultName = '未命名';
      }
    }
    openSaveApiModal({
      restTabId: tab.id,
      defaultName,
      method: 'GET',
      url: tab.url,
      headers: tab.headers,
      body: tab.body,
      initialFolder: tab.collectionFolder,
    });
  };

  const syncParams = (next: typeof params) => {
    const rows = next.length ? next : [{ key: '', value: '' }];
    updateRestTab(tab.id, {
      params: rows,
      url: applyParamsToUrl(tab.url, rows, { omitEquals: tab.omitParamEquals !== false }),
      dirty: true,
    });
  };

  useEffect(() => {
    let alive = true;
    void api.wsState(tab.id).then((st) => {
      if (!alive) return;
      if (st.state === 'open') {
        setConnected(true);
        setConnecting(false);
      }
    });
    const offState = api.onEvent('ws:state', (payload: any) => {
      if (!payload || payload.tabId !== tab.id) return;
      if (payload.state === 'connecting') {
        setConnecting(true);
        setConnected(false);
      } else if (payload.state === 'open') {
        setConnecting(false);
        setConnected(true);
        pushMsg('sys', '连接成功');
      } else if (payload.state === 'closed') {
        setConnecting(false);
        setConnected(false);
        pushMsg('sys', payload.error ? `连接关闭: ${payload.error}` : '连接关闭');
      }
    });
    const offMsg = api.onEvent('ws:message', (payload: any) => {
      if (!payload || payload.tabId !== tab.id) return;
      const dir = (payload.dir || 'in') as WsMsg['dir'];
      const text =
        payload.isBinary && payload.text
          ? `[binary hex] ${payload.text}`
          : String(payload.text ?? '');
      // outbound echoes are already pushed by sendPayload when ok; still accept backend out events
      if (dir === 'out') {
        // avoid duplicate if we already pushed locally — keep backend as source of truth for in/sys
        return;
      }
      pushMsg(dir, text);
    });
    return () => {
      alive = false;
      offState();
      offMsg();
      // Keep Go-side connection alive across tab switches; only UI unmounts.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  const disconnect = async () => {
    setConnecting(false);
    await api.disconnectWS(tab.id);
    setConnected(false);
  };

  const connect = async () => {
    if (connecting || connected) {
      await disconnect();
      return;
    }
    const envVars = activeWorkspaceEnvVars();
    const expand = (s: string) => expandEnvVars(s, envVars);
    let collectionHeaders: typeof tab.headers = [];
    let collectionParams: typeof tab.params = [];
    let collectionMeta: Awaited<ReturnType<typeof api.getCollectionMeta>> | null = null;
    if (tab.collectionFolder) {
      try {
        collectionMeta = await api.getCollectionMeta(tab.collectionFolder);
        collectionHeaders = collectionMeta?.headers || [];
        collectionParams = collectionMeta?.params || [];
      } catch {
        /* ignore */
      }
    }
    const mergedParams = mergeHeaderRows(collectionParams, tab.params || []).map((p) => ({
      ...p,
      key: expand(p.key),
      value: expand(p.value || ''),
    }));
    const url = resolveWsUrl(
      expand(tab.url),
      mergedParams,
      tab.omitParamEquals !== false,
    );
    if (!url) {
      showToast('请输入 WebSocket URL', { variant: 'error' });
      return;
    }
    const headers = applyCollectionAuth(
      mergeHeaderRows(collectionHeaders, tab.headers || [])
        .filter((h) => !h.disabled && String(h.key || '').trim())
        .map((h) => ({ key: expand(h.key), value: expand(h.value || ''), disabled: false })),
      tab,
      collectionMeta,
      expand,
    );

    setConnecting(true);
    pushMsg('sys', `正在连接 ${url}`);
    const proxyMode = tab.proxyMode || 'none';
    const res = await api.connectWS({
      tabId: tab.id,
      url,
      headers,
      proxyMode: followDebug ? 'debug' : proxyMode,
      sslVerify: tab.sslVerify !== false,
      pingIntervalSec: tab.wsPingIntervalSec ?? 30,
      followDebug,
      askableIdEnabled: tab.askableIdEnabled !== false,
    });
    if (!res.ok) {
      setConnecting(false);
      setConnected(false);
      showToast(res.error || '连接失败', { variant: 'error' });
      pushMsg('sys', res.error || '连接失败');
    }
  };

  const sendPayload = async () => {
    if (!connected) {
      showToast('请先连接 WebSocket', { variant: 'error' });
      return;
    }
    const payload = tab.body || '';
    if (dataType === 'binary') {
      const hex = payload.replace(/\s+/g, '');
      if (!/^[0-9a-fA-F]*$/.test(hex) || (hex.length > 0 && hex.length % 2)) {
        showToast('Binary 需为偶数位十六进制', { variant: 'error' });
        return;
      }
    }
    const res = await api.sendWS({
      tabId: tab.id,
      dataType,
      payload,
    });
    if (!res.ok) {
      showToast(res.error || '发送失败', { variant: 'error' });
      return;
    }
    pushMsg('out', dataType === 'binary' ? `[binary hex] ${payload}` : payload);
    if (tab.autoSaveHistory !== false) {
      try {
        const { useWorkspaceStore } = await import('../../store/workspaceStore');
        await useWorkspaceStore.getState().addRestHistory({
          id: '',
          at: Date.now(),
          method: 'WS',
          url: tab.url,
          headers: tab.headers,
          body: tab.body,
          bodyType: tab.bodyType,
          params: tab.params,
          apiKind: 'websocket',
          folder: tab.collectionFolder,
          name: tab.title,
        });
      } catch {
        /* optional */
      }
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* Name / breadcrumb + save — same chrome as HTTP / Raw */}
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          gap: 0,
          minHeight: 36,
          px: '12px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        {tab.collectionFolder ? (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
            <ButtonBase
              type="button"
              onClick={() => void openCollectionTab(tab.collectionFolder!)}
              sx={{
                maxWidth: 180,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                borderRadius: '4px',
                px: 0,
                py: '2px',
                color: 'var(--text-secondary)',
                fontSize: 'var(--fs-base)',
                '&:hover': {
                  color: 'var(--accent)',
                  backgroundColor: 'var(--bg-hover)',
                  textDecoration: 'underline',
                },
              }}
            >
              {tab.collectionFolder}
            </ButtonBase>
            <Box component="span" sx={{ ml: '6px', color: 'var(--text-muted)' }}>
              /
            </Box>
          </Box>
        ) : null}
        <Box
          component="input"
          value={tab.title}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            updateRestTab(tab.id, { title: e.target.value, dirty: true })
          }
          placeholder="未命名"
          sx={{
            flex: '1 1 0%',
            minWidth: 0,
            height: 28,
            // Gap after「/」lives in input padding so the hit-area includes it.
            pl: '6px',
            pr: '8px',
            border: '1px solid transparent',
            borderRadius: '4px',
            background: 'none',
            color: 'var(--text-primary)',
            fontSize: 'var(--fs-base)',
            outline: 'none',
            '&:focus': { borderColor: 'var(--accent)', backgroundColor: '#242426' },
          }}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <ButtonBase
              type="button"
              onClick={() => void handleSave()}
              sx={{
                width: 28,
                height: 28,
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
              }}
            >
              <Save size={ICON_SM} />
            </ButtonBase>
          </TooltipTrigger>
          <TooltipContent>保存 (⌘S)</TooltipContent>
        </Tooltip>
      </Box>

      {/* URL + 跟随调试 + 连接 — 与 HTTP 发送行同一套对齐 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          px: '12px',
          py: '10px',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            flex: '1 1 0%',
            minWidth: 0,
            alignItems: 'stretch',
            height: 40,
            borderRadius: '5px',
            border: '1px solid',
            borderColor: urlEditing ? 'var(--accent)' : '#464648',
            backgroundColor: '#242426',
            overflow: 'visible',
          }}
        >
          <HighlightedUrlInput
            value={tab.url}
            placeholder="输入请求 URL"
            embedded
            onEditingChange={setUrlEditing}
            onChange={(e) => updateRestTab(tab.id, { url: e.target.value, dirty: true })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void connect();
            }}
            trailing={
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      updateRestTab(tab.id, { ...toggleFollowDebug(tab.proxyMode, tab.followDebug), dirty: tab.dirty })
                    }
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      color: followDebug ? 'var(--accent)' : 'var(--text-muted)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    <AskableGlyph code={GLYPH.SIGNAL_LIVE} size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>跟随调试</TooltipContent>
              </Tooltip>
            }
          />
        </Box>
        <Button
          size="lg"
          loading={connecting && !connected}
          onClick={() => void connect()}
          sx={{
            flexShrink: 0,
            minWidth: 96,
            height: 40,
            px: '18px',
            fontSize: 15,
            fontWeight: 600,
            gap: '8px',
            ...(connected
              ? {
                  backgroundColor: '#3a3a3c',
                  '&:hover': { backgroundColor: '#3a3a3c', filter: 'brightness(1.08)' },
                }
              : null),
          }}
        >
          {connecting && !connected ? (
            <Loader2 size={ICON_LG} strokeWidth={2.4} className="animate-spin" />
          ) : connected ? (
            <Unplug size={ICON_LG} strokeWidth={2.4} />
          ) : (
            <Plug size={ICON_LG} strokeWidth={2.4} />
          )}
          <Box component="span">{connecting ? '连接中…' : connected ? '断开' : '连接'}</Box>
        </Button>
      </Box>

      <Box sx={{ flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
        <ResizablePanelGroup orientation={prefs.splitDirection}>
          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 220 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', minWidth: 0 }}>
              <Box
                sx={{
                  display: 'flex',
                  flexShrink: 0,
                  alignItems: 'center',
                  gap: '4px',
                  pl: 0,
                  pr: '8px',
                  minHeight: 40,
                }}
              >
                {SUB_TABS.map((item) => {
                  const active = subTab === item.id;
                  const count = item.id === 'headers' ? headerCount : 0;
                  const showCount = item.id === 'headers' && count > 0;
                  const showDot = item.id === 'settings' && settingsDirty;
                  return (
                    <ButtonBase
                      key={item.id}
                      type="button"
                      onClick={() => setSubTab(item.id)}
                      sx={{
                        position: 'relative',
                        height: 40,
                        px: '12px',
                        flexShrink: 0,
                        gap: '6px',
                        fontSize: 'var(--fs-base)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        backgroundColor: 'transparent',
                        '&:hover': { color: 'var(--text-primary)' },
                        '&::after': active
                          ? {
                              content: '""',
                              position: 'absolute',
                              left: 12,
                              right: 12,
                              bottom: 0,
                              height: 2,
                              backgroundColor: 'var(--accent)',
                            }
                          : undefined,
                      }}
                    >
                      <Box component="span">
                        {item.label}
                        {showCount ? (
                          <Box component="span" sx={{ color: 'var(--accent)', ml: '2px' }}>
                            ({count})
                          </Box>
                        ) : null}
                      </Box>
                      {showDot ? (
                        <Box
                          sx={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            backgroundColor: 'var(--accent)',
                            flexShrink: 0,
                          }}
                        />
                      ) : null}
                    </ButtonBase>
                  );
                })}
              </Box>

              <Box sx={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {subTab === 'send' && (
                  <Box
                    sx={{
                      display: 'flex',
                      flexDirection: 'column',
                      height: '100%',
                      minHeight: 0,
                      p: '10px',
                      gap: '8px',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        minHeight: 28,
                        flexShrink: 0,
                        gap: '8px',
                      }}
                    >
                      <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                        数据类型
                      </Box>
                      <Select
                        value={dataType}
                        onValueChange={(v) =>
                          updateRestTab(tab.id, {
                            bodyType: v === 'json' ? 'json' : v === 'binary' ? 'raw' : 'text',
                            dirty: true,
                          })
                        }
                      >
                        <SelectTrigger sx={{ height: 28, width: 120 }}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text">Text</SelectItem>
                          <SelectItem value="json">JSON</SelectItem>
                          <SelectItem value="binary">Binary</SelectItem>
                        </SelectContent>
                      </Select>
                    </Box>
                    <Box
                      sx={{
                        position: 'relative',
                        flex: '1 1 0%',
                        minHeight: 0,
                        border: '1px solid #3a3a3c',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        backgroundColor: '#1e1e1e',
                      }}
                    >
                      <CodeViewer
                        value={tab.body || ''}
                        onChange={(body) => updateRestTab(tab.id, { body, dirty: true })}
                        language={dataType === 'json' ? 'json' : 'text'}
                        themeMode={prefs.themeMode}
                        readOnly={false}
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            onClick={sendPayload}
                            sx={{
                              position: 'absolute',
                              right: 12,
                              bottom: 12,
                              width: 32,
                              height: 32,
                              borderRadius: '50%',
                              backgroundColor: '#2a2a2c',
                              border: '1px solid #464648',
                              color: '#ffffff',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                              zIndex: 2,
                              '&:hover': { backgroundColor: '#343436', borderColor: 'var(--accent)' },
                            }}
                          >
                            <Send size={ICON_MD} strokeWidth={2.25} />
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent>发送消息</TooltipContent>
                      </Tooltip>
                    </Box>
                  </Box>
                )}

                {subTab === 'params' && (
                  <KeyValueEditor
                    title="参数列表"
                    rows={params}
                    keyPlaceholder="键"
                    valuePlaceholder="值"
                    showSmartFill
                    smartFillKind="params"
                    showEnable
                    allowTextMode
                    editMode={tab.paramEditMode || 'table'}
                    onEditModeChange={(paramEditMode) => updateRestTab(tab.id, { paramEditMode })}
                    parseText={textToParamRows}
                    onChange={syncParams}
                    onClear={() => syncParams([{ key: '', value: '' }])}
                  />
                )}

                {subTab === 'headers' && (
                  <KeyValueEditor
                    title={hideBuiltins ? `请求头列表（已隐藏${hiddenBuiltinCount}项）` : '请求头列表'}
                    rows={headerRows}
                    keyPlaceholder="请求头"
                    valuePlaceholder="值"
                    showEnable
                    showSmartFill
                    smartFillKind="headers"
                    allowTextMode
                    hideInternal={hideBuiltins}
                    lockedInternal
                    editMode={tab.headerEditMode || 'table'}
                    onEditModeChange={(headerEditMode) => updateRestTab(tab.id, { headerEditMode })}
                    parseText={textToHeaders}
                    formatText={headersToText}
                    onChange={(next) =>
                      updateRestTab(tab.id, {
                        headers: ensureBuiltinHeaders(next).map((h) =>
                          isForceEnabledBuiltin(h.key) ? { ...h, disabled: false } : h,
                        ),
                        dirty: true,
                      })
                    }
                    onClear={() => updateRestTab(tab.id, { headers: ensureBuiltinHeaders([]), dirty: true })}
                    toolbarExtra={
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            onClick={() =>
                              updateRestTab(tab.id, {
                                hideDisabledHeaders: !hideBuiltins,
                                dirty: tab.dirty,
                              })
                            }
                            sx={toolIconSx}
                          >
                            {hideBuiltins ? <EyeOff size={ICON_SM} /> : <Eye size={ICON_SM} />}
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent>{hideBuiltins ? '显示内置请求头' : '隐藏内置请求头'}</TooltipContent>
                      </Tooltip>
                    }
                  />
                )}

                {subTab === 'docs' && (
                  <DocsPane
                    value={tab.docs || ''}
                    themeMode={prefs.themeMode}
                    onChange={(docs) => updateRestTab(tab.id, { docs, dirty: true })}
                  />
                )}

                {subTab === 'settings' && (
                  <WsSettingsPane
                    tab={tab}
                    onChange={(patch) => updateRestTab(tab.id, { ...patch, dirty: true })}
                    settingsDirty={settingsDirty}
                  />
                )}
              </Box>
            </Box>
          </ResizablePanel>

          <ResizableHandle orientation={prefs.splitDirection} />

          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 220 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
              <Box
                sx={{
                  display: 'flex',
                  height: 40,
                  flexShrink: 0,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  pl: '12px',
                  pr: '8px',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Box component="span">消息</Box>
                {messages.length > 0 ? (
                  <ButtonBase
                    type="button"
                    onClick={() => updateRestTab(tab.id, { wsMessages: [] })}
                    sx={{
                      px: '8px',
                      height: 28,
                      borderRadius: '4px',
                      fontSize: 'var(--fs-sm)',
                      color: 'var(--text-secondary)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                    }}
                  >
                    清空
                  </ButtonBase>
                ) : null}
              </Box>
              <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
                {messages.length === 0 ? (
                  <Box
                    sx={{
                      display: 'flex',
                      minHeight: '100%',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '12px',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <SleepingClipboardIcon size={72} />
                    <Box sx={{ fontSize: 'var(--fs-base)' }}>暂无消息</Box>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', p: '12px' }}>
                    {messages.map((m) => (
                      <Box
                        key={m.id}
                        sx={{
                          alignSelf: m.dir === 'out' ? 'flex-end' : 'flex-start',
                          maxWidth: '92%',
                          px: '10px',
                          py: '8px',
                          borderRadius: '8px',
                          backgroundColor:
                            m.dir === 'sys' ? 'transparent' : m.dir === 'out' ? '#2f3a2f' : '#2a2a2c',
                          border: m.dir === 'sys' ? 'none' : '1px solid #3a3a3c',
                          color:
                            m.dir === 'sys'
                              ? 'var(--text-muted)'
                              : m.dir === 'out'
                                ? '#c8e6c9'
                                : 'var(--text-primary)',
                          fontSize: m.dir === 'sys' ? 'var(--fs-sm)' : 'var(--fs-base)',
                          fontFamily: m.dir === 'sys' ? 'inherit' : 'var(--font-mono)',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {m.text}
                      </Box>
                    ))}
                  </Box>
                )}
              </Scrollbar>
            </Box>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Box>
    </Box>
  );
};

const WsSettingsPane: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
  settingsDirty: boolean;
}> = ({ tab, onChange, settingsDirty }) => {
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const showToast = useAppStore((s) => s.showToast);
  const restDefaults = useAppStore((s) => s.prefs.restDefaults);
  const ping = tab.wsPingIntervalSec ?? 30;

  const applyBaseline = () => {
    const b = wsSettingsBaseline(restDefaults);
    onChange({
      wsPingIntervalSec: b.wsPingIntervalSec,
      proxyMode: b.proxyMode,
      autoSaveHistory: b.autoSaveHistory,
      sslVerify: b.sslVerify,
      omitParamEquals: b.omitParamEquals,
    });
    showToast(restDefaults ? '已恢复为全局默认' : '已恢复为出厂默认');
  };

  const setAsGlobal = () => {
    const next: RestRequestDefaults = {
      protocol: restDefaults?.protocol || '自动',
      redirectMax: restDefaults?.redirectMax ?? 10,
      proxyMode: tab.proxyMode || 'none',
      autoSaveHistory: tab.autoSaveHistory !== false,
      useCookie: restDefaults?.useCookie !== false,
      askableIdEnabled: restDefaults?.askableIdEnabled !== false,
      sslVerify: tab.sslVerify !== false,
      omitParamEquals: tab.omitParamEquals !== false,
    };
    void updatePrefs({ restDefaults: next });
    showToast('已设为全局默认，新建请求将沿用');
  };

  return (
    <Scrollbar scrollX={false} defer={false} sx={{ height: '100%' }}>
      <Box
        sx={{
          p: '10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', fontWeight: 600 }}>请求设置</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {settingsDirty ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" sx={toolIconSx} onClick={applyBaseline}>
                  <AskableGlyph code={GLYPH.SETTINGS_RESET} size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>恢复默认</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" sx={toolIconSx} onClick={setAsGlobal}>
                <AskableGlyph code={GLYPH.SETTINGS_SET_GLOBAL} size={ICON_LG} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>设为全局</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      <SettingBlock
        title="Ping间隔"
        desc="设置Ping消息的发送间隔，如果Ping消息没有得到对端Pong消息的应答，将会自动断开连接。"
      >
        <Select
          value={String(ping)}
          onValueChange={(v) => onChange({ wsPingIntervalSec: Number(v) })}
        >
          <SelectTrigger sx={{ height: 32, width: 160 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WS_PING_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={String(opt.value)}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingBlock>

      <SettingBlock title="代理">
        <Select
          value={tab.proxyMode || 'none'}
          onValueChange={(proxyMode) => onChange({ proxyMode: proxyMode as RestTabState['proxyMode'] })}
        >
          <SelectTrigger sx={{ height: 32, width: 160 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">不使用</SelectItem>
            <SelectItem value="debug">跟随调试</SelectItem>
            <SelectItem value="system">系统代理</SelectItem>
          </SelectContent>
        </Select>
      </SettingBlock>

      <SettingBlock title="自动保存">
        <SettingCheckRow
          checked={tab.autoSaveHistory !== false}
          onCheckedChange={(v) => onChange({ autoSaveHistory: v })}
        >
          发送请求后是否自动保存到历史记录。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="SSL证书校验">
        <SettingCheckRow
          checked={tab.sslVerify !== false}
          onCheckedChange={(v) => onChange({ sslVerify: v })}
        >
          检查服务器返回的SSL证书是否合法，此选项仅在发送HTTPS请求时有效。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="参数省略等号">
        <SettingCheckRow
          checked={tab.omitParamEquals !== false}
          onCheckedChange={(v) => onChange({ omitParamEquals: v })}
        >
          如果请求参数值为空值，拼接URL时将省略等于号。
        </SettingCheckRow>
      </SettingBlock>
      </Box>
    </Scrollbar>
  );
};

const SettingCheckRow: React.FC<{
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  children: React.ReactNode;
}> = ({ checked, onCheckedChange, children }) => (
  <Box
    component="label"
    sx={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: '8px',
      color: 'var(--text-secondary)',
      fontSize: 'var(--fs-base)',
      lineHeight: 1.5,
      cursor: 'pointer',
    }}
  >
    <Checkbox
      checked={checked}
      onCheckedChange={onCheckedChange}
      sx={{ padding: '1px', marginRight: '-1px', marginTop: '1px', flexShrink: 0 }}
    />
    <Box component="span" sx={{ flex: '1 1 0%', minWidth: 0, pt: '1px' }}>
      {children}
    </Box>
  </Box>
);

const SettingBlock: React.FC<{ title: string; desc?: string; children: React.ReactNode }> = ({
  title,
  desc,
  children,
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
    <Box sx={{ fontSize: 'var(--fs-base)', fontWeight: 650, color: 'var(--text-primary)' }}>{title}</Box>
    {desc ? <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{desc}</Box> : null}
    {children}
  </Box>
);
