import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Braces,
  ChevronRight,
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  AskableBrandIcon,
  AskableGlyph,
  GLYPH,
  MarkdownDocIcon,
  PdfDocIcon,
  PostmanIcon,
} from '../atoms/AskableIcons';
import {
  DEFAULT_RAW_HTTP_MESSAGE,
  useAppStore,
  type CollectionTabState,
} from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { smartFillHeaders, smartFillParams } from '../../lib/smartFill';
import {
  buildCollectionMarkdown,
  collectionMarkdownToHtml,
} from '../../lib/collectionDoc';
import {
  buildAskableCollectionJSON,
  buildPostmanCollectionJSON,
} from '../../lib/collectionExport';
import { api } from '../../services/api';
import { CodeViewer } from './CodeViewer';
import type { HeaderEntry } from '../../types/models';
import {
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  Input,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';

const COLLECTION_TABLE_SCROLLBAR_OPTIONS = {
  scrollbars: {
    autoHide: 'never' as const,
  },
};

type CreateKind = 'http' | 'raw' | 'ws' | 'grpc';

const CREATE_META: Record<
  CreateKind,
  {
    title: string;
    method: string;
    url: string;
    bodyType?: string;
    body?: string;
    apiKind: 'http' | 'raw' | 'websocket' | 'grpc';
  }
> = {
  http: { title: '新建HTTP', method: 'GET', url: '', apiKind: 'http' },
  raw: {
    title: '新建HTTP报文',
    method: 'GET',
    url: '',
    bodyType: 'raw',
    body: DEFAULT_RAW_HTTP_MESSAGE,
    apiKind: 'raw',
  },
  ws: {
    title: '新建WebSocket',
    method: 'GET',
    url: '',
    bodyType: 'text',
    body: '',
    apiKind: 'websocket',
  },
  grpc: {
    title: '新建gRPC',
    method: 'POST',
    url: '',
    bodyType: 'json',
    body: '{}',
    apiKind: 'grpc',
  },
};

const SUB_TABS: Array<{ id: NonNullable<CollectionTabState['subTab']>; label: string }> = [
  { id: 'overview', label: '概览' },
  { id: 'params', label: '参数' },
  { id: 'headers', label: '请求头' },
  { id: 'script', label: '脚本' },
  { id: 'auth', label: '授权' },
];

const AUTH_OPTIONS = [
  { value: 'none', label: '无' },
  { value: 'basic', label: 'Basic Auth' },
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'apikey', label: 'API Key' },
  { value: 'digest', label: 'Digest Auth' },
];

