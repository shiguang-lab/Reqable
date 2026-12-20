import { ICON_LG, ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  AlertCircle,
  Braces,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Lock,
  Maximize2,
  MinusCircle,
  MoreHorizontal,
  Save,
  Search,
  Send,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { HeaderEntry, RestRequestDefaults, SavedRequest } from '../../types/models';
import {
  applyParamsToUrl,
  DEFAULT_REST_SCRIPT,
  parseQueryParamsFromUrl,
  stripJSONComments,
  useAppStore,
  type RestBodyType,
  type RestReqSubTab,
  type RestTabState,
} from '../../store/appStore';
import {
  bodyToUrlencodeRows,
  countHiddenBuiltins,
  countRestHeaders,
  emptyFormPart,
  ensureBuiltinHeaders,
  headersToText,
  isBuiltinHeaderKey,
  isForceEnabledBuiltin,
  parseFormParts,
  serializeFormParts,
  textToHeaders,
  urlencodeRowsToBody,
  type FormDataPart,
} from '../../lib/restHeaders';
import { smartFillHeaders, smartFillParams, suggestKeys } from '../../lib/smartFill';
import { buildCurlFromParts, parseCurl } from '../../lib/curl';
import { api } from '../../services/api';
import { downloadText, useWorkspaceStore } from '../../store/workspaceStore';
import {
  AskableGlyph,
  GLYPH,
  ScriptImportIcon,
  ScriptResetIcon,
  ScriptTemplateIcon,
  ScriptWrapIcon,
  SleepingClipboardIcon,
  VsCodeIcon,
} from '../atoms/AskableIcons';
import { formatBytes, ProtocolPill, StatusPill } from '../atoms/Badges';
import { toggleFollowDebug } from '../../lib/restProxy';
import {
  Button,
  Checkbox,
  HighlightedUrlInput,
  HttpMethodSelect,
  Input,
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
import { CodeViewer, openSearchPanel } from './CodeViewer';

const TABLE_SCROLLBAR_OPTIONS = {
  scrollbars: {
    autoHide: 'never' as const,
  },
};

const REQ_TABS: Array<{ id: RestReqSubTab; label: string }> = [
  { id: 'params', label: '参数' },
  { id: 'body', label: '请求体' },
  { id: 'headers', label: '请求头' },
  { id: 'script', label: '脚本' },
  { id: 'auth', label: '授权' },
  { id: 'docs', label: '文档' },
  { id: 'settings', label: '设置' },
];

const BODY_TYPES: Array<{ value: RestBodyType; label: string }> = [
  { value: 'none', label: '无' },
  { value: 'json', label: 'JSON' },
  { value: 'text', label: 'Text' },
  { value: 'xml', label: 'XML' },
  { value: 'yaml', label: 'YAML' },
  { value: 'raw', label: 'Raw' },
  { value: 'form-data', label: 'Form-data' },
  { value: 'urlencoded', label: 'Urlencode' },
  { value: 'file', label: '文件' },
];

const AUTH_TYPES = [
  { value: 'inherit', label: '继承' },
  { value: 'none', label: '无' },
  { value: 'basic', label: 'Basic Auth' },
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'apikey', label: 'API Key' },
  { value: 'digest', label: 'Digest Auth' },
];

export const RestView: React.FC<{ tab: RestTabState }> = ({ tab }) => {
  const updateRestTab = useAppStore((s) => s.updateRestTab);
  const sendRestTab = useAppStore((s) => s.sendRestTab);
  const openCollectionTab = useAppStore((s) => s.openCollectionTab);
  const openSaveApiModal = useAppStore((s) => s.openSaveApiModal);
  const showToast = useAppStore((s) => s.showToast);
  const prefs = useAppStore((s) => s.prefs);
  const saveRequest = useWorkspaceStore((s) => s.saveRequest);
  const [respSubTab, setRespSubTab] = useState<'body' | 'headers' | 'timing'>('body');
  const setViewModal = useAppStore((s) => s.setViewModal);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const handleSave = async () => {
    if (tab.collectionFolder && tab.savedRequestId) {
      try {
        await saveRequest({
          id: tab.savedRequestId,
          folder: tab.collectionFolder,
          name: tab.title || '未命名',
          ...restPersistFields(tab),
        });
        updateRestTab(tab.id, { dirty: false });
      } catch (err) {
        showToast(String((err as Error)?.message || err || '保存失败'));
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
      body: tab.body,
      initialFolder: tab.collectionFolder,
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
    // handleSave closes over the latest tab; rebind whenever the request changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const followDebug = tab.followDebug === true || tab.proxyMode === 'debug';
  const [urlEditing, setUrlEditing] = useState(false);
  const reqSubTab = tab.reqSubTab || 'params';
  const params = tab.params?.length ? tab.params : [{ key: '', value: '' }];
  const headerRows = useMemo(
    () => orderHeadersForEditor(ensureBuiltinHeaders(tab.headers)),
    [tab.headers],
  );
  const headerCount = countRestHeaders(headerRows);
  const hiddenBuiltinCount = countHiddenBuiltins(headerRows);
  const hideBuiltins = Boolean(tab.hideDisabledHeaders);
  const bodyHasContent =
    tab.bodyType !== 'none' &&
    (Boolean(tab.body?.trim()) || Boolean(tab.bodyFileName) || tab.bodyType === 'file');
  const settingsTouched =
    (tab.protocol || '自动') !== '自动' ||
    tab.redirectMax !== 10 ||
    (tab.proxyMode || 'system') !== 'system' ||
    tab.autoSaveHistory === false ||
    tab.useCookie === false;

  const syncParams = (next: HeaderEntry[]) => {
    const rows = next.length ? next : [{ key: '', value: '' }];
    updateRestTab(tab.id, {
      params: rows,
      url: applyParamsToUrl(tab.url, rows, { omitEquals: tab.omitParamEquals !== false }),
    });
  };

  const tabDot = (id: RestReqSubTab) => {
    if (id === 'body') return bodyHasContent;
    if (id === 'headers') return headerRows.some((h) => !h.internal && h.key.trim());
    if (id === 'script') return tab.scriptEnabled;
    if (id === 'settings') return settingsTouched;
    if (id === 'docs') return Boolean(tab.docs?.trim());
    if (id === 'auth') return tab.authType !== 'inherit' && tab.authType !== 'none';
    if (id === 'params') return params.some((p) => !p.disabled && p.key.trim());
    return false;
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* Official top: editable name (left) + Save / More (right) */}
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          gap: 0,
          minHeight: 36,
          px: '12px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-panel)',
        }}
      >
        {tab.collectionFolder ? (
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              flexShrink: 0,
              alignItems: 'center',
              color: 'var(--text-secondary)',
              fontSize: 'var(--fs-base)',
              whiteSpace: 'nowrap',
            }}
          >
            <ButtonBase
              type="button"
              onClick={() => void openCollectionTab(tab.collectionFolder!)}
              title={`打开集合：${tab.collectionFolder}`}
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
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateRestTab(tab.id, { title: e.target.value })}
          placeholder="未命名"
          title="请求名称"
          sx={{
            boxSizing: 'border-box',
            flex: '1 1 0%',
            minWidth: 0,
            height: 28,
            // Gap after「/」lives in input padding so the hit-area includes it.
            pl: '6px',
            pr: '8px',
            borderRadius: '4px',
            border: '1px solid transparent',
            background: 'none',
            backgroundColor: 'transparent',
            color: 'var(--text-primary)',
            fontSize: 'var(--fs-base)',
            fontFamily: 'var(--font-sans)',
            outline: 'none',
            boxShadow: 'none',
            appearance: 'none',
            WebkitAppearance: 'none',
            '&:hover:not(:focus)': {
              backgroundColor: 'color-mix(in srgb, var(--bg-hover) 80%, transparent)',
            },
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
                flexShrink: 0,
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
        <Box ref={moreRef} sx={{ position: 'relative', flexShrink: 0 }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={() => setMoreOpen((open) => !open)}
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
            >
              {(
                [
                  {
                    label: '复制为 cURL',
                    onClick: () => {
                      void navigator.clipboard.writeText(
                        buildCurlFromParts(
                          tab.method,
                          tab.url,
                          ensureBuiltinHeaders(tab.headers),
                          tab.body,
                          tab.bodyType
                        )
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
                        const parsedParams = parseQueryParamsFromUrl(parsed.url);
                        const hasBuiltin = parsed.headers.some((h) => isBuiltinHeaderKey(h.key));
                        updateRestTab(tab.id, {
                          method: parsed.method,
                          url: parsed.url,
                          params: parsedParams.length ? parsedParams : [{ key: '', value: '' }],
                          headers: parsed.headers.length
                            ? ensureBuiltinHeaders(parsed.headers)
                            : tab.headers,
                          ...(hasBuiltin ? { hideDisabledHeaders: false } : {}),
                          body: parsed.body,
                          bodyType: parsed.bodyType || tab.bodyType,
                          reqSubTab: parsed.body ? 'body' : 'params',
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
                      const headers = ensureBuiltinHeaders(tab.headers).filter(
                        (h) => h.key.trim() && !h.disabled && (String(h.value || '').trim() || !h.internal)
                      );
                      const skipBody =
                        !tab.body ||
                        tab.bodyType === 'none' ||
                        tab.bodyType === 'file' ||
                        tab.bodyType === 'form-data';
                      setViewModal({
                        kind: 'codegen-rest',
                        method: tab.method,
                        url: tab.url,
                        headers,
                        body: skipBody ? '' : tab.body,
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

      {/* Official address bar — no bottom divider before request tabs */}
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
          <HttpMethodSelect
            allowCustom
            value={tab.method}
            onValueChange={(m) => updateRestTab(tab.id, { method: m })}
            triggerSx={{
              height: '100%',
              width: 96,
              flexShrink: 0,
              border: 'none',
              borderRight: '1px solid #3a3a3c',
              borderRadius: 0,
              backgroundColor: 'transparent',
              boxShadow: 'none',
              '&:hover': { backgroundColor: 'transparent' },
              '&:focus, &.Mui-focused': { boxShadow: 'none', borderColor: 'transparent' },
            }}
          />

          <HighlightedUrlInput
            value={tab.url}
            placeholder="https://httpbin.org/get"
            embedded
            onEditingChange={setUrlEditing}
            onChange={(e) => updateRestTab(tab.id, { url: e.target.value })}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text')?.trim() || '';
              if (!/^curl(?:\.exe)?\b/i.test(text)) return;
              const parsed = parseCurl(text);
              if (!parsed) return;
              e.preventDefault();
              const parsedParams = parseQueryParamsFromUrl(parsed.url);
              const hasBuiltin = parsed.headers.some((h) => isBuiltinHeaderKey(h.key));
              updateRestTab(tab.id, {
                method: parsed.method,
                url: parsed.url,
                params: parsedParams.length ? parsedParams : [{ key: '', value: '' }],
                headers: parsed.headers.length
                  ? ensureBuiltinHeaders(parsed.headers)
                  : tab.headers,
                ...(hasBuiltin ? { hideDisabledHeaders: false } : {}),
                body: parsed.body,
                bodyType: parsed.bodyType || tab.bodyType,
                reqSubTab: parsed.body ? 'body' : 'params',
                dirty: true,
              });
              showToast('已从粘贴导入 cURL');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void sendRestTab(tab.id);
            }}
            trailing={
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => updateRestTab(tab.id, { ...toggleFollowDebug(tab.proxyMode, tab.followDebug), dirty: tab.dirty })}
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
            if (tab.loading) {
              void api.cancelRestHTTP(tab.id);
              return;
            }
            void sendRestTab(tab.id);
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
          {tab.loading ? (
            <Loader2 size={ICON_MD} strokeWidth={2.25} className="animate-spin" />
          ) : (
            <Send size={ICON_MD} strokeWidth={2.25} />
          )}
          <Box component="span">{tab.loading ? '停止' : '发送'}</Box>
        </Button>
      </Box>

      {/* Request editor / response — follows prefs.splitDirection (bottom status toggle). */}
      <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
        <ResizablePanelGroup orientation={prefs.splitDirection}>
          <ResizablePanel defaultSize="50%" minSize={prefs.splitDirection === 'horizontal' ? 260 : 160}>
            <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', minWidth: 0 }}>
              {/* Tabs flush to pane edge; label inset via tab padding (aligns with content). */}
              <Box
                sx={{
                  display: 'flex',
                  flexShrink: 0,
                  alignItems: 'center',
                  gap: '4px',
                  pl: 0,
                  pr: '8px',
                  minHeight: 40,
                  overflowX: 'auto',
                }}
              >
                {REQ_TABS.map((item) => {
                  const active = reqSubTab === item.id;
                  const count = item.id === 'headers' ? headerCount : 0;
                  const showCount = item.id === 'headers' && count > 0;
                  const dot = tabDot(item.id);
                  return (
                    <ButtonBase
                      key={item.id}
                      type="button"
                      onClick={() => updateRestTab(tab.id, { reqSubTab: item.id, dirty: tab.dirty })}
                      sx={{
                        position: 'relative',
                        height: 40,
                        px: '12px',
                        flexShrink: 0,
                        gap: '8px',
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
                      {showCount ? (
                        <Box component="span" sx={{ color: 'var(--askable-green)', fontSize: 'var(--fs-sm)' }}>
                          ({count})
                        </Box>
                      ) : null}
                      {dot ? (
                        <Box
                          component="span"
                          sx={{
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

              <Box sx={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {reqSubTab === 'params' && (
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

                {reqSubTab === 'headers' && (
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
                    expectedContentType={expectedMime(tab.bodyType)}
                    onChange={(next) =>
                      updateRestTab(tab.id, {
                        headers: ensureBuiltinHeaders(next).map((h) =>
                          isForceEnabledBuiltin(h.key) ? { ...h, disabled: false } : h,
                        ),
                      })
                    }
                    onClear={() => updateRestTab(tab.id, { headers: ensureBuiltinHeaders([]) })}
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

                {reqSubTab === 'body' && (
                  <BodyPane
                    tab={tab}
                    themeMode={prefs.themeMode}
                    onChange={(patch) => updateRestTab(tab.id, patch)}
                  />
                )}

                {reqSubTab === 'script' && (
                  <ScriptPane
                    tab={tab}
                    themeMode={prefs.themeMode}
                    onChange={(patch) => updateRestTab(tab.id, patch)}
                  />
                )}

                {reqSubTab === 'auth' && (
                  <AuthPane tab={tab} onChange={(patch) => updateRestTab(tab.id, patch)} />
                )}

                {reqSubTab === 'docs' && (
                  <DocsPane
                    value={tab.docs || ''}
                    themeMode={prefs.themeMode}
                    onChange={(docs) => updateRestTab(tab.id, { docs })}
                  />
                )}

                {reqSubTab === 'settings' && (
                  <SettingsPane tab={tab} onChange={(patch) => updateRestTab(tab.id, patch)} />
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
                {tab.response && (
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
                )}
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
                    <Box
                      sx={{
                        fontFamily: 'var(--font-mono)',
                        fontVariantNumeric: 'tabular-nums',
                        p: '1rem',
                        color: 'var(--status-5xx)',
                      }}
                    >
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
                            maxHeight: 120,
                            overflow: 'auto',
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
                          value={
                            tab.response.isBinary
                              ? tab.response.bodyHex || ''
                              : prettyIfJson(tab.response.bodyText, tab.response.contentType)
                          }
                          language={
                            tab.response.isBinary
                              ? 'text'
                              : tab.response.contentType.includes('json')
                                ? 'json'
                                : 'text'
                          }
                          themeMode={prefs.themeMode}
                        />
                      </Box>
                    </Box>
                  )
                ) : respSubTab === 'headers' ? (
                  <Scrollbar scrollX={false} defer={false} options={TABLE_SCROLLBAR_OPTIONS} sx={{ height: '100%' }}>
                    <Box sx={{ p: '0.625rem' }}>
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
                  </Scrollbar>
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

export const RestTimingPane: React.FC<{ response: RestTabState['response'] }> = ({ response }) => {
  if (!response) {
    return (
      <Box sx={{ p: '1rem', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>暂无性能数据</Box>
    );
  }
  const t = response.timing;
  const total = Math.max(t?.totalMs ?? response.durationMs ?? 0, 0.1);
  const segments = [
    { label: 'DNS', val: t?.dnsMs ?? 0, color: '#06b6d4' },
    { label: 'TCP Connect', val: t?.connectMs ?? 0, color: '#f59e0b' },
    { label: 'TLS Handshake', val: t?.tlsMs ?? 0, color: '#a855f7' },
    { label: 'Request Sent', val: t?.sendMs ?? 0, color: '#ec4899' },
    { label: 'TTFB (Wait)', val: t?.waitMs ?? 0, color: '#22c55e' },
    { label: 'Download', val: t?.receiveMs ?? 0, color: '#3b82f6' },
  ];
  const hasSegments = segments.some((s) => s.val > 0);
  return (
    <Scrollbar scrollX={false} defer={false} sx={{ height: '100%' }}>
      <Box sx={{ p: '0.75rem' }}>
      <Box
        sx={{
          mb: '0.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 'var(--fs-sm)',
          color: 'var(--text-secondary)',
        }}
      >
        <Box component="span">耗时分布</Box>
        <Box
          component="span"
          sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}
        >
          总时长 {(t?.totalMs ?? response.durationMs).toFixed(1)} ms
        </Box>
      </Box>
      {!hasSegments ? (
        <Box
          sx={{
            height: 10,
            borderRadius: '4px',
            backgroundColor: 'var(--accent)',
            width: '100%',
            mb: '0.75rem',
          }}
        />
      ) : (
        <Box sx={{ display: 'flex', height: 10, borderRadius: '4px', overflow: 'hidden', mb: '0.75rem' }}>
          {segments.map((s) =>
            s.val > 0 ? (
              <Box
                key={s.label}
                title={`${s.label}: ${s.val.toFixed(1)} ms`}
                sx={{
                  height: '100%',
                  width: `${Math.max((s.val / total) * 100, 0.5)}%`,
                  backgroundColor: s.color,
                }}
              />
            ) : null
          )}
        </Box>
      )}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        {(hasSegments ? segments : [{ label: 'Total', val: response.durationMs, color: 'var(--accent)' }]).map(
          (s) => (
            <Box
              key={s.label}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 'var(--fs-base)',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Box sx={{ width: 8, height: 8, borderRadius: '2px', backgroundColor: s.color }} />
                <Box component="span" sx={{ color: 'var(--text-secondary)' }}>
                  {s.label}
                </Box>
              </Box>
              <Box
                component="span"
                sx={{
                  fontFamily: 'var(--font-mono)',
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--text-primary)',
                }}
              >
                {s.val.toFixed(1)} ms
              </Box>
            </Box>
          )
        )}
      </Box>
      <Box
        sx={{
          mt: '1rem',
          pt: '0.75rem',
          borderTop: '1px solid var(--border-subtle)',
          fontSize: 'var(--fs-sm)',
          color: 'var(--text-muted)',
        }}
      >
        响应大小 {formatBytes(response.sizeBytes)}
        {response.protocol ? ` · ${response.protocol}` : ''}
      </Box>
      </Box>
    </Scrollbar>
  );
};

const toolIconSx = {
  width: 28,
  height: 28,
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
} as const;

export const KeyValueEditor: React.FC<{
  title: string;
  rows: HeaderEntry[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  showEnable?: boolean;
  showSmartFill?: boolean;
  smartFillKind?: 'headers' | 'params';
  allowTextMode?: boolean;
  /**
   * Official gRPC metadata toolbar: 复制为JSON / 复制 / 文本模式 / 清除
   * (no smart-fill; text toggle after copy).
   */
  metadataToolbar?: boolean;
  /** Hide builtin (`internal`) rows. Disabled user rows stay visible. */
  hideInternal?: boolean;
  /** Builtin rows cannot be deleted; Content-Type / Content-Length stay checked. */
  lockedInternal?: boolean;
  editMode?: 'table' | 'text';
  onEditModeChange?: (mode: 'table' | 'text') => void;
  parseText?: (text: string) => HeaderEntry[];
  formatText?: (rows: HeaderEntry[]) => string;
  textPlaceholder?: string;
  /** When set, warn if the Content-Type value does not match this MIME. */
  expectedContentType?: string | null;
  toolbarExtra?: React.ReactNode;
  onChange: (rows: HeaderEntry[]) => void;
  onClear: () => void;
}> = ({
  title,
  rows,
  keyPlaceholder,
  valuePlaceholder,
  showEnable,
  showSmartFill,
  smartFillKind = 'headers',
  allowTextMode,
  metadataToolbar,
  hideInternal,
  lockedInternal,
  editMode,
  onEditModeChange,
  parseText,
  formatText,
  textPlaceholder,
  expectedContentType,
  toolbarExtra,
  onChange,
  onClear,
}) => {
  const source = rows;
  const showToast = useAppStore((s) => s.showToast);
  const themeMode = useAppStore((s) => s.prefs.themeMode);
  const tableModePref = useAppStore((s) => s.prefs.tableMode ?? true);
  const [localMode, setLocalMode] = useState<'table' | 'text'>(tableModePref ? 'table' : 'text');
  useEffect(() => {
    if (editMode === undefined) {
      setLocalMode(tableModePref ? 'table' : 'text');
    }
  }, [tableModePref, editMode]);
  const textMode = (editMode ?? localMode) === 'text';
  const [draft, setDraft] = useState('');
  const [jsonWrap, setJsonWrap] = useState(true);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const formatRef = useRef(formatText);
  formatRef.current = formatText;
  const wasText = useRef(false);

  useEffect(() => {
    if (textMode && !wasText.current) {
      if (metadataToolbar) {
        setDraft(rowsToMetadataText(rowsRef.current, showEnable));
      } else {
        const format = formatRef.current || headersToText;
        setDraft(format(rowsRef.current));
      }
    }
    wasText.current = textMode;
  }, [textMode, metadataToolbar, showEnable]);

  const setMode = (mode: 'table' | 'text') => {
    if (metadataToolbar && mode === 'table' && textMode) {
      onChange(metadataTextToRows(draft));
    }
    if (onEditModeChange) onEditModeChange(mode);
    if (editMode === undefined) setLocalMode(mode);
  };

  const visibleBase = hideInternal ? source.filter((r) => !r.internal) : source;
  const needsTrailing =
    visibleBase.length === 0 ||
    Boolean(visibleBase[visibleBase.length - 1]?.key) ||
    Boolean(visibleBase[visibleBase.length - 1]?.value);
  const display: HeaderEntry[] = needsTrailing ? [...visibleBase, { key: '', value: '' }] : visibleBase;

  const enabledPairs = () => source.filter((r) => r.key.trim() && !r.disabled);

  const updateAt = (displayIndex: number, patch: Partial<HeaderEntry>) => {
    if (displayIndex >= visibleBase.length) {
      onChange([...source, { key: '', value: '', ...patch }]);
      return;
    }
    const target = visibleBase[displayIndex];
    if (lockedInternal && target.internal && isForceEnabledBuiltin(target.key) && patch.disabled) return;
    const next = source.map((r) => (r === target ? { ...r, ...patch } : r));
    onChange(next);
  };

  const removeAt = (displayIndex: number) => {
    if (displayIndex >= visibleBase.length) return;
    const target = visibleBase[displayIndex];
    if (lockedInternal && target.internal) return;
    onChange(source.filter((r) => r !== target));
  };

  // Official yellow ! = duplicate header names (case-insensitive), including builtins.
  const dupKeyCounts = new Map<string, number>();
  for (const r of source) {
    const k = r.key.trim().toLowerCase();
    if (!k) continue;
    dupKeyCounts.set(k, (dupKeyCounts.get(k) || 0) + 1);
  }
  const isDupKey = (key: string) => (dupKeyCounts.get(key.trim().toLowerCase()) || 0) > 1;

  const contentTypeConflict = Boolean(
    expectedContentType &&
      source.some(
        (r) =>
          r.key.trim().toLowerCase() === 'content-type' &&
          String(r.value || '').trim() &&
          mimeConflicts(r.value || '', expectedContentType),
      ),
  );
  const contentTypeRowVisible =
    !textMode && display.some((r) => r.key.trim().toLowerCase() === 'content-type');
  const showToolbarWarning = contentTypeConflict && !contentTypeRowVisible;

  const commitDraft = (text: string) => {
    setDraft(text);
    if (metadataToolbar) {
      onChange(metadataTextToRows(text));
      return;
    }
    const parse = parseText || textToHeaders;
    onChange(parse(text));
  };

  const metadataTextMode = Boolean(metadataToolbar && textMode);

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '10px', gap: '8px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          {title}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {toolbarExtra}
          {showToolbarWarning ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Box
                  sx={{
                    width: 28,
                    height: 28,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--status-4xx)',
                  }}
                >
                  <AlertCircle size={ICON_SM} />
                </Box>
              </TooltipTrigger>
              <TooltipContent>Content-Type 与请求体不一致，期望 {expectedContentType}</TooltipContent>
            </Tooltip>
          ) : null}
          {metadataTextMode ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    sx={[toolIconSx, jsonWrap ? { color: 'var(--accent)' } : null]}
                    onClick={() => setJsonWrap((v) => !v)}
                  >
                    <ScriptWrapIcon size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>自动换行</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase type="button" sx={toolIconSx} onClick={() => setMode('table')}>
                    <Table2 size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>表格格式</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    sx={toolIconSx}
                    onClick={() => {
                      setDraft('');
                      onClear();
                    }}
                  >
                    <Trash2 size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>清除</TooltipContent>
              </Tooltip>
            </>
          ) : (
            <>
              {!metadataToolbar && allowTextMode ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      sx={[toolIconSx, textMode ? { color: 'var(--accent)' } : null]}
                      onClick={() => setMode(textMode ? 'table' : 'text')}
                    >
                      <FileText size={ICON_SM} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>{textMode ? '表格编辑' : '批量编辑'}</TooltipContent>
                </Tooltip>
              ) : null}
              {!metadataToolbar && showSmartFill ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      sx={toolIconSx}
                      onClick={() => {
                        const result =
                          smartFillKind === 'params' ? smartFillParams(source) : smartFillHeaders(source);
                        if (result.added === 0) {
                          showToast(smartFillKind === 'params' ? '常用参数已存在' : '常用请求头已存在');
                          return;
                        }
                        onChange(result.next);
                        showToast(
                          smartFillKind === 'params'
                            ? `已智能填充 ${result.added} 个参数`
                            : `已智能填充 ${result.added} 个请求头`,
                        );
                      }}
                    >
                      <Wand2 size={ICON_SM} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>智能填充</TooltipContent>
                </Tooltip>
              ) : null}
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    sx={toolIconSx}
                    onClick={() => {
                      const obj: Record<string, string> = {};
                      for (const r of enabledPairs()) {
                        if (!r.value && showEnable) continue;
                        obj[r.key] = r.value;
                      }
                      void navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
                      showToast('已复制为JSON');
                    }}
                  >
                    <Braces size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>复制为JSON</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    sx={toolIconSx}
                    onClick={() => {
                      const text = enabledPairs()
                        .map((r) => `${r.key}: ${r.value}`)
                        .join('\n');
                      void navigator.clipboard.writeText(text);
                      showToast('已复制');
                    }}
                  >
                    <Copy size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>复制</TooltipContent>
              </Tooltip>
              {metadataToolbar && allowTextMode ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      sx={toolIconSx}
                      onClick={() => setMode('text')}
                    >
                      <FileText size={ICON_SM} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>文本模式</TooltipContent>
                </Tooltip>
              ) : null}
              <Tooltip>
                <TooltipTrigger asChild>
                  <ButtonBase
                    type="button"
                    sx={toolIconSx}
                    onClick={() => {
                      if (textMode) setDraft('');
                      onClear();
                    }}
                  >
                    <Trash2 size={ICON_SM} />
                  </ButtonBase>
                </TooltipTrigger>
                <TooltipContent>{metadataToolbar ? '清除' : '清空'}</TooltipContent>
              </Tooltip>
            </>
          )}
        </Box>
      </Box>

      <Box
        sx={{
          flex: '1 1 0%',
          minHeight: 0,
          border: '1px solid #3a3a3c',
          borderRadius: '4px',
          overflow: 'hidden',
          // Table keeps #1e1e1e; metadata text mode uses a darker code-editor surface.
          backgroundColor: metadataTextMode ? '#141414' : '#1e1e1e',
          ...(metadataTextMode
            ? {
                '& .cm-editor': { height: '100%' },
                '& .cm-editor, & .cm-scroller, & .cm-gutters': {
                  backgroundColor: '#141414 !important',
                },
              }
            : null),
        }}
      >
        {metadataTextMode ? (
          <CodeViewer
            value={draft}
            language="kv"
            readOnly={false}
            wrap={jsonWrap}
            themeMode={themeMode}
            onChange={commitDraft}
          />
        ) : textMode ? (
          <Box
            component="textarea"
            value={draft}
            spellCheck={false}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => commitDraft(e.target.value)}
            placeholder={textPlaceholder || '每行一项，// 开头表示禁用\nKey: Value'}
            sx={{
              boxSizing: 'border-box',
              width: '100%',
              height: '100%',
              minHeight: 160,
              resize: 'none',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-base)',
              lineHeight: 1.55,
              p: '8px 10px',
              '&::placeholder': { color: 'var(--text-muted)' },
            }}
          />
        ) : (
          <Scrollbar scrollX={false} defer={false} options={TABLE_SCROLLBAR_OPTIONS} sx={{ height: '100%', width: '100%' }}>
            {display.map((row, i) => {
              const locked = Boolean(lockedInternal && row.internal);
              const forceOn = Boolean(locked && isForceEnabledBuiltin(row.key));
              const dupWarn = Boolean(row.key.trim()) && isDupKey(row.key);
              const mimeWarn =
                !dupWarn &&
                Boolean(expectedContentType) &&
                row.key.trim().toLowerCase() === 'content-type' &&
                mimeConflicts(row.value || '', expectedContentType || '');
              const keyWarn = dupWarn || mimeWarn;
              const keyWarnTip = dupWarn
                ? '重复的 Header 名称'
                : `Content-Type 与请求体不一致，期望 ${expectedContentType}`;
              return (
                <Box
                  key={i}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: showEnable ? '36px minmax(0,1fr) minmax(0,1fr) 36px' : 'minmax(0,1fr) minmax(0,1fr) 36px',
                    borderBottom: '1px solid #2f2f31',
                    minHeight: 36,
                    alignItems: 'center',
                  }}
                >
                  {showEnable ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                      <Checkbox
                        checked={forceOn || !row.disabled}
                        disabled={forceOn}
                        onCheckedChange={(v) => {
                          if (forceOn) return;
                          updateAt(i, { disabled: !v });
                        }}
                      />
                    </Box>
                  ) : null}
                  <Box sx={{ position: 'relative', minWidth: 0 }}>
                    <CellInput
                      value={row.key}
                      placeholder={`${keyPlaceholder} ${i + 1}`}
                      readOnly={locked}
                      listId={showSmartFill ? `askable-suggest-${smartFillKind}` : undefined}
                      indentEnd={keyWarn}
                      onChange={(v) => updateAt(i, { key: v })}
                    />
                    {keyWarn ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Box
                            sx={{
                              position: 'absolute',
                              right: 6,
                              top: '50%',
                              transform: 'translateY(-50%)',
                              display: 'flex',
                              color: '#E8A838',
                            }}
                          >
                            <AlertCircle size={14} />
                          </Box>
                        </TooltipTrigger>
                        <TooltipContent>{keyWarnTip}</TooltipContent>
                      </Tooltip>
                    ) : null}
                  </Box>
                  <CellInput
                    value={row.value}
                    placeholder={`${valuePlaceholder} ${i + 1}`}
                    onChange={(v) => updateAt(i, { value: v })}
                    bordered
                  />
                  {locked ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Box sx={{ display: 'flex', justifyContent: 'center', color: 'var(--text-muted)' }}>
                          <Lock size={14} />
                        </Box>
                      </TooltipTrigger>
                      <TooltipContent>内置请求头</TooltipContent>
                    </Tooltip>
                  ) : (
                    <ButtonBase
                      type="button"
                      onClick={() => removeAt(i)}
                      sx={{ color: 'var(--text-muted)', '&:hover': { color: '#fca5a5' } }}
                    >
                      <MinusCircle size={16} />
                    </ButtonBase>
                  )}
                </Box>
              );
            })}
          </Scrollbar>
        )}
        {showSmartFill ? (
          <datalist id={`askable-suggest-${smartFillKind}`}>
            {suggestKeys(smartFillKind, '').map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        ) : null}
      </Box>
    </Box>
  );
};

const CellInput: React.FC<{
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  bordered?: boolean;
  readOnly?: boolean;
  indentEnd?: boolean;
  listId?: string;
}> = ({ value, placeholder, onChange, bordered, readOnly, indentEnd, listId }) => (
  <Box
    component="input"
    value={value}
    readOnly={readOnly}
    placeholder={placeholder}
    list={listId}
    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) onChange(e.target.value);
    }}
    sx={{
      boxSizing: 'border-box',
      width: '100%',
      height: 36,
      pl: '10px',
      pr: indentEnd ? '28px' : '10px',
      border: 'none',
      borderLeft: bordered ? '1px solid #2f2f31' : 'none',
      borderRadius: 0,
      background: 'transparent',
      color: 'var(--text-primary)',
      fontSize: 'var(--fs-base)',
      fontFamily: 'var(--font-mono)',
      outline: 'none',
      cursor: readOnly ? 'default' : 'text',
      '&::placeholder': { color: 'var(--text-muted)' },
      '&:focus': { backgroundColor: readOnly ? 'transparent' : '#242426' },
    }}
  />
);

const BodyPane: React.FC<{
  tab: RestTabState;
  themeMode: 'dark' | 'light' | 'system';
  onChange: (patch: Partial<RestTabState>) => void;
}> = ({ tab, themeMode, onChange }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const showToast = useAppStore((s) => s.showToast);
  const [wrap, setWrap] = useState(true);
  const bodyType = tab.bodyType || 'none';
  const lang = bodyType === 'json' ? 'json' : bodyType === 'xml' ? 'xml' : 'text';
  // Raw stays a plain editor — Content-Type is not auto-filled (send path).
  const codeBody =
    bodyType === 'json' ||
    bodyType === 'text' ||
    bodyType === 'xml' ||
    bodyType === 'yaml' ||
    bodyType === 'raw';

  const beautifyBody = () => {
    if (bodyType !== 'json') {
      showToast('当前类型不支持格式化');
      return;
    }
    try {
      const raw = stripJSONComments(tab.body || '{}', true).trim() || '{}';
      onChange({ body: JSON.stringify(JSON.parse(raw), null, 2) });
    } catch {
      showToast('JSON 格式无效');
    }
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '10px', gap: '8px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28, gap: '10px' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            数据类型
          </Box>
          <Select value={bodyType} onValueChange={(v) => onChange({ bodyType: v as RestBodyType })}>
            <SelectTrigger sx={{ height: 30, width: 140 }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BODY_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Box>
        {codeBody ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" sx={toolIconSx} onClick={beautifyBody}>
                  <Wand2 size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>格式化</TooltipContent>
            </Tooltip>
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
                  sx={toolIconSx}
                  onClick={() => {
                    void navigator.clipboard.writeText(tab.body || '');
                    showToast('已复制');
                  }}
                >
                  <Copy size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>复制</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  sx={toolIconSx}
                  onClick={() => {
                    downloadText(tab.body || '', `body.${bodyType === 'json' ? 'json' : 'txt'}`);
                    showToast('已导出');
                  }}
                >
                  <Download size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>导出</TooltipContent>
            </Tooltip>
          </Box>
        ) : bodyType === 'form-data' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  sx={toolIconSx}
                  onClick={() => {
                    void navigator.clipboard.writeText(tab.body || '');
                    showToast('已复制');
                  }}
                >
                  <Copy size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>复制</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase type="button" sx={toolIconSx} onClick={() => onChange({ body: '' })}>
                  <Trash2 size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>清空</TooltipContent>
            </Tooltip>
          </Box>
        ) : null}
      </Box>

      {bodyType === 'none' ? (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
          无请求体
        </Box>
      ) : bodyType === 'file' ? (
        <Box
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void readFile(f, onChange);
          }}
          sx={{
            position: 'relative',
            flex: '1 1 0%',
            minHeight: 160,
            border: '1px dashed #5a5a5c',
            borderRadius: '6px',
            backgroundColor: '#242426',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            cursor: 'pointer',
            px: 2,
            '&:hover': { borderColor: 'var(--accent)' },
          }}
        >
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void readFile(f, onChange);
              e.target.value = '';
            }}
          />
          {tab.bodyFileName ? (
            <>
              <Box sx={{ color: 'var(--text-primary)', wordBreak: 'break-all', textAlign: 'center' }}>
                {tab.bodyFileName}
              </Box>
              <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-sm)' }}>
                {formatBytes(tab.bodyFileSize || 0)}
                {tab.bodyFileMime ? ` · ${tab.bodyFileMime}` : ''}
              </Box>
              <ButtonBase
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange({ bodyFileName: '', bodyFileSize: 0, body: '', bodyFileMime: '' });
                }}
                sx={{ position: 'absolute', right: 10, bottom: 10, color: 'var(--text-muted)', '&:hover': { color: '#fca5a5' } }}
              >
                <Trash2 size={ICON_SM} />
              </ButtonBase>
            </>
          ) : (
            <Box sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-base)' }}>拖拽文件到此处，或点击选择</Box>
          )}
        </Box>
      ) : bodyType === 'form-data' ? (
        <FormDataEditor body={tab.body} onChange={(body) => onChange({ body })} />
      ) : bodyType === 'urlencoded' ? (
        <Box sx={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column', mx: '-10px', mb: '-10px' }}>
          <KeyValueEditor
            title="Urlencode"
            rows={readUrlencodeRows(tab.body)}
            keyPlaceholder="键"
            valuePlaceholder="值"
            showEnable
            allowTextMode
            formatText={formatUrlencodeText}
            parseText={parseUrlencodeText}
            textPlaceholder={'每行 key=value，// 开头表示禁用'}
            onChange={(rows) => onChange({ body: writeUrlencodeBody(rows) })}
            onClear={() => onChange({ body: '' })}
          />
        </Box>
      ) : (
        <Box sx={{ flex: '1 1 0%', minHeight: 0, border: '1px solid #3a3a3c', borderRadius: '4px', overflow: 'hidden' }}>
          <CodeViewer
            value={tab.body}
            language={lang as 'json' | 'xml' | 'text'}
            readOnly={false}
            wrap={wrap}
            themeMode={themeMode}
            onChange={(body) => onChange({ body })}
          />
        </Box>
      )}
    </Box>
  );
};

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function readFile(file: File, onChange: (patch: Partial<RestTabState>) => void) {
  onChange({
    bodyType: 'file',
    bodyFileName: file.name,
    bodyFileSize: file.size,
    bodyFileMime: file.type || 'application/octet-stream',
    body: await fileToBase64(file),
  });
}

const FormDataEditor: React.FC<{
  body: string;
  onChange: (body: string) => void;
}> = ({ body, onChange }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const pickIndex = useRef(0);
  const parts = withTrailingFormPart(parseFormParts(body));
  const partsRef = useRef(parts);
  partsRef.current = parts;

  const commit = (next: FormDataPart[]) => onChange(serializeFormParts(next));
  const updatePart = (index: number, patch: Partial<FormDataPart>) => {
    commit(parts.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  return (
    <Box
      sx={{
        flex: '1 1 0%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        border: '1px solid #3a3a3c',
        borderRadius: '4px',
        overflow: 'hidden',
        backgroundColor: '#1e1e1e',
      }}
    >
      <input
        ref={fileRef}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          const index = pickIndex.current;
          e.target.value = '';
          if (!f) return;
          void fileToBase64(f).then((value) => {
            const next = partsRef.current.map((p, i) =>
              i === index ? { ...p, type: 'file' as const, value, fileName: f.name } : p,
            );
            onChange(serializeFormParts(next));
          });
        }}
      />
      <Scrollbar scrollX={false} defer={false} options={TABLE_SCROLLBAR_OPTIONS} sx={{ flex: '1 1 0%', minHeight: 0, width: '100%' }}>
        {parts.map((part, i) => (
        <Box
          key={i}
          sx={{
            display: 'grid',
            gridTemplateColumns: '36px minmax(0,1fr) 120px minmax(0,1.4fr) 36px',
            borderBottom: '1px solid #2f2f31',
            minHeight: part.type === 'multiline' ? 72 : 36,
            alignItems: part.type === 'multiline' ? 'stretch' : 'center',
          }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <Checkbox checked={!part.disabled} onCheckedChange={(v) => updatePart(i, { disabled: !v })} />
          </Box>
          <CellInput value={part.key} placeholder={`键 ${i + 1}`} onChange={(key) => updatePart(i, { key })} />
          <Select
            value={part.type || 'text'}
            onValueChange={(type) => updatePart(i, { type: type as FormDataPart['type'] })}
          >
            <SelectTrigger
              sx={{
                height: 30,
                width: 112,
                border: 'none',
                borderRadius: 0,
                backgroundColor: 'transparent',
                boxShadow: 'none',
              }}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="text">文本</SelectItem>
              <SelectItem value="multiline">多行文本</SelectItem>
              <SelectItem value="file">文件</SelectItem>
            </SelectContent>
          </Select>
          {part.type === 'file' ? (
            <ButtonBase
              type="button"
              onClick={() => {
                pickIndex.current = i;
                fileRef.current?.click();
              }}
              sx={{
                height: '100%',
                minHeight: 36,
                px: '10px',
                justifyContent: 'flex-start',
                borderLeft: '1px solid #2f2f31',
                color: part.fileName ? 'var(--text-primary)' : 'var(--text-muted)',
                fontSize: 'var(--fs-base)',
                fontFamily: 'var(--font-mono)',
                overflow: 'hidden',
              }}
            >
              <Box
                component="span"
                sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%', textAlign: 'left' }}
              >
                {part.fileName || '选择文件'}
              </Box>
            </ButtonBase>
          ) : part.type === 'multiline' ? (
            <Box
              component="textarea"
              value={part.value}
              placeholder={`值 ${i + 1}`}
              spellCheck={false}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => updatePart(i, { value: e.target.value })}
              sx={{
                boxSizing: 'border-box',
                width: '100%',
                minHeight: 72,
                resize: 'vertical',
                border: 'none',
                borderLeft: '1px solid #2f2f31',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-base)',
                lineHeight: 1.5,
                outline: 'none',
                p: '8px 10px',
                '&::placeholder': { color: 'var(--text-muted)' },
              }}
            />
          ) : (
            <CellInput
              value={part.value}
              placeholder={`值 ${i + 1}`}
              bordered
              onChange={(value) => updatePart(i, { value })}
            />
          )}
          <ButtonBase
            type="button"
            onClick={() => commit(parts.filter((_, idx) => idx !== i))}
            sx={{ color: 'var(--text-muted)', '&:hover': { color: '#fca5a5' } }}
          >
            <MinusCircle size={16} />
          </ButtonBase>
        </Box>
      ))}
      </Scrollbar>
    </Box>
  );
};

export const ScriptPane: React.FC<{
  tab: RestTabState;
  themeMode: 'dark' | 'light' | 'system';
  onChange: (patch: Partial<RestTabState>) => void;
}> = ({ tab, themeMode, onChange }) => {
  const showToast = useAppStore((s) => s.showToast);
  const setTemplatesOpen = useWorkspaceStore((s) => s.setScriptTemplatesOpen);
  const setScriptTemplateConsumer = useWorkspaceStore((s) => s.setScriptTemplateConsumer);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [wrap, setWrap] = useState(true);

  return (
    // Same chrome as KeyValueEditor / DocsPane: p10 + minHeight 28 toolbar.
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '10px', gap: '8px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box
          component="label"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: 'var(--fs-base)',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          <Checkbox
            checked={Boolean(tab.scriptEnabled)}
            onCheckedChange={(v) => onChange({ scriptEnabled: Boolean(v) })}
            sx={{ padding: '1px', marginRight: '-1px', flexShrink: 0 }}
          />
          启用
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  void (async () => {
                    try {
                      const path = await api.openInVSCode(tab.script || '', 'askable-rest-script.py');
                      showToast(path ? `已在编辑器打开` : '已打开');
                    } catch (err) {
                      showToast(String((err as Error)?.message || err || '打开失败'));
                    }
                  })();
                }}
              >
                <VsCodeIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>VS Code打开</TooltipContent>
          </Tooltip>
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
                sx={toolIconSx}
                onClick={() => {
                  setScriptTemplateConsumer((code) => onChange({ script: code }));
                  setTemplatesOpen(true);
                }}
              >
                <ScriptTemplateIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>脚本模板</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => onChange({ script: DEFAULT_REST_SCRIPT })}
              >
                <ScriptResetIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>重置脚本</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase type="button" sx={toolIconSx} onClick={() => fileInputRef.current?.click()}>
                <ScriptImportIcon size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>导入脚本</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  void navigator.clipboard.writeText(tab.script || '');
                  showToast('已复制');
                }}
              >
                <Copy size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>复制</TooltipContent>
          </Tooltip>
          <input
            ref={fileInputRef}
            type="file"
            accept=".py,.txt,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              onChange({ script: await f.text() });
              showToast('已导入脚本');
            }}
          />
        </Box>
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
          value={tab.script}
          language="python"
          readOnly={false}
          wrap={wrap}
          themeMode={themeMode}
          onChange={(script) => onChange({ script })}
        />
      </Box>
    </Box>
  );
};

