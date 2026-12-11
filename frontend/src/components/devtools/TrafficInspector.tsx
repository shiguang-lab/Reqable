import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import type { SxProps, Theme } from '@mui/material/styles';
import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  MoreHorizontal,
  Search,
  Sparkles,
  WrapText,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { formatBytes, formatProtocolLabel, MethodPill, ProtocolPill, StatusPill } from '../atoms/Badges';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  AskableModal,
  AskableModalActionButton,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Scrollbar,
} from '../ui';
import { CodeViewer } from './CodeViewer';
import {
  buildRawHttpBytes,
  formatBytesToHexDump,
  HexViewer,
  parseHexDumpBytes,
} from './HexViewer';
import type { HeaderEntry, TrafficRecord } from '../../types/models';

type BodyFormat = 'json' | 'tree' | 'raw' | 'hex';

function parseQueryParams(rawUrl: string): { key: string; value: string }[] {
  try {
    const u = new URL(rawUrl);
    const out: { key: string; value: string }[] = [];
    u.searchParams.forEach((v, k) => out.push({ key: k, value: v }));
    return out;
  } catch {
    return [];
  }
}

function parseCookies(headers: HeaderEntry[]): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const h of headers) {
    if (h.key.toLowerCase() !== 'cookie') continue;
    for (const part of h.value.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        out.push({
          key: part.slice(0, idx).trim(),
          value: part.slice(idx + 1).trim(),
        });
      }
    }
  }
  return out;
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatTimestamp(ms: number): string {
  if (!ms || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function estimateHeadersBytes(headers: HeaderEntry[] | undefined): number {
  if (!headers || headers.length === 0) return 0;
  const encoder = new TextEncoder();
  let total = 0;
  for (const h of headers) {
    total += encoder.encode(`${h.key}: ${h.value}\r\n`).length;
  }
  return total;
}

const ColoredURL: React.FC<{ url: string; themeMode: 'dark' | 'light'; clamp?: boolean }> = ({
  url,
  themeMode,
  clamp = false,
}) => {
  const isDark = themeMode === 'dark';
  const cls: SxProps<Theme>[] = [
    {
      fontFamily: 'var(--font-mono)',
      fontVariantNumeric: 'tabular-nums',
      wordBreak: 'break-all',
      fontSize: 'var(--fs-base)',
      lineHeight: 1.45,
    },
    clamp
      ? {
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }
      : { userSelect: 'text' },
  ];
  try {
    const u = new URL(url);
    return (
      <Box component="span" sx={cls as SxProps<Theme>}>
        <Box component="span" sx={isDark ? { color: '#5ec269' } : { color: '#16a34a' }}>{u.protocol}//</Box>
        <Box component="span" sx={isDark ? { color: '#ef5b78' } : { color: '#dc2626' }}>{u.host}</Box>
        <Box component="span" sx={isDark ? { color: '#4eb5f5' } : { color: '#2563eb' }}>{u.pathname}</Box>
        {u.search && <Box component="span" sx={isDark ? { color: '#eab242' } : { color: '#b45309' }}>{u.search}</Box>}
      </Box>
    );
  } catch {
    return (
      <Box component="span" sx={[...cls, { color: 'var(--text-primary)' }] as SxProps<Theme>}>{url}</Box>
    );
  }
};

function normalizeRawProtocolLine(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(/^(h2|HTTP\/2\.0)(\s+\d{3})/i, 'HTTP/2$2')
    .replace(/^(h3|HTTP\/3\.0)(\s+\d{3})/i, 'HTTP/3$2')
    .replace(/^([A-Z]+\s+\S+\s+)(h2|HTTP\/2\.0)(\r?\n|$)/i, '$1HTTP/2$3')
    .replace(/^([A-Z]+\s+\S+\s+)(h3|HTTP\/3\.0)(\r?\n|$)/i, '$1HTTP/3$3');
}

export const TrafficInspector: React.FC = () => {
  const detail = useAppStore((s) => s.selectedDetail);
  const prefs = useAppStore((s) => s.prefs);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setEditReplayRecord = useAppStore((s) => s.setEditReplayRecord);
  const showToast = useAppStore((s) => s.showToast);

  const [reqTab, setReqTab] = useState('overview');
  const [respTab, setRespTab] = useState('raw');
  const [reqRawMode, setReqRawMode] = useState<'raw' | 'hex'>('raw');
  const [respRawMode, setRespRawMode] = useState<'raw' | 'hex'>('raw');
  const [respBodyMode, setRespBodyMode] = useState<BodyFormat>('json');
  const [reqBodyMode, setReqBodyMode] = useState<BodyFormat>('json');
  const [wrap, setWrap] = useState(true);
  const [maximizedPane, setMaximizedPane] = useState<'none' | 'req' | 'resp'>('none');
  const [menuOpen, setMenuOpen] = useState<'req' | 'resp' | null>(null);
  const [urlModalOpen, setUrlModalOpen] = useState(false);

  // Raw search (request & response)
  const [reqRawSearchOpen, setReqRawSearchOpen] = useState(false);
  const [reqRawSearchQuery, setReqRawSearchQuery] = useState('');
  const [respRawSearchOpen, setRespRawSearchOpen] = useState(false);
  const [respRawSearchQuery, setRespRawSearchQuery] = useState('');

  const queryParams = useMemo(() => (detail ? parseQueryParams(detail.url) : []), [detail]);
  const cookies = useMemo(() => (detail ? parseCookies(detail.reqHeaders ?? []) : []), [detail]);

  const reqRawBytes = useMemo(
    () => (detail ? buildRawHttpBytes(detail.reqRaw, detail.reqBodyHex) : new Uint8Array(0)),
    [detail]
  );
  const respRawBytes = useMemo(
    () => (detail ? buildRawHttpBytes(detail.respRaw, detail.respBodyHex) : new Uint8Array(0)),
    [detail]
  );

  if (!detail) {
    return (
      <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
        <Box sx={{ display: 'flex', height: '30px', flexShrink: 0, alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.75rem' }}>
          <ButtonBase
            type="button"
            title="关闭"
            onClick={() => setInspectorOpen(false)}
            sx={{ display: 'inline-flex', height: '1.25rem', width: '1.25rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
          >
            <X size={ICON_SM} />
          </ButtonBase>
        </Box>
        <Box sx={{ flex: '1 1 0%' }} />
      </Box>
    );
  }

  const copyText = (txt: string, label: string) => {
    void navigator.clipboard.writeText(txt);
    showToast(`已复制${label}`);
  };

  // Horizontal main window -> Inspector stacked top(request) / bottom(response)
  // Vertical main window -> Inspector side-by-side left(request) / right(response)
  const inspectorOrientation = prefs.splitDirection === 'vertical' ? 'horizontal' : 'vertical';

  const PaneMoreMenu: React.FC<{ pane: 'req' | 'resp' }> = ({ pane }) => (
    <Box sx={{ position: 'relative' }}>
      <ButtonBase
        type="button"
        title="更多操作"
        onClick={() => setMenuOpen((m) => (m === pane ? null : pane))}
        sx={{ display: 'inline-flex', height: '1.25rem', width: '1.25rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
      >
        <MoreHorizontal size={ICON_SM} />
      </ButtonBase>
      {menuOpen === pane && (
        <Box
          onMouseLeave={() => setMenuOpen(null)}
          sx={{ position: 'absolute', right: '0px', top: '1.5rem', zIndex: '1200', width: '144px', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)', p: '0.25rem', boxShadow: 'var(--shadow-popup)' }}
        >
          <ButtonBase
            type="button"
            onClick={() => {
              setMaximizedPane(pane === 'req' ? 'resp' : 'req');
              setMenuOpen(null);
            }}
            sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' } }}
          >
            收起当前面板
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={() => {
              setMaximizedPane('none');
              setMenuOpen(null);
            }}
            sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' } }}
          >
            恢复双栏展开
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={() => {
              setMaximizedPane((p) => (p === pane ? 'none' : pane));
              setMenuOpen(null);
            }}
            sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' } }}
          >
            {maximizedPane === pane ? '退出最大化' : '最大化'}
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={() => {
              setEditReplayRecord(detail);
              setMenuOpen(null);
            }}
            sx={{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', borderRadius: '4px', px: '0.625rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--accent)', color: '#ffffff' } }}
          >
            编辑与重发
          </ButtonBase>
        </Box>
      )}
    </Box>
  );

  const reqRawText = normalizeRawProtocolLine(detail.reqRaw || '');
  const reqRawCopyPayload = reqRawMode === 'hex' ? formatBytesToHexDump(reqRawBytes) : reqRawText;

  const effectiveReqTab =
    (reqTab === 'params' && queryParams.length === 0) ||
    (reqTab === 'cookies' && cookies.length === 0) ||
    (reqTab === 'rules' && (detail.matchedRules?.length ?? 0) === 0)
      ? 'overview'
      : reqTab;

  const effectiveRespTab =
    respTab === 'ws' && detail.mediaCategory !== 'websocket' && (detail.wsFrames?.length ?? 0) === 0
      ? 'raw'
      : respTab;

  const reqPanel = (
    <Tabs value={effectiveReqTab} onValueChange={setReqTab} sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      <Box sx={{ display: 'flex', height: '30px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel)', px: '0.625rem' }}>
        <TabsList>
          <TabsTrigger value="overview">总览</TabsTrigger>
          <TabsTrigger value="raw">原始</TabsTrigger>
          {queryParams.length > 0 && (
            <TabsTrigger value="params">参数({queryParams.length})</TabsTrigger>
          )}
          <TabsTrigger value="headers">请求头({detail.reqHeaders?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="body">请求体</TabsTrigger>
          {cookies.length > 0 && (
            <TabsTrigger value="cookies">Cookies({cookies.length})</TabsTrigger>
          )}
          {(detail.matchedRules?.length ?? 0) > 0 && (
            <TabsTrigger value="rules">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--accent)' }}>
                <Sparkles size={ICON_SM} />
                拦截器({detail.matchedRules!.length})
              </Box>
            </TabsTrigger>
          )}
        </TabsList>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          <MethodPill method={detail.method} />
          <PaneMoreMenu pane="req" />
          {inspectorOrientation === 'vertical' && (
            <ButtonBase
              type="button"
              title="关闭"
              onClick={() => setInspectorOpen(false)}
              sx={{ display: 'inline-flex', height: '1.25rem', width: '1.25rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
            >
              <X size={ICON_SM} />
            </ButtonBase>
          )}
        </Box>
      </Box>

      <TabsContent value="overview" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <Box
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            const target = e.target as HTMLElement;
            if (target.closest('button')) return;
            spawnRipple(e);
          }}
          onClick={() => setUrlModalOpen(true)}
          title="点击查看完整 URL"
          sx={{ position: 'relative', display: 'flex', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', overflow: 'hidden', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.75rem', py: '0.625rem', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
        >
          <Box sx={{ minWidth: 0, flex: '1 1 0%' }}>
            <ColoredURL url={detail.url} themeMode={prefs.themeMode} clamp />
          </Box>
          <Button
            variant="ghost"
            size="icon-sm"
            title="复制 URL"
            onClick={(e) => {
              e.stopPropagation();
              copyText(detail.url, ' URL');
            }}
          >
            <Copy size={ICON_SM} />
          </Button>
        </Box>
        <OverviewPane key={detail.id} detail={detail} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="raw" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', height: '28px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.625rem' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {(['raw', 'hex'] as const).map((m) => (
              <ButtonBase
                key={m}
                type="button"
                onClick={() => setReqRawMode(m)}
                sx={[{ cursor: 'pointer', borderRadius: '4px', px: '0.5rem', py: '0.125rem', fontSize: 'var(--fs-sm)' }, reqRawMode === m ? { backgroundColor: 'var(--bg-active)', fontWeight: 500, color: 'var(--text-primary)' } : { color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
              >
                {m === 'raw' ? 'Text' : 'Hex'}
              </ButtonBase>
            ))}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {reqRawSearchOpen && (
              <TextInput
                value={reqRawSearchQuery}
                onChange={(e) => setReqRawSearchQuery(e.target.value)}
                placeholder="查找..."
                sx={{ height: '1.25rem', width: '8rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.375rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}
              />
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="查找内容"
              onClick={() => setReqRawSearchOpen((v) => !v)}
              sx={[reqRawSearchOpen && { color: 'var(--accent)' }]}
            >
              <Search size={ICON_SM} />
            </Button>
            {reqRawMode === 'raw' && (
              <Button
                variant="ghost"
                size="icon-sm"
                title="自动换行"
                onClick={() => setWrap((w) => !w)}
                sx={[wrap && { color: 'var(--accent)' }]}
              >
                <WrapText size={ICON_SM} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="复制原始请求"
              onClick={() => copyText(reqRawCopyPayload, '原始请求')}
            >
              <Copy size={ICON_SM} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="保存到文件"
              onClick={() => downloadText(`request-raw-${detail.sequence}.txt`, reqRawCopyPayload)}
            >
              <Download size={ICON_SM} />
            </Button>
          </Box>
        </Box>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
          {reqRawMode === 'hex' ? (
            <HexViewer bytes={reqRawBytes} searchQuery={reqRawSearchQuery} themeMode={prefs.themeMode} />
          ) : (
            <CodeViewer
              value={
                reqRawSearchQuery
                  ? reqRawText
                      .split('\n')
                      .filter((l) => l.toLowerCase().includes(reqRawSearchQuery.toLowerCase()))
                      .join('\n') || reqRawText
                  : reqRawText
              }
              language="http"
              wrap={wrap}
              themeMode={prefs.themeMode}
            />
          )}
        </Box>
      </TabsContent>

      <TabsContent value="params" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <KeyValueTable key={detail.id} rows={queryParams} emptyLabel="无查询参数" themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="headers" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <HeadersTable key={detail.id} headers={detail.reqHeaders ?? []} themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="body">
        <BodyInspector
          text={detail.reqBodyText ?? ''}
          hex={detail.reqBodyHex ?? ''}
          isBinary={detail.reqIsBinary}
          contentType={detail.reqContentType ?? detail.contentType ?? ''}
          mode={reqBodyMode}
          onModeChange={setReqBodyMode}
          wrap={wrap}
          onToggleWrap={() => setWrap((w) => !w)}
          themeMode={prefs.themeMode}
          onCopy={(t) => copyText(t, '请求体')}
          filename={`request-${detail.sequence}.txt`}
        />
      </TabsContent>

      <TabsContent value="cookies" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <KeyValueTable key={detail.id} rows={cookies} emptyLabel="无 Cookie" themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="rules" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <MatchedRulesPane detail={detail} />
      </TabsContent>
    </Tabs>
  );

  const respContentRawText = normalizeRawProtocolLine(detail.respRaw || detail.errorMessage || '');
  const respRawCopyPayload =
    respRawMode === 'hex' ? formatBytesToHexDump(respRawBytes) : respContentRawText;

  const respPanel = (
    <Tabs value={effectiveRespTab} onValueChange={setRespTab} sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}>
      <Box sx={{ display: 'flex', height: '30px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel)', px: '0.625rem' }}>
        <TabsList>
          <TabsTrigger value="raw">原始</TabsTrigger>
          <TabsTrigger value="headers">响应头({detail.respHeaders?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="body">响应体</TabsTrigger>
          {(detail.mediaCategory === 'websocket' || (detail.wsFrames?.length ?? 0) > 0) && (
            <TabsTrigger value="ws">消息({detail.wsFrames?.length ?? 0})</TabsTrigger>
          )}
        </TabsList>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          <ProtocolPill protocol={detail.protocol} />
          <StatusPill code={detail.statusCode} />
          <PaneMoreMenu pane="resp" />
          {inspectorOrientation === 'horizontal' && (
            <ButtonBase
              type="button"
              title="关闭"
              onClick={() => setInspectorOpen(false)}
              sx={{ display: 'inline-flex', height: '1.25rem', width: '1.25rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
            >
              <X size={ICON_SM} />
            </ButtonBase>
          )}
        </Box>
      </Box>

      <TabsContent value="raw" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', height: '28px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.625rem' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {(['raw', 'hex'] as const).map((m) => (
              <ButtonBase
                key={m}
                type="button"
                onClick={() => setRespRawMode(m)}
                sx={[{ cursor: 'pointer', borderRadius: '4px', px: '0.5rem', py: '0.125rem', fontSize: 'var(--fs-sm)' }, respRawMode === m ? { backgroundColor: 'var(--bg-active)', fontWeight: 500, color: 'var(--text-primary)' } : { color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
              >
                {m === 'raw' ? 'Text' : 'Hex'}
              </ButtonBase>
            ))}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {respRawSearchOpen && (
              <TextInput
                value={respRawSearchQuery}
                onChange={(e) => setRespRawSearchQuery(e.target.value)}
                placeholder="查找..."
                sx={{ height: '1.25rem', width: '8rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.375rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}
              />
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="查找内容"
              onClick={() => setRespRawSearchOpen((v) => !v)}
              sx={[respRawSearchOpen && { color: 'var(--accent)' }]}
            >
              <Search size={ICON_SM} />
            </Button>
            {respRawMode === 'raw' && (
              <Button
                variant="ghost"
                size="icon-sm"
                title="自动换行"
                onClick={() => setWrap((w) => !w)}
                sx={[wrap && { color: 'var(--accent)' }]}
              >
                <WrapText size={ICON_SM} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="复制原始响应"
              onClick={() => copyText(respRawCopyPayload, '原始响应')}
            >
              <Copy size={ICON_SM} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="保存到文件"
              onClick={() => downloadText(`response-raw-${detail.sequence}.txt`, respRawCopyPayload)}
            >
              <Download size={ICON_SM} />
            </Button>
          </Box>
        </Box>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
          {respRawMode === 'hex' ? (
            <HexViewer bytes={respRawBytes} searchQuery={respRawSearchQuery} themeMode={prefs.themeMode} />
          ) : (
            <CodeViewer
              value={
                respRawSearchQuery
                  ? respContentRawText
                      .split('\n')
                      .filter((l) => l.toLowerCase().includes(respRawSearchQuery.toLowerCase()))
                      .join('\n') || respContentRawText
                  : respContentRawText
              }
              language="http"
              wrap={wrap}
              themeMode={prefs.themeMode}
            />
          )}
        </Box>
      </TabsContent>

      <TabsContent value="headers" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <HeadersTable key={detail.id} headers={detail.respHeaders ?? []} themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="body">
        <BodyInspector
          text={detail.respBodyText ?? ''}
          hex={detail.respBodyHex ?? ''}
          isBinary={detail.respIsBinary}
          contentType={detail.contentType ?? ''}
          mode={respBodyMode}
          onModeChange={setRespBodyMode}
          wrap={wrap}
          onToggleWrap={() => setWrap((w) => !w)}
          themeMode={prefs.themeMode}
          onCopy={(t) => copyText(t, '响应体')}
          filename={`response-${detail.sequence}.${detail.mediaCategory === 'json' ? 'json' : 'txt'}`}
        />
      </TabsContent>

      {(detail.mediaCategory === 'websocket' || (detail.wsFrames?.length ?? 0) > 0) && (
        <TabsContent value="ws" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' }, p: '0.625rem' }}>
          {!detail.wsFrames || detail.wsFrames.length === 0 ? (
            <Box sx={{ py: '2.5rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>暂无 WebSocket 消息帧</Box>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {detail.wsFrames.map((f) => (
                <Box
                  key={f.seq}
                  sx={{ borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', px: '0.625rem', py: '0.375rem', fontSize: 'var(--fs-base)' }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                    <Box component="span" sx={f.direction === 'send' ? { fontWeight: 500, color: 'var(--accent)' } : { fontWeight: 500, color: 'var(--askable-green)' }}>
                      {f.direction === 'send' ? '↑ 发送' : '↓ 接收'} · {f.opcode}
                    </Box>
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>{f.size} B</Box>
                  </Box>
                  <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', mt: '0.25rem', wordBreak: 'break-all', whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>
                    {f.payloadText || f.payloadHex || '(empty)'}
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </TabsContent>
      )}
    </Tabs>
  );

  const urlDialog = (
    <AskableModal
      open={urlModalOpen}
      onOpenChange={setUrlModalOpen}
      title="URL"
      width={500}
      footerRight={
        <>
          <AskableModalActionButton onClick={() => copyText(detail.url, ' URL')}>
            复制
          </AskableModalActionButton>
          <AskableModalActionButton onClick={() => setUrlModalOpen(false)}>
            关闭
          </AskableModalActionButton>
        </>
      }
    >
      <Scrollbar scrollX={false} defer={false} sx={{ maxHeight: '300px', p: '0.75rem' }}>
        <ColoredURL url={detail.url} themeMode={prefs.themeMode} />
      </Scrollbar>
    </AskableModal>
  );

  if (maximizedPane === 'req') {
    return (
      <Box sx={{ height: '100%' }}>
        {reqPanel}
        {urlDialog}
      </Box>
    );
  }
  if (maximizedPane === 'resp') {
    return (
      <Box sx={{ height: '100%' }}>
        {respPanel}
        {urlDialog}
      </Box>
    );
  }

  return (
    <>
      <ResizablePanelGroup orientation={inspectorOrientation}>
        <ResizablePanel defaultSize="48%" minSize={160}>
          {reqPanel}
        </ResizablePanel>
        <ResizableHandle orientation={inspectorOrientation} />
        <ResizablePanel defaultSize="52%" minSize={160}>
          {respPanel}
        </ResizablePanel>
      </ResizablePanelGroup>
      {urlDialog}
    </>
  );
};

const CollapsibleSection: React.FC<{
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Box>
      <ButtonBase
        type="button"
        onClick={() => setOpen((v) => !v)}
        sx={{ display: 'flex', height: '26px', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: '0.5px', borderTopStyle: 'solid', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-btn-neutral)', px: '0.75rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--text-primary)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { filter: 'brightness(105%)' } }}
      >
        <Box component="span">{title}</Box>
        {open ? (
          <ChevronDown size={ICON_SM} style={{ color: 'var(--text-secondary)' }} />
        ) : (
          <ChevronRight size={ICON_SM} style={{ color: 'var(--text-secondary)' }} />
        )}
      </ButtonBase>
      {open && <Box>{children}</Box>}
    </Box>
  );
};

function spawnRipple(e: React.MouseEvent<HTMLElement>) {
  const host = e.currentTarget;
  const rect = host.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
  const diameter = radius * 2;
  const wave = document.createElement('span');
  wave.className = 'askable-ripple-wave';
  wave.style.width = `${diameter}px`;
  wave.style.height = `${diameter}px`;
  wave.style.left = `${x - radius}px`;
  wave.style.top = `${y - radius}px`;
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
  host.appendChild(wave);
}

interface InteractiveRowItem {
  id: string;
  key: string;
  value: string;
}

const InteractiveKVTable: React.FC<{
  rows: InteractiveRowItem[];
  keySx?: SxProps<Theme>;
  valueSx?: SxProps<Theme>;
  onCopy: (txt: string, label: string) => void;
}> = ({
  rows,
  keySx = { color: 'var(--text-primary)', width: '126px' },
  valueSx = { color: 'var(--text-primary)' },
  onCopy,
}) => (
  <Box sx={{ width: '100%', fontSize: 'var(--fs-base)' }}>
    {rows.map((row) => (
      <ContextMenu key={row.id}>
        <ContextMenuTrigger asChild>
          <Box
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              spawnRipple(e);
            }}
            onClick={() => {
              const sel = window.getSelection()?.toString();
              if (sel && sel.length > 0) return;
              if (row.value) onCopy(row.value, ` ${row.key}`);
            }}
            sx={{ position: 'relative', display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'flex-start', overflow: 'hidden', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
          >
            <Box sx={[{ flexShrink: 0, py: '5px', pl: '12px', pr: '8px' }, ...(Array.isArray(keySx) ? keySx : [keySx])]}>
              {row.key}
            </Box>
            <Box
              sx={[
                {
                  userSelect: 'text',
                  minWidth: 0,
                  flex: '1 1 0%',
                  py: '5px',
                  pr: '12px',
                  wordBreak: 'break-all',
                },
                ...(Array.isArray(valueSx) ? valueSx : [valueSx]),
              ]}
            >
              {row.value}
            </Box>
          </Box>
        </ContextMenuTrigger>
        <ContextMenuContent sx={{ width: '164px' }}>
          <ContextMenuItem
            disabled={!row.value}
            onSelect={() => row.value && onCopy(row.value, ` ${row.key}`)}
          >
            复制值
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => onCopy(row.key, '字段名')}>
            复制名称
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => onCopy(`${row.key}: ${row.value}`, '整行')}>
            复制整行
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    ))}
  </Box>
);

const KVRows: React.FC<{
  rows: [string, string][];
  onCopy: (txt: string, label: string) => void;
}> = ({ rows, onCopy }) => (
  <InteractiveKVTable
    rows={rows.map(([k, v], i) => ({ id: `${k}-${i}`, key: k, value: v }))}
    keySx={{ width: '126px', color: 'var(--text-primary)' }}
    valueSx={{ color: 'var(--text-primary)' }}
    onCopy={onCopy}
  />
);

const OverviewPane: React.FC<{
  detail: TrafficRecord;
  onCopy: (txt: string, label: string) => void;
}> = ({ detail, onCopy }) => {
  const stateLabel =
    detail.state === 'completed'
      ? 'Completed'
      : detail.state.charAt(0).toUpperCase() + detail.state.slice(1);

  const serverAddress = detail.remoteAddr || (detail.host ? `${detail.host}:${detail.port}` : '');

  const coreRows: [string, string][] = [
    ['状态', stateLabel],
    ['方法', detail.method],
    ['协议', formatProtocolLabel(detail.protocol)],
    ['Code', detail.statusCode > 0 ? String(detail.statusCode) : ''],
    ['服务器地址', serverAddress],
    ['Keep Alive', detail.keepAlive ? 'true' : 'false'],
    ['流', detail.streamId ? `#${detail.streamId}` : '#1'],
    ['Content Type', detail.contentType || ''],
    ['代理协议', detail.scheme || 'http'],
  ];
  if (detail.note) {
    coreRows.push(['备注', detail.note]);
  }

  const t = detail.timing;
  const total = Math.max(t.totalMs, 0.1);
  const segments = [
    { label: 'DNS', val: t.dnsMs, color: '#06b6d4' },
    { label: 'TCP Connect', val: t.connectMs, color: '#f59e0b' },
    { label: 'TLS Handshake', val: t.tlsMs, color: '#a855f7' },
    { label: 'Request Sent', val: t.sendMs, color: '#ec4899' },
    { label: 'TTFB (Wait)', val: t.waitMs, color: '#22c55e' },
    { label: 'Download', val: t.receiveMs, color: '#3b82f6' },
  ];

  const reqHeaderBytes = estimateHeadersBytes(detail.reqHeaders);
  const respHeaderBytes = estimateHeadersBytes(detail.respHeaders);
  const reqTotalBytes = reqHeaderBytes + detail.reqBodySize;
  const respTotalBytes = respHeaderBytes + detail.respBodySize;

  return (
    <Box>
      <KVRows rows={coreRows} onCopy={onCopy} />

      <CollapsibleSection title="应用程序" defaultOpen>
        <KVRows
          rows={[
            ['名称', detail.appName || ''],
            ['ID', detail.appId || ''],
            ['路径', detail.appPath || ''],
            ['进程ID', detail.pid > 0 ? String(detail.pid) : ''],
          ]}
          onCopy={onCopy}
        />
      </CollapsibleSection>

      <CollapsibleSection title="连接" defaultOpen={false}>
        <KVRows
          rows={[
            ['ID', String(detail.sequence)],
            ['前端客户端', detail.clientAddr || ''],
            ['后端服务端', serverAddress],
          ]}
          onCopy={onCopy}
        />
      </CollapsibleSection>

      {detail.tls && (
        <CollapsibleSection title="TLS" defaultOpen={false}>
          <KVRows
            rows={[
              ['版本', detail.tls.version || ''],
              ['SNI', detail.tls.serverName || detail.host],
              ['选择ALPN', detail.tls.alpn || ''],
              ['选择算法', detail.tls.cipherSuite || ''],
            ]}
            onCopy={onCopy}
          />
        </CollapsibleSection>
      )}

      <CollapsibleSection title="时间" defaultOpen={false}>
        {t.startMs > 0 && (
          <KVRows rows={[['开始时间', formatTimestamp(t.startMs)]]} onCopy={onCopy} />
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-panel)', px: '0.75rem', py: '0.5rem' }}>
          <Box sx={{ mb: '0.375rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
            <Box component="span">耗时分布</Box>
            <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}>
              {t.totalMs > 0 ? `总时长 ${t.totalMs.toFixed(1)} ms` : ''}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
            {segments.map((seg) => (
              <Box key={seg.label} sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-sm)' }}>
                <Box component="span" sx={{ width: '106px', flexShrink: 0, color: 'var(--text-secondary)' }}>{seg.label}</Box>
                <Box sx={{ height: '6px', flex: '1 1 0%', overflow: 'hidden', borderRadius: '2px', backgroundColor: 'var(--bg-input)' }}>
                  <Box
                    sx={{
                      height: '100%',
                      borderRadius: '2px',
                      width: `${seg.val > 0 ? Math.max(2, Math.min(100, (seg.val / total) * 100)) : 0}%`,
                      background: seg.color,
                    }}
                  />
                </Box>
                <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '64px', textAlign: 'right', color: 'var(--text-secondary)' }}>
                  {seg.val > 0 ? `${seg.val.toFixed(1)} ms` : ''}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      </CollapsibleSection>

      <CollapsibleSection title="大小" defaultOpen={false}>
        <KVRows
          rows={[
            ['请求头', formatBytes(reqHeaderBytes)],
            ['请求体', formatBytes(detail.reqBodySize)],
            ['请求总计', formatBytes(reqTotalBytes)],
            ['响应头', formatBytes(respHeaderBytes)],
            ['响应体', formatBytes(detail.respBodySize)],
            ['响应总计', formatBytes(respTotalBytes)],
            ['总计', formatBytes(reqTotalBytes + respTotalBytes)],
          ]}
          onCopy={onCopy}
        />
      </CollapsibleSection>
    </Box>
  );
};

const KeyValueTable: React.FC<{
  rows: { key: string; value: string }[];
  emptyLabel: string;
  themeMode: 'dark' | 'light';
  onCopy: (txt: string, label: string) => void;
}> = ({ rows, emptyLabel, themeMode, onCopy }) => {
  if (rows.length === 0) {
    return <Box sx={{ p: '0.75rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>{emptyLabel}</Box>;
  }
  const keyColor = themeMode === 'dark' ? '#74c476' : '#15803d';
  return (
    <InteractiveKVTable
      rows={rows.map((h, i) => ({ id: `${h.key}-${i}`, key: h.key, value: h.value }))}
      keySx={{
        width: '190px',
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
        wordBreak: 'break-word',
        color: keyColor,
      }}
      valueSx={{
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--text-primary)',
      }}
      onCopy={onCopy}
    />
  );
};

const HeadersTable: React.FC<{
  headers: HeaderEntry[];
  themeMode: 'dark' | 'light';
  onCopy: (txt: string, label: string) => void;
}> = ({ headers, themeMode, onCopy }) => (
  <KeyValueTable rows={headers} emptyLabel="无头部字段" themeMode={themeMode} onCopy={onCopy} />
);

const JsonTreeNode: React.FC<{ name?: string; value: unknown; depth?: number }> = ({
  name,
  value,
  depth = 0,
}) => {
  const [open, setOpen] = useState(depth < 2);
  const isObj = typeof value === 'object' && value !== null;
  if (!isObj) {
    return (
      <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'baseline', gap: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-base)', paddingLeft: `${depth * 14}px` }}>
        {name !== undefined && <Box component="span" sx={{ color: '#74c476' }}>"{name}":</Box>}
        <Box component="span"
          sx={{
            color:
              typeof value === 'string'
                ? '#ef5b78'
                : typeof value === 'number'
                  ? '#4eb5f5'
                  : typeof value === 'boolean'
                    ? '#c594c5'
                    : 'var(--text-muted)',
          }}
        >
          {JSON.stringify(value)}
        </Box>
      </Box>
    );
  }
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const openBracket = Array.isArray(value) ? '[' : '{';
  const closeBracket = Array.isArray(value) ? ']' : '}';

  return (
    <Box>
      <ButtonBase
        type="button"
        onClick={() => setOpen((o) => !o)}
        sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', py: '0.125rem', textAlign: 'left', fontSize: 'var(--fs-base)', '&:hover': { backgroundColor: 'var(--bg-hover)' }, paddingLeft: `${depth * 14}px`
      }}>
        <Box component="span" sx={{ display: 'inline-flex', width: '0.75rem', color: 'var(--text-muted)' }}>
          {open ? <ChevronDown size={ICON_SM} /> : <ChevronRight size={ICON_SM} />}
        </Box>
        {name !== undefined && <Box component="span" sx={{ color: '#74c476' }}>"{name}":</Box>}
        <Box component="span" sx={{ color: 'var(--text-secondary)' }}>
          {openBracket}
          {!open && ` ... ${entries.length} items ${closeBracket}`}
        </Box>
      </ButtonBase>
      {open && (
        <Box>
          {entries.map(([k, v]) => (
            <JsonTreeNode key={k} name={Array.isArray(value) ? undefined : k} value={v} depth={depth + 1} />
          ))}
          <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', py: '0.125rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', paddingLeft: `${depth * 14 + 16}px` }}>
            {closeBracket}
          </Box>
        </Box>
      )}
    </Box>
  );
};

const BodyInspector: React.FC<{
  text: string;
  hex: string;
  isBinary: boolean;
  contentType: string;
  mode: BodyFormat;
  onModeChange: (m: BodyFormat) => void;
  wrap: boolean;
  onToggleWrap: () => void;
  themeMode: 'dark' | 'light';
  onCopy: (content: string) => void;
  filename: string;
}> = ({
  text,
  hex,
  isBinary,
  contentType,
  mode,
  onModeChange,
  wrap,
  onToggleWrap,
  themeMode,
  onCopy,
  filename,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const { formatted, lang, parsedJson, isJson } = useMemo(() => {
    const ct = contentType.toLowerCase();
    let detected: 'json' | 'xml' | 'html' | 'js' | 'text' = 'text';
    if (ct.includes('json') || text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) {
      detected = 'json';
    } else if (ct.includes('html')) {
      detected = 'html';
    } else if (ct.includes('xml')) {
      detected = 'xml';
    } else if (ct.includes('javascript')) {
      detected = 'js';
    }

    let parsed: unknown = null;
    if (detected === 'json' && text) {
      try {
        parsed = JSON.parse(text);
        if (mode === 'json') {
          return {
            formatted: JSON.stringify(parsed, null, 2),
            lang: 'json' as const,
            parsedJson: parsed,
            isJson: true,
          };
        }
      } catch {
        // invalid json
      }
    }
    return {
      formatted: text,
      lang: mode === 'raw' ? 'text' : detected,
      parsedJson: parsed,
      isJson: parsed !== null,
    };
  }, [text, contentType, mode]);

  const effectiveMode: BodyFormat =
    isBinary && mode !== 'hex' ? 'hex' : !isJson && mode === 'tree' ? 'raw' : mode;
  const hexBytes = useMemo(() => parseHexDumpBytes(hex), [hex]);
  const content = effectiveMode === 'hex' ? formatBytesToHexDump(hexBytes) || hex : formatted;

  const modes: { id: BodyFormat; label: string }[] = isJson
    ? [
        { id: 'json', label: 'JSON' },
        { id: 'tree', label: 'Tree' },
        { id: 'raw', label: 'Raw' },
        { id: 'hex', label: 'Hex' },
      ]
    : [
        { id: 'json', label: 'Text' },
        { id: 'hex', label: 'Hex' },
      ];

  const displayedContent = useMemo(() => {
    if (!searchTerm) return content;
    return (
      content
        .split('\n')
        .filter((l) => l.toLowerCase().includes(searchTerm.toLowerCase()))
        .join('\n') || content
    );
  }, [content, searchTerm]);

  return (
    <Box sx={{ display: 'flex', height: '100%', minHeight: 0, flexDirection: 'column' }}>
      <Box sx={{ display: 'flex', height: '28px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.625rem' }}>
        <Box sx={{ display: 'flex', gap: '0.25rem' }}>
          {modes.map((m) => (
            <ButtonBase
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              sx={[{ borderRadius: '4px', px: '0.5rem', py: '0.125rem', fontSize: 'var(--fs-sm)', cursor: 'pointer' }, effectiveMode === m.id ? { backgroundColor: 'var(--bg-active)', fontWeight: 500, color: 'var(--text-primary)' } : { color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
            >
              {m.label}
            </ButtonBase>
          ))}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          {searchOpen && (
            <TextInput
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="查找内容..."
              sx={{ height: '1.25rem', width: '8rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.375rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}
            />
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            title="查找"
            onClick={() => setSearchOpen((v) => !v)}
            sx={[searchOpen && { color: 'var(--accent)' }]}
          >
            <Search size={ICON_SM} />
          </Button>
          {effectiveMode !== 'hex' && effectiveMode !== 'tree' && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="自动换行"
              onClick={onToggleWrap}
              sx={[wrap && { color: 'var(--accent)' }]}
            >
              <WrapText size={ICON_SM} />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" title="复制内容" onClick={() => onCopy(content)}>
            <Copy size={ICON_SM} />
          </Button>
          <Button variant="ghost" size="icon-sm" title="下载保存" onClick={() => downloadText(filename, content)}>
            <Download size={ICON_SM} />
          </Button>
        </Box>
      </Box>
      <Scrollbar defer={false} sx={{ flex: '1 1 0%', minHeight: 0 }}>
        {effectiveMode === 'hex' ? (
          <HexViewer bytes={hexBytes} searchQuery={searchTerm} themeMode={themeMode} />
        ) : !content ? (
          <Box sx={{ p: '1rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>无 Body 内容</Box>
        ) : effectiveMode === 'tree' && parsedJson !== null ? (
          <Box sx={{ p: '0.625rem' }}>
            <JsonTreeNode value={parsedJson} />
          </Box>
        ) : (
          <CodeViewer
            value={displayedContent}
            language={lang}
            wrap={wrap}
            themeMode={themeMode}
          />
        )}
      </Scrollbar>
    </Box>
  );
};

const MatchedRulesPane: React.FC<{ detail: TrafficRecord }> = ({ detail }) => (
  <Box sx={{ p: '0.625rem' }}>
    {(detail.matchedRules ?? []).map((mr, i) => (
      <Box
        key={`${mr.ruleId}-${i}`}
        sx={{ mb: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', px: '0.625rem', py: '0.5rem' }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box component="span" sx={{ fontWeight: 600, color: 'var(--accent)' }}>{mr.ruleName}</Box>
          <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>stage: {mr.stage}</Box>
        </Box>
        {mr.summary && (
          <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', mt: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{mr.summary}</Box>
        )}
      </Box>
    ))}
  </Box>
);