export const CollectionView: React.FC<{ tab: CollectionTabState }> = ({ tab }) => {
  const updateCollectionTab = useAppStore((s) => s.updateCollectionTab);
  const saveCollectionTab = useAppStore((s) => s.saveCollectionTab);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const showToast = useAppStore((s) => s.showToast);
  const prefs = useAppStore((s) => s.prefs);
  const collections = useWorkspaceStore((s) => s.collections);
  const saveRequest = useWorkspaceStore((s) => s.saveRequest);
  const [editingOverview, setEditingOverview] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [createKind, setCreateKind] = useState<CreateKind | null>(null);
  const [createName, setCreateName] = useState('');
  const [creating, setCreating] = useState(false);
  const subTab = tab.subTab || 'overview';

  const openCreate = (kind: CreateKind) => {
    setCreateKind(kind);
    setCreateName('');
  };

  const closeCreate = () => {
    if (creating) return;
    setCreateKind(null);
    setCreateName('');
  };

  const canCreate = createName.trim().length > 0 && !creating;

  const handleCreate = async () => {
    if (!createKind || !canCreate) return;
    const meta = CREATE_META[createKind];
    const name = createName.trim();
    const savedId = `req_${Date.now()}`;
    setCreating(true);
    try {
      await saveRequest({
        id: savedId,
        folder: tab.folder,
        name,
        method: meta.method,
        url: meta.url,
        body: meta.body || '',
        bodyType: meta.bodyType || 'none',
        apiKind: meta.apiKind,
        params: [{ key: '', value: '' }],
        headers: [],
        authType: 'inherit',
      });
      openNewRestTab({
        title: name,
        method: meta.method,
        url: meta.url,
        body: meta.body || '',
        bodyType: (meta.bodyType as any) || 'none',
        apiKind: meta.apiKind,
        ...(meta.apiKind === 'websocket'
          ? { proxyMode: 'none' as const, wsPingIntervalSec: 30 }
          : null),
        collectionFolder: tab.folder,
        savedRequestId: savedId,
        dirty: false,
      });
      setCreateKind(null);
      setCreateName('');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '创建失败'), { variant: 'error' });
    } finally {
      setCreating(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void saveCollectionTab(tab.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab.id, saveCollectionTab]);

  const folderRequests = useMemo(
    () =>
      collections.filter((r) => {
        const folder = (r.folder || '').trim();
        return folder === tab.folder || folder.startsWith(`${tab.folder}/`);
      }),
    [collections, tab.folder]
  );
  const httpCount = folderRequests.filter((r) => {
    const kind = r.apiKind || 'http';
    if (kind === 'raw' || kind === 'websocket' || kind === 'grpc') return false;
    const m = (r.method || 'GET').toUpperCase();
    return m !== 'WS' && m !== 'GRPC' && !(r.url || '').toLowerCase().startsWith('ws');
  }).length;
  const grpcCount = folderRequests.filter((r) => r.apiKind === 'grpc').length;
  const rawCount = folderRequests.filter((r) => r.apiKind === 'raw').length;
  const wsCount = folderRequests.filter((r) => {
    if (r.apiKind === 'websocket') return true;
    const m = (r.method || '').toUpperCase();
    return m === 'WS' || (r.url || '').toLowerCase().startsWith('ws');
  }).length;

  const setSubTab = (id: NonNullable<CollectionTabState['subTab']>) => {
    updateCollectionTab(tab.id, { subTab: id, dirty: tab.dirty });
  };

  const collectionDocPayload = () =>
    buildCollectionMarkdown({
      name: tab.folder || 'collection',
      overview: tab.overview,
      params: tab.params,
      headers: tab.headers,
      scriptEnabled: tab.scriptEnabled,
      script: tab.script,
      authType: tab.authType,
      authUser: tab.authUser,
      authPass: tab.authPass,
      authToken: tab.authToken,
      authKey: tab.authKey,
      authValue: tab.authValue,
      authApiKeyIn: tab.authApiKeyIn,
      requests: folderRequests,
    });

  const exportSource = () => ({
    name: tab.folder || 'collection',
    overview: tab.overview,
    params: tab.params,
    headers: tab.headers,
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
    requests: folderRequests,
  });

  /** Askable native JSON — versioned collection + full requests (round-trippable). */
  const exportAskable = () => {
    void (async () => {
      const payload = buildAskableCollectionJSON(exportSource());
      const name = `${tab.folder || 'collection'}.json`;
      const ok = await api.saveTextFile(name, JSON.stringify(payload, null, 2));
      if (ok) showToast('已导出 Askable 集合');
    })();
  };

  /** Postman Collection v2.1 JSON (official schema). */
  const exportPostman = () => {
    void (async () => {
      const payload = buildPostmanCollectionJSON(exportSource());
      const name = `${tab.folder || 'collection'}.postman_collection.json`;
      const ok = await api.saveTextFile(name, JSON.stringify(payload, null, 2));
      if (ok) showToast('已导出 Postman 集合');
    })();
  };

  /** Official: click → native Save As with `{collection}.md`, full API docs. */
  const exportMarkdown = () => {
    void (async () => {
      const md = collectionDocPayload();
      const name = `${tab.folder || 'collection'}.md`;
      const ok = await api.saveTextFile(name, md);
      if (ok) showToast('已生成 Markdown 文档');
    })();
  };

  /** Official: click → native Save As with `{collection}.pdf` (macOS HTML→PDF). */
  const exportPdf = () => {
    void (async () => {
      try {
        const md = collectionDocPayload();
        const html = collectionMarkdownToHtml(md);
        const name = `${tab.folder || 'collection'}.pdf`;
        const ok = await api.savePDFFromHTML(name, html);
        if (ok) showToast('已生成 PDF 文档');
      } catch (err: any) {
        showToast(String(err?.message || err || 'PDF 导出失败'), { variant: 'error' });
      }
    })();
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      {/* Title left + Save / More right — hairline under name (official); tabs have none */}
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 36,
          pl: '12px',
          pr: '16px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-panel)',
        }}
      >
        <Box
          component="span"
          sx={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 'var(--fs-lg)',
            color: 'var(--text-primary)',
            fontStyle: tab.dirty ? 'italic' : 'normal',
          }}
          title={tab.folder}
        >
          {tab.folder}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', position: 'relative' }}>
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                disabled={!tab.dirty}
                onClick={() => void saveCollectionTab(tab.id)}
                sx={{
                  ...iconBtnSx(false),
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
              <ButtonBase type="button" onClick={() => setMoreOpen((v) => !v)} sx={iconBtnSx(false)}>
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
                minWidth: 160,
                py: '4px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: 'var(--shadow-popup)',
              }}
              onMouseLeave={() => setMoreOpen(false)}
            >
              {[
                { label: '导出 Askable', fn: exportAskable },
                { label: '导出 Postman', fn: exportPostman },
                { label: '导出 Markdown', fn: exportMarkdown },
              ].map((item) => (
                <ButtonBase
                  key={item.label}
                  type="button"
                  onClick={() => {
                    item.fn();
                    setMoreOpen(false);
                  }}
                  sx={{
                    display: 'flex',
                    width: '100%',
                    justifyContent: 'flex-start',
                    px: '10px',
                    py: '6px',
                    fontSize: 'var(--fs-base)',
                    color: 'var(--text-primary)',
                    '&:hover': { backgroundColor: 'var(--accent)', color: '#fff' },
                  }}
                >
                  {item.label}
                </ButtonBase>
              ))}
            </Box>
          ) : null}
        </Box>
      </Box>

      {/* Like HTTP: tab strip flush left; first label inset via px to align with title (12px). Official: no hairline under tabs. */}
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
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                backgroundColor: 'transparent',
                '&:hover': { color: active ? 'var(--accent)' : 'var(--text-primary)' },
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
              {item.label}
            </ButtonBase>
          );
        })}
      </Box>

      <Box sx={{ flex: '1 1 0%', minHeight: 0, overflow: 'hidden' }}>
        {subTab === 'overview' && (
          <OverviewPane
            tab={tab}
            editing={editingOverview}
            httpCount={httpCount}
            rawCount={rawCount}
            wsCount={wsCount}
            onEdit={() => setEditingOverview(true)}
            onDoneEdit={() => setEditingOverview(false)}
            onChangeOverview={(overview) => updateCollectionTab(tab.id, { overview })}
            onNewHttp={() => openCreate('http')}
            onNewRaw={() => openCreate('raw')}
            onNewWs={() => openCreate('ws')}
            onNewGrpc={() => openCreate('grpc')}
            grpcCount={grpcCount}
            onExportMd={exportMarkdown}
            onExportAskable={exportAskable}
            onExportPostman={exportPostman}
            onExportPdf={exportPdf}
          />
        )}

        {subTab === 'params' && (
          <CollectionKeyValuePane
            title="参数列表"
            rows={tab.params}
            keyPlaceholder="键"
            valuePlaceholder="值"
            smartFillKind="params"
            onChange={(params) => updateCollectionTab(tab.id, { params })}
          />
        )}

        {subTab === 'headers' && (
          <CollectionKeyValuePane
            title="请求头列表"
            rows={tab.headers}
            keyPlaceholder="请求头"
            valuePlaceholder="值"
            smartFillKind="headers"
            onChange={(headers) => updateCollectionTab(tab.id, { headers })}
          />
        )}

        {subTab === 'script' && (
          <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
            <Box
              sx={{
                display: 'flex',
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'space-between',
                height: 36,
                px: '12px',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <Box
                component="label"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: 'var(--fs-base)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Checkbox
                  checked={tab.scriptEnabled}
                  onCheckedChange={(v) => updateCollectionTab(tab.id, { scriptEnabled: Boolean(v) })}
                />
                启用
              </Box>
            </Box>
            <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
              <CodeViewer
                value={tab.script}
                language="python"
                readOnly={false}
                themeMode={prefs.themeMode}
                onChange={(script) => updateCollectionTab(tab.id, { script })}
              />
            </Box>
          </Box>
        )}

        {subTab === 'auth' && (
          <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '16px', gap: '16px' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', minWidth: 72 }}>
                授权类型
              </Box>
              <Select
                value={tab.authType || 'none'}
                onValueChange={(authType) => updateCollectionTab(tab.id, { authType })}
              >
                <SelectTrigger sx={{ height: 32, width: 180 }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AUTH_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Box>

            {(tab.authType === 'none' || !tab.authType) && (
              <Box
                sx={{
                  flex: '1 1 0%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 'var(--fs-base)',
                }}
              >
                未设置任何认证
              </Box>
            )}

            {(tab.authType === 'basic' || tab.authType === 'digest') && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 420 }}>
                <Input
                  value={tab.authUser}
                  onChange={(e) => updateCollectionTab(tab.id, { authUser: e.target.value })}
                  placeholder="用户名"
                  sx={{ height: 32 }}
                />
                <Input
                  type="password"
                  value={tab.authPass}
                  onChange={(e) => updateCollectionTab(tab.id, { authPass: e.target.value })}
                  placeholder="密码"
                  sx={{ height: 32 }}
                />
                {tab.authType === 'digest' ? (
                  <>
                    <Input
                      value={tab.authDigestRealm || ''}
                      onChange={(e) => updateCollectionTab(tab.id, { authDigestRealm: e.target.value })}
                      placeholder="Realm（可选）"
                      sx={{ height: 32 }}
                    />
                    <Input
                      value={tab.authDigestNonce || ''}
                      onChange={(e) => updateCollectionTab(tab.id, { authDigestNonce: e.target.value })}
                      placeholder="Nonce（可选）"
                      sx={{ height: 32 }}
                    />
                    <Input
                      value={tab.authDigestOpaque || ''}
                      onChange={(e) => updateCollectionTab(tab.id, { authDigestOpaque: e.target.value })}
                      placeholder="Opaque（可选）"
                      sx={{ height: 32 }}
                    />
                    <Select
                      value={tab.authDigestAlgorithm || 'auto'}
                      onValueChange={(v) => updateCollectionTab(tab.id, { authDigestAlgorithm: v === 'auto' ? '' : v })}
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
                      onValueChange={(v) => updateCollectionTab(tab.id, { authDigestQop: v === 'auto' ? '' : v })}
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
                  </>
                ) : null}
              </Box>
            )}

            {tab.authType === 'bearer' && (
              <Box sx={{ maxWidth: 520 }}>
                <Input
                  value={tab.authToken}
                  onChange={(e) => updateCollectionTab(tab.id, { authToken: e.target.value })}
                  placeholder="Token"
                  sx={{ height: 32 }}
                />
              </Box>
            )}

            {tab.authType === 'apikey' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 420 }}>
                <Input
                  value={tab.authKey}
                  onChange={(e) => updateCollectionTab(tab.id, { authKey: e.target.value })}
                  placeholder="Key"
                  sx={{ height: 32 }}
                />
                <Input
                  value={tab.authValue}
                  onChange={(e) => updateCollectionTab(tab.id, { authValue: e.target.value })}
                  placeholder="Value"
                  sx={{ height: 32 }}
                />
                <Select
                  value={tab.authApiKeyIn || 'header'}
                  onValueChange={(authApiKeyIn) =>
                    updateCollectionTab(tab.id, { authApiKeyIn: authApiKeyIn as 'header' | 'query' })
                  }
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
            )}
          </Box>
        )}
      </Box>

      <AskableModal
        open={Boolean(createKind)}
        onOpenChange={(o) => {
          if (!o) closeCreate();
        }}
        title={createKind ? CREATE_META[createKind].title : '新建'}
        width={420}
        showClose={false}
        inset={false}
        bodySx={{ px: '18px', pb: '4px', pt: 0 }}
        footerRight={
          <>
            <AskableModalActionButton onClick={closeCreate}>取消</AskableModalActionButton>
            <AskableModalActionButton onClick={() => void handleCreate()} disabled={!canCreate}>
              {creating ? '创建中…' : '完成'}
            </AskableModalActionButton>
          </>
        }
      >
        <Box>
          <Box
            component="label"
            sx={{
              mb: '6px',
              display: 'block',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-secondary)',
            }}
          >
            名称
            <Box component="span" sx={{ color: '#ef4444', ml: '2px' }}>
              *
            </Box>
          </Box>
          <TextInput
            autoFocus
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canCreate) void handleCreate();
            }}
            sx={{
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
            }}
          />
        </Box>
      </AskableModal>
    </Box>
  );
};