export const AuthPane: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
  /** Auth types to hide (e.g. digest for gRPC). */
  excludeTypes?: string[];
}> = ({ tab, onChange, excludeTypes }) => {
  const types = AUTH_TYPES.filter((opt) => !excludeTypes?.includes(opt.value));
  const digestBlocked = Boolean(excludeTypes?.includes('digest') && tab.authType === 'digest');
  return (
  <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '10px', gap: '16px' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 28, gap: '12px' }}>
      <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', minWidth: 72 }}>
        授权类型
      </Box>
      <Select value={tab.authType || 'inherit'} onValueChange={(authType) => onChange({ authType })}>
        <SelectTrigger sx={{ height: 32, width: 180 }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {types.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Box>

    {digestBlocked && (
      <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-base)', lineHeight: 1.5 }}>
        gRPC 不支持 Digest Auth（需要 HTTP 401 挑战）。请改用 Bearer / API Key，或在「元数据」中手动加 authorization。
      </Box>
    )}

    {(tab.authType === 'inherit' || tab.authType === 'none' || !tab.authType) && (
      <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        {tab.authType === 'inherit' ? '添加到集合继承授权' : '未设置任何认证'}
      </Box>
    )}

    {tab.authType === 'basic' && (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 420 }}>
        <Input value={tab.authUser} onChange={(e) => onChange({ authUser: e.target.value })} placeholder="用户名" sx={{ height: 32 }} />
        <Input type="password" value={tab.authPass} onChange={(e) => onChange({ authPass: e.target.value })} placeholder="密码" sx={{ height: 32 }} />
      </Box>
    )}
    {tab.authType === 'digest' && !digestBlocked && (
      <DigestAuthFields tab={tab} onChange={onChange} />
    )}
    {tab.authType === 'bearer' && (
      <Box sx={{ maxWidth: 520 }}>
        <Input value={tab.authToken} onChange={(e) => onChange({ authToken: e.target.value })} placeholder="Token" sx={{ height: 32 }} />
      </Box>
    )}
    {tab.authType === 'apikey' && (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 420 }}>
        <Input value={tab.authKey} onChange={(e) => onChange({ authKey: e.target.value })} placeholder="Key" sx={{ height: 32 }} />
        <Input value={tab.authValue} onChange={(e) => onChange({ authValue: e.target.value })} placeholder="Value" sx={{ height: 32 }} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', minWidth: 72 }}>
            添加到
          </Box>
          <Select
            value={tab.authApiKeyIn || 'header'}
            onValueChange={(authApiKeyIn) => onChange({ authApiKeyIn: authApiKeyIn as 'header' | 'query' })}
          >
            <SelectTrigger sx={{ height: 32, width: 180 }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="header">请求头</SelectItem>
              <SelectItem value="query">请求参数</SelectItem>
            </SelectContent>
          </Select>
        </Box>
      </Box>
    )}
  </Box>
  );
};

