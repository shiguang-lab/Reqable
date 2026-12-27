import { ICON_LG, ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, MoreHorizontal, Save, Send } from 'lucide-react';
import {
  DEFAULT_RAW_HTTP_MESSAGE,
  useAppStore,
  type RestTabState,
} from '../../store/appStore';
import type { RestRequestDefaults } from '../../types/models';
import {
  formatRawHttpMessage,
  parseRawHttpMessage,
  resolveRawRequestUrl,
} from '../../lib/rawHttp';
import { buildCurlFromParts, parseCurl } from '../../lib/curl';
import { ensureBuiltinHeaders } from '../../lib/restHeaders';
import { encodeUtf8Base64 } from '../../lib/utf8Base64';
import { api } from '../../services/api';
import { CodeViewer } from './CodeViewer';
import {
  AuthPane,
  DocsPane,
  RestTimingPane,
  ScriptPane,
  restPersistFields,
} from './RestView';
import { AskableGlyph, GLYPH, SleepingClipboardIcon } from '../atoms/AskableIcons';
import { formatBytes, ProtocolPill, StatusPill } from '../atoms/Badges';
import { expandEnvVars } from '../../store/appStore';
import { mergeHeaderRows, mergeScripts } from '../../lib/collectionInherit';
import { activeWorkspaceEnvVars } from '../../lib/workspaceEnv';
import { resolveRestProxy, toggleFollowDebug } from '../../lib/restProxy';
import { applyParamsToUrl } from '../../store/appStore';
import {
  Button,
  Checkbox,
  HighlightedUrlInput,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';

type RawSubTab = 'request' | 'script' | 'auth' | 'docs' | 'settings';

const SUB_TABS: Array<{ id: RawSubTab; label: string }> = [
  { id: 'request', label: '请求' },
  { id: 'script', label: '脚本' },
  { id: 'auth', label: '授权' },
  { id: 'docs', label: '文档' },
  { id: 'settings', label: '设置' },
];

/** Official Raw settings — no protocol / omitParamEquals. */
const FACTORY_RAW_SETTINGS: Pick<
  RestRequestDefaults,
  'redirectMax' | 'proxyMode' | 'autoSaveHistory' | 'useCookie' | 'askableIdEnabled' | 'sslVerify'
> = {
  redirectMax: 10,
  proxyMode: 'system',
  autoSaveHistory: true,
  useCookie: true,
  askableIdEnabled: true,
  sslVerify: true,
};

const toolIconSx = {
  width: 28,
  height: 28,
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
} as const;

function rawSettingsBaseline(restDefaults?: RestRequestDefaults | null) {
  const d = restDefaults;
  return {
    redirectMax: d?.redirectMax ?? FACTORY_RAW_SETTINGS.redirectMax,
    proxyMode: d?.proxyMode ?? FACTORY_RAW_SETTINGS.proxyMode,
    autoSaveHistory: d?.autoSaveHistory ?? FACTORY_RAW_SETTINGS.autoSaveHistory,
    useCookie: d?.useCookie ?? FACTORY_RAW_SETTINGS.useCookie,
    askableIdEnabled: d?.askableIdEnabled ?? FACTORY_RAW_SETTINGS.askableIdEnabled,
    sslVerify: d?.sslVerify ?? FACTORY_RAW_SETTINGS.sslVerify,
  };
}

export function isRawSettingsDirty(tab: RestTabState, restDefaults?: RestRequestDefaults | null) {
  const b = rawSettingsBaseline(restDefaults);
  return (
    (tab.redirectMax ?? 10) !== b.redirectMax ||
    (tab.proxyMode || 'system') !== b.proxyMode ||
    (tab.autoSaveHistory !== false) !== b.autoSaveHistory ||
    (tab.useCookie !== false) !== b.useCookie ||
    (tab.askableIdEnabled !== false) !== b.askableIdEnabled ||
    (tab.sslVerify !== false) !== b.sslVerify
  );
}

export const RawHttpView: React.FC<{ tab: RestTabState }> = ({ tab }) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const showToast = useAppStore((s) => s.showToast);
  const openCollectionTab = useAppStore((s) => s.openCollectionTab);
  const openSaveApiModal = useAppStore((s) => s.openSaveApiModal);
  const setViewModal = useAppStore((s) => s.setViewModal);
  const prefs = useAppStore((s) => s.prefs);
  const [subTab, setSubTab] = useState<RawSubTab>('request');
  const [respSubTab, setRespSubTab] = useState<'body' | 'headers' | 'timing'>('body');
  const [sending, setSending] = useState(false);
  const [urlEditing, setUrlEditing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const authActive = Boolean(tab.authType && tab.authType !== 'none' && tab.authType !== 'inherit');
  const settingsDirty = isRawSettingsDirty(tab, prefs.restDefaults);
  const followDebug = tab.followDebug === true || tab.proxyMode === 'debug';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleSave = async () => {
    if (tab.collectionFolder && tab.savedRequestId) {
      try {
        const { useWorkspaceStore } = await import('../../store/workspaceStore');
        await useWorkspaceStore.getState().saveRequest({
          id: tab.savedRequestId,
          folder: tab.collectionFolder,
          name: tab.title || '未命名',
          ...restPersistFields(tab),
          body: tab.body || DEFAULT_RAW_HTTP_MESSAGE,
          bodyType: 'raw',
          apiKind: 'raw',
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
      method: tab.method,
      url: tab.url,
      headers: tab.headers,
      body: tab.body || DEFAULT_RAW_HTTP_MESSAGE,
      initialFolder: tab.collectionFolder,
    });
  };

  const handleSend = async () => {
    if (sending) return;
    setSending(true);
    updateRestTab(tab.id, { loading: true });
    try {
      const envVars = activeWorkspaceEnvVars();
      const expand = (s: string) => expandEnvVars(s, envVars);
      const parsed = parseRawHttpMessage(expand(tab.body || DEFAULT_RAW_HTTP_MESSAGE));
      let collectionMeta: Awaited<ReturnType<typeof api.getCollectionMeta>> | null = null;
      if (tab.collectionFolder) {
        try {
          collectionMeta = await api.getCollectionMeta(tab.collectionFolder);
        } catch {
          collectionMeta = null;
        }
      }

      const mergedParams = mergeHeaderRows(collectionMeta?.params, tab.params || []).map((p) => ({
        ...p,
        key: expand(p.key),
        value: expand(p.value || ''),
      }));
      const url = applyParamsToUrl(resolveRawRequestUrl(expand(tab.url || ''), expand(parsed.path)), mergedParams, {
        omitEquals: tab.omitParamEquals !== false,
      });
      const headers = ensureBuiltinHeaders(
        mergeHeaderRows(collectionMeta?.headers, parsed.headers || []),
      )
        .filter((h) => !h.disabled && String(h.key || '').trim())
        .map((h) => ({ key: expand(h.key), value: expand(h.value || '') }));

      let authType = tab.authType || 'inherit';
      let authUser = expand(tab.authUser || '');
      let authPass = expand(tab.authPass || '');
      let authToken = expand(tab.authToken || '');
      let authKey = expand(tab.authKey || '');
      let authValue = expand(tab.authValue || '');
      let authApiKeyIn = tab.authApiKeyIn || 'header';
      if (authType === 'inherit') {
        if (collectionMeta?.authType && collectionMeta.authType !== 'none') {
          authType = collectionMeta.authType;
          authUser = expand(collectionMeta.authUser || '');
          authPass = expand(collectionMeta.authPass || '');
          authToken = expand(collectionMeta.authToken || '');
          authKey = expand(collectionMeta.authKey || '');
          authValue = expand(collectionMeta.authValue || '');
          authApiKeyIn = collectionMeta.authApiKeyIn || 'header';
        } else {
          authType = 'none';
        }
      }

      const upsert = (name: string, value: string) => {
        const i = headers.findIndex((h) => h.key.toLowerCase() === name.toLowerCase());
        if (i >= 0) headers[i] = { key: name, value };
        else headers.push({ key: name, value });
      };
      const hasHeader = (name: string) => {
        const h = headers.find((x) => x.key.toLowerCase() === name.toLowerCase());
        return Boolean(h && String(h.value || '').trim());
      };
      if (authType === 'basic' && authUser) {
        upsert('Authorization', `Basic ${encodeUtf8Base64(`${authUser}:${authPass || ''}`)}`);
      } else if (authType === 'bearer' && authToken) {
        upsert('Authorization', `Bearer ${authToken}`);
      } else if (authType === 'apikey' && authKey && authApiKeyIn !== 'query') {
        upsert(authKey, authValue || '');
      }

      let finalUrl = url;
      if (authType === 'apikey' && authKey && authApiKeyIn === 'query') {
        try {
          const u = new URL(finalUrl);
          u.searchParams.set(authKey, authValue || '');
          finalUrl = u.toString();
        } catch {
          /* ignore */
        }
      }

      if (tab.askableIdEnabled !== false) {
        if (!hasHeader('Askable-Id')) {
          const askId =
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? crypto.randomUUID()
              : `askable-${Date.now().toString(36)}`;
          upsert('Askable-Id', askId);
        }
      }

      const mergedScript = mergeScripts(
        collectionMeta?.scriptEnabled,
        collectionMeta?.script,
        tab.scriptEnabled,
        tab.script,
      );

      const resolvedProxy = resolveRestProxy(
        tab.proxyMode,
        tab.followDebug,
        useAppStore.getState().proxyStatus.running,
      );
      const proxyMode = resolvedProxy.proxyMode;
      const useProxy = resolvedProxy.useProxy;
      const inheritedDigest = (tab.authType || 'inherit') === 'inherit' && authType === 'digest';
      const digestRealm = inheritedDigest ? collectionMeta?.authDigestRealm || '' : tab.authDigestRealm || '';
      const digestAlgorithm = inheritedDigest ? collectionMeta?.authDigestAlgorithm || '' : tab.authDigestAlgorithm || '';
      const digestQop = inheritedDigest ? collectionMeta?.authDigestQop || '' : tab.authDigestQop || '';
      const digestNonce = inheritedDigest ? collectionMeta?.authDigestNonce || '' : tab.authDigestNonce || '';
      const digestOpaque = inheritedDigest ? collectionMeta?.authDigestOpaque || '' : tab.authDigestOpaque || '';

      const version = (parsed.version || '').toUpperCase();
      let protocol = tab.protocol || '自动';
      if (version.includes('HTTP/3')) protocol = 'HTTP/3';
      else if (version.includes('HTTP/2')) protocol = 'HTTP/2';
      else if (version.includes('HTTP/1.1')) protocol = 'HTTP/1.1';
      else if (version.includes('HTTP/1.0')) protocol = 'HTTP/1.1';

      if (authType === 'digest' && authUser) {
        const ai = headers.findIndex((h) => h.key.toLowerCase() === 'authorization');
        if (ai >= 0) headers.splice(ai, 1);
      }

      let liveBody = '';
      const stopSse = api.onEvent('rest:sse', (payload: { id?: string; chunk?: string; done?: boolean }) => {
        if (!payload || payload.id !== tab.id || payload.done) return;
        liveBody += payload.chunk || '';
        updateRestTab(tab.id, {
          loading: true,
          response: {
            statusCode: 0,
            statusText: 'SSE',
            protocol: '',
            durationMs: 0,
            sizeBytes: liveBody.length,
            headers: [],
            bodyText: liveBody,
            bodyHex: '',
            isBinary: false,
            contentType: 'text/event-stream',
          },
        });
      });
      let res: Awaited<ReturnType<typeof api.sendRestHTTP>>;
      try {
        res = await api.sendRestHTTP({
        method: parsed.method,
        url: finalUrl,
        headers,
        body: expand(parsed.body || ''),
        bodyBase64: false,
        useProxy,
        proxyMode,
        streamId: tab.id,
        redirectMax: tab.redirectMax ?? 10,
        useCookie: tab.useCookie !== false,
        protocol,
        sslVerify: tab.sslVerify !== false,
        scriptEnabled: mergedScript.enabled,
        script: mergedScript.script,
        digestUser: authType === 'digest' ? authUser : '',
        digestPass: authType === 'digest' ? authPass : '',
        digestRealm: authType === 'digest' ? digestRealm : '',
        digestAlgorithm: authType === 'digest' ? digestAlgorithm : '',
        digestQop: authType === 'digest' ? digestQop : '',
        digestNonce: authType === 'digest' ? digestNonce : '',
        digestOpaque: authType === 'digest' ? digestOpaque : '',
        });
      } finally {
        stopSse();
      }
      updateRestTab(tab.id, {
        loading: false,
        response: res,
        ...(parsed.method !== tab.method ? { method: parsed.method } : {}),
      });

      if (tab.autoSaveHistory !== false) {
        try {
          const { useWorkspaceStore } = await import('../../store/workspaceStore');
          await useWorkspaceStore.getState().addRestHistory({
            id: '',
            at: Date.now(),
            method: parsed.method,
            url: tab.url,
            headers: parsed.headers,
            body: parsed.body,
            bodyType: 'raw',
            authType: tab.authType,
            authUser: tab.authUser,
            authPass: tab.authPass,
            authToken: tab.authToken,
            authKey: tab.authKey,
            authValue: tab.authValue,
            authApiKeyIn: tab.authApiKeyIn,
            apiKind: 'raw',
            protocol,
            statusCode: res.statusCode,
            response: res,
            statusText: res.statusText,
            durationMs: res.durationMs,
            sizeBytes: res.sizeBytes,
            error: res.error,
            folder: tab.collectionFolder,
            name: tab.title,
          });
        } catch {
          /* optional */
        }
      }
    } catch (err: any) {
      updateRestTab(tab.id, {
        loading: false,
        dirty: tab.dirty,
        response: {
          statusCode: 0,
          statusText: 'Error',
          protocol: '',
          durationMs: 0,
          sizeBytes: 0,
          headers: [],
          bodyText: '',
          bodyHex: '',
          isBinary: false,
          contentType: '',
          error: String(err?.message || err || '发送失败'),
        },
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* Name / breadcrumb + save */}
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
            updateRestTab(tab.id, { title: e.target.value })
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
        <Box sx={{ position: 'relative', flexShrink: 0 }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                sx={{
                  width: 28,
                  height: 28,
                  borderRadius: '4px',
                  color: 'var(--text-secondary)',
                  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                }}
              >
                <MoreHorizontal size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>更多操作</TooltipContent>
          </Tooltip>
          {moreOpen ? (
            <Box
              sx={{
                position: 'absolute',
                top: '100%',
                right: 0,
                zIndex: 30,
                mt: '4px',
                minWidth: 168,
                py: '4px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popup)',
              }}
              onMouseLeave={() => setMoreOpen(false)}
            >
              {(
                [
                  {
                    label: '复制为 cURL',
                    onClick: () => {
                      const parsed = parseRawHttpMessage(tab.body || DEFAULT_RAW_HTTP_MESSAGE);
                      const url = resolveRawRequestUrl(tab.url || '', parsed.path);
                      void navigator.clipboard.writeText(
                        buildCurlFromParts(
                          parsed.method,
                          url,
                          ensureBuiltinHeaders(parsed.headers),
                          parsed.body,
                          'raw',
                        ),
                      );
                      showToast('已复制 cURL');
                    },
                  },
                  {
                    label: '从剪贴板导入 cURL',
                    onClick: async () => {
                      try {
                        const txt = (await api.readClipboardText()).trim();
                        const parsed = parseCurl(txt);
                        if (!parsed) {
                          showToast('剪贴板不是有效的 cURL');
                          return;
                        }
                        let path = '/';
                        try {
                          const u = new URL(parsed.url);
                          path = `${u.pathname || '/'}${u.search || ''}`;
                        } catch {
                          path = parsed.url || '/';
                        }
                        updateRestTab(tab.id, {
                          url: parsed.url,
                          method: parsed.method,
                          body: formatRawHttpMessage({
                            method: parsed.method,
                            path,
                            headers: parsed.headers,
                            body: parsed.body,
                          }),
                          dirty: true,
                        });
                        showToast('已导入 cURL');
                      } catch {
                        showToast('无法读取剪贴板');
                      }
                    },
                  },
                  {
                    label: '生成代码',
                    onClick: () => {
                      const parsed = parseRawHttpMessage(tab.body || DEFAULT_RAW_HTTP_MESSAGE);
                      const url = resolveRawRequestUrl(tab.url || '', parsed.path);
                      setViewModal({
                        kind: 'codegen-rest',
                        method: parsed.method,
                        url,
                        headers: ensureBuiltinHeaders(parsed.headers).filter(
                          (h) => h.key.trim() && !h.disabled,
                        ),
                        body: parsed.body || '',
                      });
                    },
                  },
                ] as const
              ).map((item) => (
                <ButtonBase
                  key={item.label}
                  type="button"
                  onClick={() => {
                    void item.onClick();
                    setMoreOpen(false);
                  }}
                  sx={{
                    display: 'flex',
                    width: '100%',
                    justifyContent: 'flex-start',
                    px: '10px',
                    py: '6px',
                    borderRadius: '4px',
                    fontSize: 'var(--fs-base)',
                    color: 'var(--text-primary)',
                    '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' },
                  }}
                >
                  {item.label}
                </ButtonBase>
              ))}
            </Box>
          ) : null}
        </Box>
      </Box>

      {/* URL + Send — 与 HTTP 发送行同一套对齐 */}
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
            placeholder="请输入 URL"
            embedded
            onEditingChange={setUrlEditing}
            onChange={(e) => updateRestTab(tab.id, { url: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void handleSend();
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
          onClick={() => {
            if (sending || tab.loading) {
              void api.cancelRestHTTP(tab.id);
              return;
            }
            void handleSend();
          }}
          sx={{
            flexShrink: 0,
            minWidth: 96,
            height: 40,
            px: '18px',
            fontSize: 15,
            fontWeight: 600,
            gap: '8px',
          }}
        >
          {sending || tab.loading ? (
            <Loader2 size={ICON_MD} strokeWidth={2.25} className="animate-spin" />
          ) : (
            <Send size={ICON_MD} strokeWidth={2.25} />
          )}
          <Box component="span">{sending || tab.loading ? '停止' : '发送'}</Box>
        </Button>
      </Box>

      {/* Editor / response — follows prefs.splitDirection (bottom status toggle). */}
      <Box sx={{ flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
        <ResizablePanelGroup orientation={prefs.splitDirection}>
          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 220 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', minWidth: 0 }}>
              {/* Tabs flush to pane edge; label inset via tab padding. */}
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
                  const showDot =
                    (item.id === 'auth' && authActive) || (item.id === 'settings' && settingsDirty);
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
                      <Box component="span">{item.label}</Box>
                      {showDot ? (
                        <Box
                          component="span"
                          sx={{
                            ml: '8px',
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            backgroundColor: 'var(--askable-green)',
                            flexShrink: 0,
                          }}
                        />
                      ) : null}
                    </ButtonBase>
                  );
                })}
              </Box>

              <Box sx={{ flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
                {subTab === 'request' && (
                  <Box
                    sx={{
                      display: 'flex',
                      height: '100%',
                      flexDirection: 'column',
                      p: '10px',
                      gap: '8px',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        minHeight: 28,
                        fontSize: 'var(--fs-base)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      请求报文
                    </Box>
                    <Box
                      sx={{
                        flex: '1 1 0%',
                        minHeight: 0,
                        border: '1px solid #3a3a3c',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        backgroundColor: '#1e1e1e',
                      }}
                    >
                      <CodeViewer
                        value={tab.body || DEFAULT_RAW_HTTP_MESSAGE}
                        language="http"
                        readOnly={false}
                        themeMode={prefs.themeMode}
                        onChange={(body) => updateRestTab(tab.id, { body })}
                      />
                    </Box>
                  </Box>
                )}

                {subTab === 'script' && (
                  <ScriptPane
                    tab={tab}
                    themeMode={prefs.themeMode}
                    onChange={(patch) => updateRestTab(tab.id, patch)}
                  />
                )}

                {subTab === 'auth' && (
                  <AuthPane tab={tab} onChange={(patch) => updateRestTab(tab.id, patch)} />
                )}

                {subTab === 'docs' && (
                  <DocsPane
                    value={tab.docs || ''}
                    themeMode={prefs.themeMode}
                    onChange={(docs) => updateRestTab(tab.id, { docs })}
                  />
                )}

                {subTab === 'settings' && (
                  <RawSettingsPane
                    tab={tab}
                    onChange={(patch) => updateRestTab(tab.id, patch)}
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
                  pl: 0,
                  pr: '8px',
                }}
              >
                <Box sx={{ display: 'flex', gap: '4px' }}>
                  {(
                    [
                      ['body', '响应体'],
                      ['headers', `响应头(${tab.response?.headers.length ?? 0})`],
                      ['timing', '性能指标'],
                    ] as const
                  ).map(([id, label]) => {
                    const active = respSubTab === id;
                    return (
                      <ButtonBase
                        key={id}
                        type="button"
                        onClick={() => setRespSubTab(id)}
                        sx={{
                          position: 'relative',
                          height: 40,
                          px: '12px',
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
                        {label}
                      </ButtonBase>
                    );
                  })}
                </Box>
                {tab.response ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <Box
                      component="span"
                      sx={{
                        fontFamily: 'var(--font-mono)',
                        fontVariantNumeric: 'tabular-nums',
                        fontSize: 'var(--fs-sm)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {Math.round(tab.response.durationMs)} ms · {formatBytes(tab.response.sizeBytes)}
                    </Box>
                    <ProtocolPill protocol={tab.response.protocol} />
                    <StatusPill code={tab.response.statusCode} />
                  </Box>
                ) : null}
              </Box>
              <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
                {respSubTab === 'body' ? (
                  !tab.response ? (
                    <Box
                      sx={{
                        display: 'flex',
                        height: '100%',
                        minHeight: 180,
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.75rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <SleepingClipboardIcon size={72} />
                      <Box component="span" sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                        请求尚未开始
                      </Box>
                    </Box>
                  ) : tab.response.error ? (
                    <Box sx={{ p: '1rem', color: 'var(--status-5xx)', fontFamily: 'var(--font-mono)' }}>
                      {tab.response.error}
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', minHeight: 0 }}>
                      {tab.response.scriptError ? (
                        <Box
                          sx={{
                            flexShrink: 0,
                            px: '12px',
                            py: '8px',
                            borderBottom: '1px solid var(--border-subtle)',
                            color: 'var(--status-5xx)',
                            fontSize: 'var(--fs-sm)',
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          脚本错误：{tab.response.scriptError}
                        </Box>
                      ) : null}
                      {(tab.response.scriptLogs || []).length > 0 ? (
                        <Box
                          sx={{
                            flexShrink: 0,
                            px: '12px',
                            py: '8px',
                            borderBottom: '1px solid var(--border-subtle)',
                            color: 'var(--text-secondary)',
                            fontSize: 'var(--fs-sm)',
                            fontFamily: 'var(--font-mono)',
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {(tab.response.scriptLogs || []).map((log, i) => (
                            <div key={`${log.timestampMs}-${i}`}>{log.message}</div>
                          ))}
                        </Box>
                      ) : null}
                      {tab.response.warning ? (
                        <Box
                          sx={{
                            flexShrink: 0,
                            px: '12px',
                            py: '8px',
                            borderBottom: '1px solid var(--border-subtle)',
                            color: 'var(--accent)',
                            fontSize: 'var(--fs-sm)',
                          }}
                        >
                          {tab.response.warning}
                        </Box>
                      ) : null}
                      <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
                        <CodeViewer
                          value={tab.response.isBinary ? tab.response.bodyHex || '' : tab.response.bodyText || ''}
                          language={tab.response.contentType.includes('json') ? 'json' : 'text'}
                          themeMode={prefs.themeMode}
                        />
                      </Box>
                    </Box>
                  )
                ) : respSubTab === 'headers' ? (
                  <Box sx={{ overflowY: 'auto', height: '100%', p: '0.625rem' }}>
                    {(tab.response?.headers ?? []).map((h, i) => (
                      <Box
                        key={i}
                        sx={{
                          display: 'flex',
                          borderBottom: '1px solid var(--border-subtle)',
                          py: '0.25rem',
                          fontSize: 'var(--fs-base)',
                        }}
                      >
                        <Box
                          component="span"
                          sx={{
                            fontFamily: 'var(--font-mono)',
                            fontVariantNumeric: 'tabular-nums',
                            width: '180px',
                            color: 'var(--syn-key)',
                          }}
                        >
                          {h.key}
                        </Box>
                        <Box
                          component="span"
                          sx={{
                            fontFamily: 'var(--font-mono)',
                            fontVariantNumeric: 'tabular-nums',
                            userSelect: 'text',
                            flex: '1 1 0%',
                            wordBreak: 'break-all',
                          }}
                        >
                          {h.value}
                        </Box>
                      </Box>
                    ))}
                  </Box>
                ) : (
                  <RestTimingPane response={tab.response} />
                )}
              </Box>
            </Box>
          </ResizablePanel>
        </ResizablePanelGroup>
      </Box>
    </Box>
  );
};

/** Shared by HTTP (Raw) and WebSocket — redirect/proxy/cookie/ssl, no protocol. */
export const RawSettingsPane: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
  settingsDirty: boolean;
}> = ({ tab, onChange, settingsDirty }) => {
  const redirects = useMemo(() => Array.from({ length: 11 }, (_, i) => i), []);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const showToast = useAppStore((s) => s.showToast);
  const restDefaults = useAppStore((s) => s.prefs.restDefaults);

  const applyBaseline = () => {
    const b = rawSettingsBaseline(restDefaults);
    onChange({
      redirectMax: b.redirectMax,
      proxyMode: b.proxyMode,
      autoSaveHistory: b.autoSaveHistory,
      useCookie: b.useCookie,
      askableIdEnabled: b.askableIdEnabled,
      sslVerify: b.sslVerify,
    });
    showToast(restDefaults ? '已恢复为全局默认' : '已恢复为出厂默认');
  };

  const setAsGlobal = () => {
    const next: RestRequestDefaults = {
      protocol: restDefaults?.protocol || '自动',
      redirectMax: tab.redirectMax ?? 10,
      proxyMode: tab.proxyMode || 'system',
      autoSaveHistory: tab.autoSaveHistory !== false,
      useCookie: tab.useCookie !== false,
      askableIdEnabled: tab.askableIdEnabled !== false,
      sslVerify: tab.sslVerify !== false,
      omitParamEquals: restDefaults?.omitParamEquals !== false,
    };
    void updatePrefs({ restDefaults: next });
    showToast('已设为全局默认，新建请求将沿用');
  };

  return (
    <Box
      sx={{
        height: '100%',
        overflowY: 'auto',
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
                {/* Glyph e867 draws smaller in the em-box than the reset ring — bump for optical match. */}
                <AskableGlyph code={GLYPH.SETTINGS_SET_GLOBAL} size={ICON_LG} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>设为全局</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      <SettingBlock title="重定向" desc="最大重定向次数。">
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {redirects.map((n) => {
            const active = (tab.redirectMax ?? 10) === n;
            return (
              <ButtonBase
                key={n}
                type="button"
                onClick={() => onChange({ redirectMax: n })}
                sx={{
                  width: 32,
                  height: 28,
                  borderRadius: '4px',
                  border: '1px solid #464648',
                  backgroundColor: active ? '#3a3a3c' : 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: 'var(--fs-sm)',
                }}
              >
                {n}
              </ButtonBase>
            );
          })}
        </Box>
      </SettingBlock>

      <SettingBlock title="代理" desc="发送请求时使用的代理。">
        <Select
          value={tab.proxyMode || 'system'}
          onValueChange={(proxyMode) =>
            onChange({
              proxyMode: proxyMode as RestTabState['proxyMode'],
              followDebug: proxyMode === 'debug',
            })
          }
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

      <SettingBlock title="使用Cookie">
        <SettingCheckRow checked={tab.useCookie !== false} onCheckedChange={(v) => onChange({ useCookie: v })}>
          自动保存响应Cookie到Cookie Jar，同样的也会在请求头中自动导入相关的Cookie。
        </SettingCheckRow>
      </SettingBlock>

      <SettingBlock title="Askable ID">
        <SettingCheckRow
          checked={tab.askableIdEnabled !== false}
          onCheckedChange={(v) => onChange({ askableIdEnabled: v })}
        >
          在每个请求的头部自动加入Askable-Id字段，用于区分每个到达服务器的请求，方便开发者调试。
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
    </Box>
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