const OverviewPane: React.FC<{
  tab: CollectionTabState;
  editing: boolean;
  httpCount: number;
  rawCount: number;
  wsCount: number;
  grpcCount: number;
  onEdit: () => void;
  onDoneEdit: () => void;
  onChangeOverview: (v: string) => void;
  onNewHttp: () => void;
  onNewRaw: () => void;
  onNewWs: () => void;
  onNewGrpc: () => void;
  onExportMd: () => void;
  onExportAskable: () => void;
  onExportPostman: () => void;
  onExportPdf: () => void;
}> = ({
  tab,
  editing,
  httpCount,
  rawCount,
  wsCount,
  grpcCount,
  onEdit,
  onDoneEdit,
  onChangeOverview,
  onNewHttp,
  onNewRaw,
  onNewWs,
  onNewGrpc,
  onExportMd,
  onExportAskable,
  onExportPostman,
  onExportPdf,
}) => (
  <Box sx={{ display: 'flex', height: '100%', minHeight: 0, position: 'relative' }}>
    {/* Vertical split: top flush with title text top; bottom keeps a little space */}
    <Box
      aria-hidden
      sx={{
        position: 'absolute',
        left: 280,
        top: '11px',
        bottom: '18px',
        width: 0,
        borderLeft: '1px solid var(--border-subtle)',
        pointerEvents: 'none',
        zIndex: 1,
      }}
    />
    {/* Official left: API / 生成 / 导出 — title row + hairline share Y with 文档 */}
    <Box
      sx={{
        width: 280,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          height: 36,
          px: '16px',
          fontSize: 'var(--fs-sm)',
          color: 'var(--text-muted)',
          letterSpacing: '0.02em',
        }}
      >
        API
      </Box>
      <Box sx={{ flexShrink: 0, mx: '16px', borderBottom: '1px solid var(--border-subtle)' }} />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
        <Box sx={{ px: '16px', pt: '10px', pb: '16px' }}>
          <OverviewCard
            icon={<AskableGlyph code={GLYPH.API_HTTP} size={15} />}
            title="HTTP"
            subtitle={`总计 ${httpCount} 个请求`}
            trailing="plus"
            onClick={onNewHttp}
          />
          <OverviewCard
            icon={<AskableGlyph code={GLYPH.API_RAW} size={15} />}
            title="HTTP (Raw)"
            subtitle={`总计 ${rawCount} 个请求`}
            trailing="plus"
            onClick={onNewRaw}
          />
          <OverviewCard
            icon={<AskableGlyph code={GLYPH.API_WEBSOCKET} size={15} />}
            title="WebSocket"
            subtitle={`总计 ${wsCount} 个请求`}
            trailing="plus"
            onClick={onNewWs}
          />
          <OverviewCard
            icon={<AskableGlyph code={GLYPH.API_GRPC} size={15} />}
            title="gRPC"
            subtitle={`总计 ${grpcCount} 个请求`}
            trailing="plus"
            onClick={onNewGrpc}
          />

          <SectionTitle sx={{ mt: '20px' }}>生成</SectionTitle>
          <OverviewCard
            icon={<MarkdownDocIcon size={15} />}
            title="Markdown文档"
            subtitle="包含全部API的完整Markdown文档"
            trailing="chevron"
            onClick={onExportMd}
          />
          <OverviewCard
            icon={<PdfDocIcon size={15} />}
            title="PDF文档"
            subtitle="包含全部API的完整PDF文档"
            trailing="chevron"
            onClick={onExportPdf}
          />

          <SectionTitle sx={{ mt: '20px' }}>导出</SectionTitle>
          <OverviewCard
            icon={<AskableBrandIcon size={18} />}
            title="Askable文件"
            subtitle="Askable 格式的集合文件"
            trailing="chevron"
            onClick={onExportAskable}
          />
          <OverviewCard
            icon={<PostmanIcon size={18} />}
            title="Postman文件"
            subtitle="Postman 格式的集合文件"
            trailing="chevron"
            onClick={onExportPostman}
          />
        </Box>
      </Scrollbar>
    </Box>

    {/* Official right: 文档 + pencil — same 36px title + hairline Y as API */}
    <Box
      sx={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: '0%',
        minWidth: 0,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'space-between',
          height: 36,
          px: '16px',
        }}
      >
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          文档
        </Box>
        <ButtonBase
          type="button"
          onClick={editing ? onDoneEdit : onEdit}
          sx={iconBtnSx(false)}
          title={editing ? '完成' : '编辑'}
        >
          <Pencil size={ICON_SM} />
        </ButtonBase>
      </Box>
      <Box sx={{ flexShrink: 0, mx: '16px', borderBottom: '1px solid var(--border-subtle)' }} />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
        <Box sx={{ px: '16px', py: '20px', height: editing ? '100%' : 'auto' }}>
          {editing ? (
            <Box
              component="textarea"
              value={tab.overview}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChangeOverview(e.target.value)}
              sx={{
                width: '100%',
                minHeight: '100%',
                resize: 'none',
                border: '1px solid var(--border-subtle)',
                borderRadius: '4px',
                backgroundColor: 'var(--bg-input)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-base)',
                lineHeight: 1.6,
                p: '12px',
                outline: 'none',
                '&:focus': { borderColor: 'var(--accent)' },
              }}
            />
          ) : (
            <MarkdownLite text={tab.overview} />
          )}
        </Box>
      </Scrollbar>
    </Box>
  </Box>
);