const DigestAuthFields: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
}> = ({ tab, onChange }) => {
  const [advanced, setAdvanced] = useState(false);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 480 }}>
      <Input value={tab.authUser} onChange={(e) => onChange({ authUser: e.target.value })} placeholder="用户名" sx={{ height: 32 }} />
      <Input type="password" value={tab.authPass} onChange={(e) => onChange({ authPass: e.target.value })} placeholder="密码" sx={{ height: 32 }} />
      <ButtonBase
        type="button"
        onClick={() => setAdvanced((v) => !v)}
        sx={{
          alignSelf: 'flex-start',
          color: 'var(--text-secondary)',
          fontSize: 'var(--fs-sm)',
          '&:hover': { color: 'var(--text-primary)' },
        }}
      >
        {advanced ? '收起高级选项' : '展开高级选项'}
      </ButtonBase>
      {advanced ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Input
            value={tab.authDigestRealm || ''}
            onChange={(e) => onChange({ authDigestRealm: e.target.value })}
            placeholder="Realm（空则用挑战值）"
            sx={{ height: 32 }}
          />
          <Input
            value={tab.authDigestNonce || ''}
            onChange={(e) => onChange({ authDigestNonce: e.target.value })}
            placeholder="Nonce（空则用挑战值）"
            sx={{ height: 32 }}
          />
          <Input
            value={tab.authDigestOpaque || ''}
            onChange={(e) => onChange({ authDigestOpaque: e.target.value })}
            placeholder="Opaque（空则用挑战值）"
            sx={{ height: 32 }}
          />
          <Select
            value={tab.authDigestAlgorithm || 'auto'}
            onValueChange={(v) => onChange({ authDigestAlgorithm: v === 'auto' ? '' : v })}
          >
            <SelectTrigger sx={{ height: 32, width: '100%' }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Algorithm：跟随挑战</SelectItem>
              <SelectItem value="MD5">MD5</SelectItem>
              <SelectItem value="SHA-256">SHA-256</SelectItem>
              <SelectItem value="MD5-sess">MD5-sess</SelectItem>
              <SelectItem value="SHA-256-sess">SHA-256-sess</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={tab.authDigestQop || 'auto'}
            onValueChange={(v) => onChange({ authDigestQop: v === 'auto' ? '' : v })}
          >
            <SelectTrigger sx={{ height: 32, width: '100%' }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">QOP：跟随挑战</SelectItem>
              <SelectItem value="auth">auth</SelectItem>
              <SelectItem value="auth-int">auth-int</SelectItem>
            </SelectContent>
          </Select>
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
            发送时若收到 401 Digest 挑战，将自动计算 Authorization 并重试。
          </Box>
        </Box>
      ) : null}
    </Box>
  );
};