const CollectionKeyValuePane: React.FC<{
  title: string;
  rows: HeaderEntry[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  smartFillKind: 'params' | 'headers';
  onChange: (rows: HeaderEntry[]) => void;
}> = ({ title, rows, keyPlaceholder, valuePlaceholder, smartFillKind, onChange }) => {
  const showToast = useAppStore((s) => s.showToast);
  const list = ensureTrailing(rows);

  const patchRow = (index: number, patch: Partial<HeaderEntry>) => {
    const next = list.map((r, i) => (i === index ? { ...r, ...patch } : r));
    onChange(trimTrailing(next));
  };

  const smartFill = () => {
    const filled =
      smartFillKind === 'headers' ? smartFillHeaders(rows) : smartFillParams(rows);
    onChange(trimTrailing(ensureTrailing(filled.next)));
    showToast(filled.added > 0 ? `已智能填充 ${filled.added} 项` : '无需填充');
  };

  const copyAll = () => {
    const text = rows
      .filter((r) => r.key.trim() && !r.disabled)
      .map((r) => `${r.key}: ${r.value ?? ''}`)
      .join('\n');
    void navigator.clipboard.writeText(text);
    showToast('已复制');
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', p: '12px', gap: '8px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          {title}
        </Box>
        <Box sx={{ display: 'flex', gap: '2px' }}>
          <ToolIcon title="智能填充" onClick={smartFill}>
            <Wand2 size={ICON_SM} />
          </ToolIcon>
          <ToolIcon
            title="JSON"
            onClick={() => {
              const obj: Record<string, string> = {};
              for (const r of rows) {
                if (r.key.trim() && !r.disabled) obj[r.key] = r.value || '';
              }
              void navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
              showToast('已复制为 JSON');
            }}
          >
            <Braces size={ICON_SM} />
          </ToolIcon>
          <ToolIcon title="复制" onClick={copyAll}>
            <Copy size={ICON_SM} />
          </ToolIcon>
          <ToolIcon title="清空" onClick={() => onChange([{ key: '', value: '' }])}>
            <Trash2 size={ICON_SM} />
          </ToolIcon>
        </Box>
      </Box>
      <Box
        sx={{
          flex: '1 1 0%',
          minHeight: 0,
          border: '1px solid var(--border-subtle)',
          borderRadius: '4px',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-panel-alt)',
        }}
      >
        <Scrollbar scrollX={false} defer={false} options={COLLECTION_TABLE_SCROLLBAR_OPTIONS} sx={{ height: '100%', width: '100%' }}>
          {list.map((row, i) => (
            <Box
              key={i}
              sx={{
                display: 'grid',
                gridTemplateColumns: '28px 1fr 1fr 28px',
                alignItems: 'center',
                borderBottom: '1px solid var(--border-subtle)',
                opacity: row.disabled ? 0.45 : 1,
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <Checkbox
                  checked={!row.disabled}
                  onCheckedChange={(v) => patchRow(i, { disabled: !v })}
                />
              </Box>
              <Input
                value={row.key}
                placeholder={`${keyPlaceholder} ${i + 1}`}
                onChange={(e) => patchRow(i, { key: e.target.value })}
                sx={cellInputSx}
              />
              <Input
                value={row.value || ''}
                placeholder={`${valuePlaceholder} ${i + 1}`}
                onChange={(e) => patchRow(i, { value: e.target.value })}
                sx={{ ...cellInputSx, borderLeft: '1px solid var(--border-subtle)' }}
              />
              <ButtonBase
                type="button"
                onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
                sx={{ color: 'var(--text-muted)', height: 34, '&:hover': { color: '#fca5a5' } }}
              >
                <Trash2 size={14} />
              </ButtonBase>
            </Box>
          ))}
        </Scrollbar>
      </Box>
    </Box>
  );
};

const OverviewCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  trailing: 'plus' | 'chevron';
  onClick: () => void;
}> = ({ icon, title, subtitle, trailing, onClick }) => (
  <Box
    sx={{
      display: 'flex',
      width: '100%',
      alignItems: 'center',
      gap: '10px',
      mb: '8px',
      px: '10px',
      py: '10px',
      borderRadius: '6px',
      border: '1px solid var(--border-subtle)',
      backgroundColor: 'var(--bg-panel-alt)',
      textAlign: 'left',
      cursor: 'default',
      userSelect: 'none',
    }}
  >
    <Box
      sx={{
        width: 28,
        height: 28,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '6px',
        border: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-panel)',
        color: 'var(--text-secondary)',
      }}
    >
      {icon}
    </Box>
    <Box sx={{ flex: '1 1 0%', minWidth: 0 }}>
      <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)', lineHeight: 1.3 }}>{title}</Box>
      <Box
        sx={{
          mt: '2px',
          fontSize: 'var(--fs-xs)',
          color: 'var(--text-muted)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {subtitle}
      </Box>
    </Box>
    <ButtonBase
      type="button"
      onClick={onClick}
      title={trailing === 'plus' ? '新建' : '打开'}
      sx={{
        width: 28,
        height: 28,
        flexShrink: 0,
        borderRadius: '50%',
        color: 'var(--text-muted)',
        '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
      }}
    >
      {trailing === 'plus' ? <Plus size={14} /> : <ChevronRight size={14} />}
    </ButtonBase>
  </Box>
);

const SectionTitle: React.FC<{ children: React.ReactNode; sx?: Record<string, unknown> }> = ({
  children,
  sx,
}) => (
  <Box
    sx={{
      mb: '10px',
      pb: '8px',
      borderBottom: '1px solid var(--border-subtle)',
      fontSize: 'var(--fs-sm)',
      color: 'var(--text-muted)',
      letterSpacing: '0.02em',
      ...sx,
    }}
  >
    {children}
  </Box>
);

const ToolIcon: React.FC<{ title: string; onClick: () => void; children: React.ReactNode }> = ({
  title,
  onClick,
  children,
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <ButtonBase type="button" onClick={onClick} sx={iconBtnSx(false)} title={title}>
        {children}
      </ButtonBase>
    </TooltipTrigger>
    <TooltipContent>{title}</TooltipContent>
  </Tooltip>
);

function iconBtnSx(accent: boolean) {
  return {
    width: 28,
    height: 28,
    borderRadius: '4px',
    color: accent ? 'var(--accent)' : 'var(--text-secondary)',
    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  } as const;
}

const cellInputSx = {
  height: 34,
  border: 'none',
  borderRadius: 0,
  backgroundColor: 'transparent',
  px: '10px',
  '&:focus': { outline: 'none', boxShadow: 'none' },
} as const;

function ensureTrailing(rows: HeaderEntry[]): HeaderEntry[] {
  const list = rows.length ? [...rows] : [{ key: '', value: '' }];
  const last = list[list.length - 1];
  if (last.key.trim() || String(last.value || '').trim()) return [...list, { key: '', value: '' }];
  return list;
}

function trimTrailing(rows: HeaderEntry[]): HeaderEntry[] {
  const list = [...rows];
  while (
    list.length > 1 &&
    !list[list.length - 1].key.trim() &&
    !String(list[list.length - 1].value || '').trim()
  ) {
    list.pop();
  }
  return ensureTrailing(list);
}

/** Inline markdown: **bold**, *italic*, `code`, [label](url). */
function renderInlineMd(src: string): React.ReactNode[] {
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\))/g;
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(src))) {
    if (m.index > last) nodes.push(src.slice(last, m.index));
    const token = m[0];
    if (token.startsWith('**')) {
      nodes.push(
        <Box key={key++} component="strong" sx={{ fontWeight: 700, color: 'var(--text-primary)' }}>
          {token.slice(2, -2)}
        </Box>,
      );
    } else if (token.startsWith('*')) {
      nodes.push(
        <Box key={key++} component="em" sx={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </Box>,
      );
    } else if (token.startsWith('`')) {
      nodes.push(
        <Box
          key={key++}
          component="code"
          sx={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.92em',
            px: '4px',
            py: '1px',
            borderRadius: '3px',
            backgroundColor: 'var(--bg-hover)',
            color: 'var(--text-primary)',
          }}
        >
          {token.slice(1, -1)}
        </Box>,
      );
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (link) {
        const href = link[2];
        nodes.push(
          <Box
            key={key++}
            component="a"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              void api.openExternalURL(href);
            }}
            sx={{
              color: 'var(--accent)',
              textDecoration: 'none',
              cursor: 'pointer',
              '&:hover': { opacity: 0.9 },
            }}
          >
            {link[1]}
          </Box>,
        );
      } else {
        nodes.push(token);
      }
    }
    last = m.index + token.length;
  }
  if (last < src.length) nodes.push(src.slice(last));
  return nodes;
}