export const DocsPane: React.FC<{
  value: string;
  themeMode: 'dark' | 'light' | 'system';
  onChange: (v: string) => void;
}> = ({ value, themeMode, onChange }) => {
  const showToast = useAppStore((s) => s.showToast);
  const viewRef = useRef<EditorView | null>(null);
  const [wrap, setWrap] = useState(true);
  const [preview, setPreview] = useState(false);

  return (
    // Same chrome as KeyValueEditor (请求头/参数): p10 + minHeight 28 toolbar — avoids jump.
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '10px', gap: '8px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          Markdown
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  const view = viewRef.current;
                  if (view) openSearchPanel(view);
                  else showToast('编辑器未就绪');
                }}
              >
                <Search size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>查找</TooltipContent>
          </Tooltip>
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
                sx={[toolIconSx, preview ? { color: 'var(--accent)' } : null]}
                onClick={() => setPreview((v) => !v)}
              >
                {preview ? <Maximize2 size={ICON_SM} /> : <Eye size={ICON_SM} />}
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>{preview ? '编辑' : '预览'}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  void navigator.clipboard.writeText(value || '');
                  showToast('已复制');
                }}
              >
                <Copy size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>复制</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  downloadText(value || '', 'api-docs.md', 'text/markdown');
                  showToast('已导出');
                }}
              >
                <Download size={ICON_SM} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>导出</TooltipContent>
          </Tooltip>
        </Box>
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
        {preview ? (
          value.trim() ? (
            <Scrollbar scrollX={false} defer={false} sx={{ height: '100%' }}>
              <Box
                sx={{
                  p: '12px 14px',
                  wordBreak: 'break-word',
                  fontSize: 'var(--fs-base)',
                  lineHeight: 1.6,
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  '& h1, & h2, & h3, & h4, & h5, & h6': {
                    fontWeight: 650,
                    lineHeight: 1.3,
                    margin: '0.7em 0 0.3em',
                  },
                  '& h1': { fontSize: '1.45em' },
                  '& h2': { fontSize: '1.25em' },
                  '& h3': { fontSize: '1.1em' },
                  '& code': {
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.92em',
                    backgroundColor: '#2a2a2c',
                    borderRadius: '3px',
                    px: '4px',
                  },
                  '& pre': {
                    margin: '0.6em 0',
                    backgroundColor: '#1a1a1c',
                    borderRadius: '4px',
                    p: '8px 10px',
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                  },
                  '& pre code': { backgroundColor: 'transparent', px: 0 },
                  '& a': { color: 'var(--accent)' },
                  '& strong': { fontWeight: 700 },
                  '& em': { fontStyle: 'italic' },
                }}
                dangerouslySetInnerHTML={{ __html: basicMarkdownToHtml(value) }}
              />
            </Scrollbar>
          ) : (
            <Box sx={{ p: '12px 14px', color: 'var(--text-muted)', fontSize: 'var(--fs-base)' }}>
              使用Markdown编写API文档
            </Box>
          )
        ) : (
          <>
            {!value.trim() ? (
              <Box
                sx={{
                  position: 'absolute',
                  top: 10,
                  left: 44,
                  zIndex: 1,
                  pointerEvents: 'none',
                  color: 'var(--text-muted)',
                  fontSize: 'var(--fs-base)',
                }}
              >
                使用Markdown编写API文档
              </Box>
            ) : null}
            <CodeViewer
              value={value}
              language="text"
              readOnly={false}
              wrap={wrap}
              searchable
              themeMode={themeMode}
              onChange={onChange}
              onViewReady={(view) => {
                viewRef.current = view;
              }}
            />
          </>
        )}
      </Box>
    </Box>
  );
};