/** Official-style markdown preview for collection overview. */
function MarkdownLite({ text }: { text: string }) {
  const lines = String(text || '').split('\n');
  return (
    <Box sx={{ maxWidth: 720, color: 'var(--text-primary)', lineHeight: 1.7, fontSize: 'var(--fs-base)' }}>
      {lines.map((line, i) => {
        if (line.startsWith('# ')) {
          return (
            <Box
              key={i}
              component="h1"
              sx={{ fontSize: '1.35rem', fontWeight: 700, mb: '12px', mt: i ? '16px' : 0 }}
            >
              {renderInlineMd(line.slice(2))}
            </Box>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <Box key={i} component="h2" sx={{ fontSize: '1.1rem', fontWeight: 650, mb: '8px', mt: '16px' }}>
              {renderInlineMd(line.slice(3))}
            </Box>
          );
        }
        if (line.startsWith('- ')) {
          return (
            <Box
              key={i}
              sx={{ display: 'flex', gap: '8px', pl: '4px', mb: '4px', color: 'var(--text-secondary)' }}
            >
              <Box component="span">•</Box>
              <Box component="span">{renderInlineMd(line.slice(2))}</Box>
            </Box>
          );
        }
        if (!line.trim()) return <Box key={i} sx={{ height: 8 }} />;
        return (
          <Box key={i} sx={{ mb: '4px', color: 'var(--text-secondary)' }}>
            {renderInlineMd(line)}
          </Box>
        );
      })}
    </Box>
  );
}