const FACTORY_REST_SETTINGS: RestRequestDefaults = {
  protocol: '自动',
  redirectMax: 10,
  proxyMode: 'system',
  autoSaveHistory: true,
  useCookie: true,
  askableIdEnabled: true,
  sslVerify: true,
  omitParamEquals: true,
};

const SettingsPane: React.FC<{
  tab: RestTabState;
  onChange: (patch: Partial<RestTabState>) => void;
}> = ({ tab, onChange }) => {
  const redirects = useMemo(() => Array.from({ length: 11 }, (_, i) => i), []);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const showToast = useAppStore((s) => s.showToast);
  const restDefaults = useAppStore((s) => s.prefs.restDefaults);

  const applySettings = (d: RestRequestDefaults) =>
    onChange({
      protocol: d.protocol,
      redirectMax: d.redirectMax,
      proxyMode: d.proxyMode,
      autoSaveHistory: d.autoSaveHistory,
      useCookie: d.useCookie,
      askableIdEnabled: d.askableIdEnabled,
      sslVerify: d.sslVerify,
      omitParamEquals: d.omitParamEquals,
    });

  const snapshotFromTab = (): RestRequestDefaults => ({
    protocol: tab.protocol || '自动',
    redirectMax: tab.redirectMax ?? 10,
    proxyMode: tab.proxyMode || 'system',
    autoSaveHistory: tab.autoSaveHistory !== false,
    useCookie: tab.useCookie !== false,
    askableIdEnabled: tab.askableIdEnabled !== false,
    sslVerify: tab.sslVerify !== false,
    omitParamEquals: tab.omitParamEquals !== false,
  });

  return (
    <Scrollbar scrollX={false} defer={false} sx={{ height: '100%' }}>
      <Box sx={{ p: '10px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
        <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', fontWeight: 600 }}>请求设置</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  // Prefer restoring the user's global defaults when set; else factory.
                  applySettings(restDefaults ?? FACTORY_REST_SETTINGS);
                  showToast(restDefaults ? '已恢复为全局默认' : '已恢复为出厂默认');
                }}
              >
                <AskableGlyph code={GLYPH.SETTINGS_RESET} size={ICON_MD} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>恢复默认</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                sx={toolIconSx}
                onClick={() => {
                  const next = snapshotFromTab();
                  void updatePrefs({ restDefaults: next });
                  showToast('已设为全局默认，新建请求将沿用');
                }}
              >
                {/* Glyph e867 draws smaller in the em-box than the reset ring — bump for optical match. */}
                <AskableGlyph code={GLYPH.SETTINGS_SET_GLOBAL} size={ICON_LG} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>设为全局</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      <SettingBlock
        title="协议"
        desc={
          (tab.protocol || '自动') === '自动'
            ? '自动协商 HTTP/1.1 与 HTTP/2。'
            : (tab.protocol || '') === 'HTTP/1.1'
              ? '表示客户端仅支持 HTTP/1.1 版本。'
              : (tab.protocol || '') === 'HTTP/2'
                ? '优先使用 HTTP/2（ALPN h2）。'
                : '使用 HTTP/3（QUIC），仅支持 HTTPS。'
        }
      >
        <Select value={tab.protocol || '自动'} onValueChange={(protocol) => onChange({ protocol })}>
          <SelectTrigger sx={{ height: 32, width: 160 }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['自动', 'HTTP/1.1', 'HTTP/2', 'HTTP/3'].map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingBlock>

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

/** Checkbox + copy: single-line vertically centered; multi-line keeps box on the first line. */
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
      sx={{
        // Glyph is 19px; first text line is ~21px — nudge so the box sits on the line center
        // instead of riding the flex-start padding edge (looks high on single-line copy).
        padding: '1px',
        marginRight: '-1px',
        marginTop: '1px',
        flexShrink: 0,
      }}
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

export function restPersistFields(
  tab: RestTabState,
): Omit<SavedRequest, 'id' | 'folder' | 'name' | 'createdAt' | 'updatedAt'> {
  return {
    method: tab.method,
    url: tab.url,
    headers: tab.headers,
    body: tab.body,
    bodyType: tab.bodyType,
    apiKind: tab.apiKind || 'http',
    params: tab.params,
    scriptEnabled: tab.scriptEnabled,
    script: tab.script,
    authType: tab.authType,
    authUser: tab.authUser,
    authPass: tab.authPass,
    authToken: tab.authToken,
    authKey: tab.authKey,
    authValue: tab.authValue,
    authApiKeyIn: tab.authApiKeyIn,
    authDigestRealm: tab.authDigestRealm,
    authDigestAlgorithm: tab.authDigestAlgorithm,
    authDigestQop: tab.authDigestQop,
    authDigestNonce: tab.authDigestNonce,
    authDigestOpaque: tab.authDigestOpaque,
    docs: tab.docs,
    protocol: tab.protocol,
    redirectMax: tab.redirectMax,
    proxyMode: tab.proxyMode,
    autoSaveHistory: tab.autoSaveHistory,
    useCookie: tab.useCookie,
    askableIdEnabled: tab.askableIdEnabled,
    sslVerify: tab.sslVerify,
    omitParamEquals: tab.omitParamEquals,
    wsPingIntervalSec: tab.wsPingIntervalSec,
    grpcProtoSource: tab.grpcProtoSource,
    grpcProtoPath: tab.grpcProtoPath,
    grpcImportPaths: tab.grpcImportPaths,
    grpcMethod: tab.grpcMethod,
    grpcBytesBase64: tab.grpcBytesBase64,
    bodyFileName: tab.bodyFileName,
    bodyFileSize: tab.bodyFileSize,
  };
}

/** gRPC metadata text mode: `Key: Value` lines (official), no HTTP builtins. */
function rowsToMetadataText(rows: HeaderEntry[], showEnable?: boolean): string {
  return rows
    .filter((r) => String(r.key || '').trim())
    .map((r) => {
      const line = `${r.key}: ${r.value ?? ''}`;
      return showEnable && r.disabled ? `// ${line}` : line;
    })
    .join('\n');
}

function metadataTextToRows(text: string): HeaderEntry[] {
  return textToParamRows(text);
}

/** Builtins, then custom headers, then the trailing blank — so typing in the last row does not jump. */
export function orderHeadersForEditor(rows: HeaderEntry[]): HeaderEntry[] {
  const builtins: HeaderEntry[] = [];
  const users: HeaderEntry[] = [];
  let blank: HeaderEntry | null = null;
  for (const row of rows) {
    if (!String(row.key || '').trim() && !String(row.value || '').trim()) {
      blank = row;
      continue;
    }
    if (row.internal) builtins.push(row);
    else users.push(row);
  }
  return [...builtins, ...users, blank || { key: '', value: '' }];
}

function expectedMime(bodyType: RestBodyType | undefined): string | null {
  switch (bodyType) {
    case 'json':
      return 'application/json';
    case 'xml':
      return 'application/xml';
    case 'text':
      return 'text/plain';
    case 'urlencoded':
      return 'application/x-www-form-urlencoded';
    case 'form-data':
      return 'multipart/form-data';
    default:
      return null;
  }
}

function mimeConflicts(value: string, expected: string): boolean {
  const v = String(value || '').trim().toLowerCase();
  if (!v || !expected) return false;
  if (expected === 'application/xml') return !(v.includes('application/xml') || v.includes('text/xml'));
  return !v.includes(expected.split(';')[0]);
}

/** Params text mode. Same `Key: Value` / `//` syntax as headers, without injecting builtins. */
export function textToParamRows(text: string): HeaderEntry[] {
  const rows: HeaderEntry[] = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    let disabled = false;
    if (line.startsWith('//')) {
      disabled = true;
      line = line.slice(2).trim();
      if (!line) continue;
    }
    const idx = line.indexOf(':');
    const key = (idx >= 0 ? line.slice(0, idx) : line).trim();
    const value = idx >= 0 ? line.slice(idx + 1).trim() : '';
    if (!key) continue;
    rows.push({ key, value, disabled });
  }
  rows.push({ key: '', value: '' });
  return rows;
}

function withTrailingFormPart(parts: FormDataPart[]): FormDataPart[] {
  const list = parts.length ? parts : [emptyFormPart()];
  const last = list[list.length - 1];
  if (last.key.trim() || last.value || last.fileName) return [...list, emptyFormPart()];
  return list;
}

function readUrlencodeRows(body: string): HeaderEntry[] {
  const raw = String(body || '').trim();
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const rows: HeaderEntry[] = parsed.map((p) => ({
          key: String(p?.key ?? ''),
          value: String(p?.value ?? ''),
          disabled: Boolean(p?.disabled),
        }));
        if (!rows.length || rows[rows.length - 1]?.key || rows[rows.length - 1]?.value) {
          rows.push({ key: '', value: '' });
        }
        return rows.length ? rows : [{ key: '', value: '' }];
      }
    } catch {
      /* encoded string */
    }
  }
  return bodyToUrlencodeRows(body);
}

function formatUrlencodeText(rows: HeaderEntry[]): string {
  return rows
    .filter((r) => String(r.key || '').trim())
    .map((r) => {
      const line = `${r.key}=${r.value ?? ''}`;
      return r.disabled ? `// ${line}` : line;
    })
    .join('\n');
}

function parseUrlencodeText(text: string): HeaderEntry[] {
  const rows: HeaderEntry[] = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    let disabled = false;
    if (line.startsWith('//')) {
      disabled = true;
      line = line.slice(2).trim();
      if (!line) continue;
    }
    const idx = line.indexOf('=');
    const key = (idx >= 0 ? line.slice(0, idx) : line).trim();
    const value = idx >= 0 ? line.slice(idx + 1) : '';
    if (!key) continue;
    rows.push({ key, value, disabled });
  }
  rows.push({ key: '', value: '' });
  return rows;
}

function writeUrlencodeBody(rows: HeaderEntry[]): string {
  const meaningful = rows.filter((r) => String(r.key || '').trim());
  if (meaningful.some((r) => r.disabled)) {
    return JSON.stringify(
      meaningful.map((r) => ({
        key: r.key,
        value: r.value ?? '',
        ...(r.disabled ? { disabled: true } : {}),
      })),
    );
  }
  return urlencodeRowsToBody(meaningful);
}

function escapeHtml(src: string): string {
  return src
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape first, then a small set of markdown replacements. Links only allow safe schemes. */
function basicMarkdownToHtml(src: string): string {
  const fences: string[] = [];
  const inlines: string[] = [];
  let text = escapeHtml(src);
  text = text.replace(/```([\s\S]*?)```/g, (_m, code: string) => {
    const token = `\u0000F${fences.length}\u0000`;
    fences.push(`<pre><code>${code}</code></pre>`);
    return token;
  });
  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const token = `\u0000C${inlines.length}\u0000`;
    inlines.push(`<code>${code}</code>`);
    return token;
  });
  text = text.replace(/^###### (.+)$/gm, '<h6>$1</h6>');
  text = text.replace(/^##### (.+)$/gm, '<h5>$1</h5>');
  text = text.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  text = text.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const href = url.trim();
    if (!/^(https?:|mailto:|\/|#)/i.test(href)) return label;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  text = text.replace(/\n/g, '<br/>');
  text = text.replace(/\u0000C(\d+)\u0000/g, (_m, i: string) => inlines[Number(i)] || '');
  text = text.replace(/\u0000F(\d+)\u0000/g, (_m, i: string) => fences[Number(i)] || '');
  return text;
}

function prettyIfJson(text: string, ct: string): string {
  if (!text) return '';
  if (ct.includes('json') || text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}
