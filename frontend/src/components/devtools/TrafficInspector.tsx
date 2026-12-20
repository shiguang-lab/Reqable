import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import type { SxProps, Theme } from '@mui/material/styles';
import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  MoreHorizontal,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { api } from '../../services/api';
import { formatProtocolLabel, MethodPill, ProtocolPill, StatusPill } from '../atoms/Badges';
import {
  buildOverviewModel,
  formatBytesCompact,
  formatCertTimestampMs,
  formatCertTimestampUtcMs,
  formatDurationShort,
  splitAddrPort,
  type OverviewRow,
} from '../../lib/trafficOverview';
import { ScriptWrapIcon } from '../atoms/AskableIcons';
import {
  Button,
  Checkbox,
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Scrollbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui';
import { CodeViewer } from './CodeViewer';
import {
  buildRawHttpBytes,
  formatBytesToHexDump,
  HexViewer,
  parseHexDumpBytes,
} from './HexViewer';
import type { HeaderEntry, ScriptLogEntry, TrafficRecord } from '../../types/models';

type BodyFormat = 'json' | 'tree' | 'raw' | 'hex';

const INSPECTOR_TABS_STORAGE_KEY = 'askable.inspector.visibleTabs';
const INSPECTOR_HTTP_TAG_CONFIG_KEY = 'askable.inspector.httpTagConfig';

interface InspectorVisibleTabs {
  req: {
    overview: boolean;
    raw: boolean;
    raw2: boolean;
    params: boolean;
    headers: boolean;
    body: boolean;
    trailers: boolean;
    cookies: boolean;
    console: boolean;
    note: boolean;
    rules: boolean;
  };
  resp: {
    raw: boolean;
    raw2: boolean;
    earlyHints: boolean;
    headers: boolean;
    body: boolean;
    trailers: boolean;
    ws: boolean;
    sse: boolean;
    setCookies: boolean;
    console: boolean;
    rules: boolean;
  };
}

interface HttpTagConfig {
  method: boolean;
  protocol: boolean;
  status: boolean;
  duration: boolean;
  reqSize: boolean;
  respSize: boolean;
}

const DEFAULT_VISIBLE_TABS: InspectorVisibleTabs = {
  req: {
    overview: true,
    raw: true,
    raw2: false,
    params: true,
    headers: true,
    body: true,
    trailers: true,
    cookies: true,
    console: true,
    note: false,
    rules: true,
  },
  resp: {
    raw: true,
    raw2: false,
    earlyHints: true,
    headers: true,
    body: true,
    trailers: true,
    ws: true,
    sse: true,
    setCookies: false,
    console: true,
    rules: true,
  },
};

function parseSetCookies(headers: HeaderEntry[]): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const h of headers) {
    if (h.key.toLowerCase() !== 'set-cookie' || !h.value) continue;
    const eq = h.value.indexOf('=');
    if (eq > 0) {
      out.push({ key: h.value.slice(0, eq).trim(), value: h.value.slice(eq + 1).trim() });
    } else {
      out.push({ key: 'Set-Cookie', value: h.value });
    }
  }
  return out;
}

const DEFAULT_HTTP_TAG_CONFIG: HttpTagConfig = {
  method: true,
  protocol: true,
  status: true,
  duration: false,
  reqSize: false,
  respSize: false,
};

function loadVisibleTabs(): InspectorVisibleTabs {
  try {
    const raw = localStorage.getItem(INSPECTOR_TABS_STORAGE_KEY);
    if (!raw) return DEFAULT_VISIBLE_TABS;
    const parsed = JSON.parse(raw);
    return {
      req: { ...DEFAULT_VISIBLE_TABS.req, ...(parsed?.req || {}), overview: true, headers: true, body: true },
      resp: { ...DEFAULT_VISIBLE_TABS.resp, ...(parsed?.resp || {}), headers: true, body: true, ws: true, sse: true },
    };
  } catch {
    return DEFAULT_VISIBLE_TABS;
  }
}

function loadHttpTagConfig(): HttpTagConfig {
  try {
    const raw = localStorage.getItem(INSPECTOR_HTTP_TAG_CONFIG_KEY);
    if (!raw) return DEFAULT_HTTP_TAG_CONFIG;
    return { ...DEFAULT_HTTP_TAG_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_HTTP_TAG_CONFIG;
  }
}

const InfoPill: React.FC<{ label: string }> = ({ label }) => (
  <Box
    component="span"
    sx={{
      fontFamily: 'var(--font-mono)',
      fontVariantNumeric: 'tabular-nums',
      background: '#49a753',
      color: '#fff',
      fontSize: 'var(--fs-xs)',
      fontWeight: 600,
      padding: '1px 7px',
      borderRadius: 4,
      lineHeight: '16px',
      display: 'inline-block',
    }}
  >
    {label}
  </Box>
);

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

const ColoredURL: React.FC<{ url: string; themeMode: 'dark' | 'light' | 'system'; clamp?: boolean }> = ({
  url,
  themeMode,
  clamp = false,
}) => {
  const isDark =
    themeMode === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
      : themeMode === 'dark';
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

export const TrafficInspector: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const detail = useAppStore((s) => s.selectedDetail);
  const prefs = useAppStore((s) => s.prefs);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const inspectorMaximized = useAppStore((s) => s.inspectorMaximized);
  const setInspectorMaximized = useAppStore((s) => s.setInspectorMaximized);
  const setNote = useAppStore((s) => s.setNote);
  const showToast = useAppStore((s) => s.showToast);

  const [visibleTabs, setVisibleTabs] = useState<InspectorVisibleTabs>(() => loadVisibleTabs());
  const [draftVisibleTabs, setDraftVisibleTabs] = useState<InspectorVisibleTabs>(() => loadVisibleTabs());
  const [httpTagConfig, setHttpTagConfig] = useState<HttpTagConfig>(() => loadHttpTagConfig());
  const [draftTagConfig, setDraftTagConfig] = useState<HttpTagConfig>(() => loadHttpTagConfig());
  const [customTabsModalOpen, setCustomTabsModalOpen] = useState(false);
  const [httpConfigModalOpen, setHttpConfigModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  const [reqTab, setReqTab] = useState('overview');
  const [respTab, setRespTab] = useState('raw');
  const [reqRawMode, setReqRawMode] = useState<'raw' | 'hex'>('raw');
  const [respRawMode, setRespRawMode] = useState<'raw' | 'hex'>('raw');
  const [respBodyMode, setRespBodyMode] = useState<BodyFormat>('json');
  const [reqBodyMode, setReqBodyMode] = useState<BodyFormat>('json');
  const [reqViewTrack, setReqViewTrack] = useState<'decoded' | 'wire'>('decoded');
  const [respViewTrack, setRespViewTrack] = useState<'decoded' | 'wire'>('decoded');
  const [decodingStage, setDecodingStage] = useState<'req' | 'resp' | null>(null);
  const scripts = useWorkspaceStore((s) => s.scripts);
  const decodeRecordWithScript = useWorkspaceStore((s) => s.decodeRecordWithScript);
  const statelessScripts = useMemo(
    () => scripts.filter((s) => s.mode !== 'mitm_codec'),
    [scripts]
  );
  const [wrap, setWrap] = useState(true);
  const [collapsedPane, setCollapsedPane] = useState<'none' | 'req' | 'resp'>('none');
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
    () =>
      detail && reqRawMode === 'hex'
        ? buildRawHttpBytes(detail.reqRaw, detail.reqBodyHex)
        : new Uint8Array(0),
    [detail, reqRawMode]
  );
  const respRawBytes = useMemo(
    () =>
      detail && respRawMode === 'hex'
        ? buildRawHttpBytes(detail.respRaw, detail.respBodyHex)
        : new Uint8Array(0),
    [detail, respRawMode]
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
  const inspectorOrientation = prefs.syncSplitLayout
    ? prefs.splitDirection
    : prefs.splitDirection === 'vertical'
      ? 'horizontal'
      : 'vertical';

  const updateVisibleTabs = (next: InspectorVisibleTabs) => {
    setVisibleTabs(next);
    try {
      localStorage.setItem(INSPECTOR_TABS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const updateHttpTagConfig = (next: HttpTagConfig) => {
    setHttpTagConfig(next);
    try {
      localStorage.setItem(INSPECTOR_HTTP_TAG_CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const PaneMoreMenu: React.FC<{ pane: 'req' | 'resp' }> = ({ pane }) => {
    const itemSx = {
      display: 'flex',
      width: '100%',
      cursor: 'pointer',
      alignItems: 'center',
      justifyContent: 'flex-start',
      borderRadius: '4px',
      px: '0.75rem',
      py: '0.45rem',
      textAlign: 'left',
      fontSize: 'var(--fs-base)',
      color: 'var(--text-primary)',
      '&:hover': { backgroundColor: 'var(--bg-hover)' },
    } as const;

    return (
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
            sx={{ position: 'absolute', right: '0px', top: '1.5rem', zIndex: '1200', width: '148px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-elevated)', p: '0.25rem', boxShadow: 'var(--shadow-popup)' }}
          >
            <ButtonBase
              type="button"
              onClick={() => {
                setCollapsedPane(pane);
                setMenuOpen(null);
              }}
              sx={itemSx}
            >
              收起
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => {
                setCollapsedPane(pane === 'req' ? 'resp' : 'req');
                setMenuOpen(null);
              }}
              sx={itemSx}
            >
              展开
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => {
                const otherPane = pane === 'req' ? 'resp' : 'req';
                const isThisMaximized = inspectorMaximized && collapsedPane === otherPane;
                if (isThisMaximized) {
                  setInspectorMaximized(false);
                  setCollapsedPane('none');
                } else {
                  setInspectorMaximized(true);
                  setCollapsedPane(otherPane);
                }
                setMenuOpen(null);
              }}
              sx={itemSx}
            >
              {inspectorMaximized && collapsedPane === (pane === 'req' ? 'resp' : 'req') ? '退出最大化' : '最大化'}
            </ButtonBase>
            {!standalone && (
              <ButtonBase
                type="button"
                onClick={() => {
                  setMenuOpen(null);
                  void api.openRecordWindow(detail.id).catch((err) =>
                    showToast(String(err?.message || err || '打开新窗口失败'))
                  );
                }}
                sx={itemSx}
              >
                新窗口打开
              </ButtonBase>
            )}
            <ButtonBase
              type="button"
              onClick={() => {
                setMenuOpen(null);
                setDraftVisibleTabs(visibleTabs);
                setCustomTabsModalOpen(true);
              }}
              sx={itemSx}
            >
              自定义选项卡
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => {
                setMenuOpen(null);
                setDraftTagConfig(httpTagConfig);
                setHttpConfigModalOpen(true);
              }}
              sx={itemSx}
            >
              HTTP标签配置
            </ButtonBase>
          </Box>
        )}
      </Box>
    );
  };

  const reqRawText = normalizeRawProtocolLine(detail.reqRaw || '');
  const getReqRawCopyPayload = () =>
    reqRawMode === 'hex' ? formatBytesToHexDump(reqRawBytes) : reqRawText;

  const reqHeaderBytes = (detail.reqHeaders ?? []).reduce((sum, h) => sum + h.key.length + h.value.length + 4, 0);
  const respHeaderBytes = (detail.respHeaders ?? []).reduce((sum, h) => sum + h.key.length + h.value.length + 4, 0);
  const reqTotalBytes = reqHeaderBytes + (detail.reqBodySize ?? 0);
  const respTotalBytes = respHeaderBytes + (detail.respBodySize ?? 0);

  const setCookies = parseSetCookies(detail.respHeaders ?? []);
  const reqRules = (detail.matchedRules ?? []).filter((r) => r.stage !== 'response');
  const respRules = (detail.matchedRules ?? []).filter((r) => r.stage === 'response');
  const reqScriptLogs = (detail.scriptLogs ?? []).filter((l) => l.stage !== 'response');
  const respScriptLogs = (detail.scriptLogs ?? []).filter((l) => l.stage === 'response');

  const hasReqDecoded = Boolean(detail.reqDecoded);
  const hasRespDecoded = Boolean(detail.respDecoded);
  const showingReqDecoded = hasReqDecoded && reqViewTrack === 'decoded';
  const showingRespDecoded = hasRespDecoded && respViewTrack === 'decoded';

  const effectiveQueryParams =
    showingReqDecoded && (detail.reqDecoded?.queries?.length ?? 0) > 0
      ? detail.reqDecoded!.queries!.map((q) => ({ key: q.key, value: q.value }))
      : queryParams;

  const effectiveReqBodyText =
    showingReqDecoded && (detail.reqDecoded?.bodyText || detail.reqDecoded?.isBinary)
      ? (detail.reqDecoded?.bodyText ?? '')
      : (detail.reqBodyText ?? '');
  const effectiveReqBodyHex =
    showingReqDecoded && (detail.reqDecoded?.bodyHex || detail.reqDecoded?.bodyText || detail.reqDecoded?.isBinary)
      ? (detail.reqDecoded?.bodyHex ?? '')
      : (detail.reqBodyHex ?? '');
  const effectiveReqIsBinary =
    showingReqDecoded && (detail.reqDecoded?.bodyText || detail.reqDecoded?.isBinary)
      ? Boolean(detail.reqDecoded?.isBinary)
      : detail.reqIsBinary;
  const effectiveReqContentType =
    showingReqDecoded && detail.reqDecoded?.contentType
      ? detail.reqDecoded.contentType
      : (detail.reqContentType ?? detail.contentType ?? '');

  const effectiveRespBodyText =
    showingRespDecoded && (detail.respDecoded?.bodyText || detail.respDecoded?.isBinary)
      ? (detail.respDecoded?.bodyText ?? '')
      : (detail.respBodyText ?? '');
  const effectiveRespBodyHex =
    showingRespDecoded && (detail.respDecoded?.bodyHex || detail.respDecoded?.bodyText || detail.respDecoded?.isBinary)
      ? (detail.respDecoded?.bodyHex ?? '')
      : (detail.respBodyHex ?? '');
  const effectiveRespIsBinary =
    showingRespDecoded && (detail.respDecoded?.bodyText || detail.respDecoded?.isBinary)
      ? Boolean(detail.respDecoded?.isBinary)
      : detail.respIsBinary;
  const effectiveRespContentType =
    showingRespDecoded && detail.respDecoded?.contentType
      ? detail.respDecoded.contentType
      : (detail.contentType ?? '');

  const handleOnDemandDecode = async (stage: 'req' | 'resp', ruleId: string) => {
    if (!ruleId || decodingStage) return;
    setDecodingStage(stage);
    try {
      await decodeRecordWithScript(detail.id, ruleId);
      if (stage === 'req') setReqViewTrack('decoded');
      else setRespViewTrack('decoded');
      const ruleName = statelessScripts.find((s) => s.id === ruleId)?.name || '脚本';
      showToast(`已使用「${ruleName}」解码`);
    } catch (err) {
      showToast(String((err as Error)?.message || err || '解码失败'), { variant: 'error' });
    } finally {
      setDecodingStage(null);
    }
  };

  const renderTrackToolbar = (
    stage: 'req' | 'resp',
    hasDecoded: boolean,
    track: 'decoded' | 'wire',
    onTrackChange: (t: 'decoded' | 'wire') => void,
    label?: string
  ) => {
    const eligible = statelessScripts.filter((s) =>
      stage === 'req' ? s.onRequest || (!s.onRequest && !s.onResponse) : s.onResponse
    );
    if (!hasDecoded && eligible.length === 0) return null;
    return (
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', mr: '0.375rem', pr: '0.375rem', borderRight: '1px solid var(--border-subtle)' }}>
        {hasDecoded && (
          <ToggleButtonGroup
            exclusive
            size="small"
            value={track}
            aria-label="切换已解码与原始密文"
            sx={{
              height: '20px',
              padding: '1px',
              gap: '1px',
              borderRadius: '5px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              '& .MuiToggleButtonGroup-grouped': {
                margin: 0,
                border: 'none',
                borderRadius: '4px !important',
                px: '0.4375rem',
                py: 0,
                height: '16px',
                minWidth: 0,
                fontSize: 'var(--fs-xs)',
                lineHeight: 1,
                textTransform: 'none',
                whiteSpace: 'nowrap',
                color: 'var(--text-secondary)',
                '&:hover': {
                  backgroundColor: 'var(--bg-hover)',
                },
              },
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <ToggleButton
                  value="decoded"
                  selected={track === 'decoded'}
                  onChange={() => onTrackChange('decoded')}
                  sx={{
                    '&.Mui-selected': {
                      backgroundColor: 'color-mix(in srgb, var(--askable-green) 18%, transparent)',
                      color: 'var(--askable-green)',
                      fontWeight: 600,
                      '&:hover': {
                        backgroundColor: 'color-mix(in srgb, var(--askable-green) 24%, transparent)',
                      },
                    },
                  }}
                >
                  已解码
                </ToggleButton>
              </TooltipTrigger>
              <TooltipContent>
                {label || '已解码视图'}
              </TooltipContent>
            </Tooltip>
            <ToggleButton
              value="wire"
              selected={track === 'wire'}
              onChange={() => onTrackChange('wire')}
              sx={{
                '&.Mui-selected': {
                  backgroundColor: 'var(--bg-active)',
                  color: 'var(--text-primary)',
                  fontWeight: 600,
                  '&:hover': {
                    backgroundColor: 'var(--bg-active)',
                  },
                },
              }}
            >
              原始密文
            </ToggleButton>
          </ToggleButtonGroup>
        )}
        {eligible.length > 0 && (
          <Select
            value="__prompt__"
            onValueChange={(rid) => {
              if (rid && rid !== '__prompt__') void handleOnDemandDecode(stage, rid);
            }}
          >
            <SelectTrigger
              sx={{
                height: '20px',
                minWidth: '64px',
                px: '0.375rem',
                fontSize: 'var(--fs-xs)',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'transparent',
                color: 'var(--text-secondary)',
              }}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent sx={{ zIndex: 1600 }}>
              <SelectItem value="__prompt__" disabled>
                {decodingStage === stage ? '解码中...' : '解码...'}
              </SelectItem>
              {eligible.map((sc) => (
                <SelectItem key={sc.id} value={sc.id}>
                  {sc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Box>
    );
  };

  const showParamsTab = visibleTabs.req.params && effectiveQueryParams.length > 0;
  const showCookiesTab = visibleTabs.req.cookies && cookies.length > 0;
  const showReqConsoleTab = visibleTabs.req.console && reqScriptLogs.length > 0;
  const showReqRulesTab = visibleTabs.req.rules && reqRules.length > 0;
  const showReqNoteTab = visibleTabs.req.note;
  const availableReqTabs = [
    ...(visibleTabs.req.overview ? ['overview'] : []),
    ...(visibleTabs.req.raw ? ['raw'] : []),
    ...(visibleTabs.req.raw2 ? ['raw2'] : []),
    ...(showParamsTab ? ['params'] : []),
    ...(visibleTabs.req.headers ? ['headers'] : []),
    ...(visibleTabs.req.body ? ['body'] : []),
    ...(showCookiesTab ? ['cookies'] : []),
    ...(showReqConsoleTab ? ['console'] : []),
    ...(showReqNoteTab ? ['note'] : []),
    ...(showReqRulesTab ? ['rules'] : []),
  ];
  const effectiveReqTab = availableReqTabs.includes(reqTab)
    ? reqTab
    : (availableReqTabs[0] ?? 'overview');

  const showWsTab = visibleTabs.resp.ws && (detail.mediaCategory === 'websocket' || (detail.wsFrames?.length ?? 0) > 0);
  const showSseTab =
    visibleTabs.resp.sse &&
    (detail.contentType?.toLowerCase().includes('text/event-stream') ||
      detail.protocol?.toLowerCase() === 'sse');
  const showSetCookiesTab = visibleTabs.resp.setCookies && setCookies.length > 0;
  const showRespConsoleTab = visibleTabs.resp.console && respScriptLogs.length > 0;
  const showRespRulesTab = visibleTabs.resp.rules && respRules.length > 0;
  const availableRespTabs = [
    ...(visibleTabs.resp.raw ? ['raw'] : []),
    ...(visibleTabs.resp.raw2 ? ['raw2'] : []),
    ...(visibleTabs.resp.headers ? ['headers'] : []),
    ...(visibleTabs.resp.body ? ['body'] : []),
    ...(showWsTab ? ['ws'] : []),
    ...(showSseTab ? ['sse'] : []),
    ...(showSetCookiesTab ? ['setCookies'] : []),
    ...(showRespConsoleTab ? ['console'] : []),
    ...(showRespRulesTab ? ['rules'] : []),
  ];
  const effectiveRespTab = availableRespTabs.includes(respTab)
    ? respTab
    : (availableRespTabs[0] ?? 'raw');

  const renderExpandButton = (pane: 'req' | 'resp') => (
    <Tooltip>
      <TooltipTrigger asChild>
        <ButtonBase
          type="button"
          aria-label="展开"
          onClick={() => setCollapsedPane('none')}
          sx={{
            display: 'inline-flex',
            height: '1.25rem',
            width: '1.25rem',
            cursor: 'pointer',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '0.25rem',
            color: 'var(--text-secondary)',
            '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
            <path d={pane === 'req' ? 'M1.5 3L5 7.2L8.5 3H1.5Z' : 'M1.5 7L5 2.8L8.5 7H1.5Z'} />
          </svg>
        </ButtonBase>
      </TooltipTrigger>
      <TooltipContent>展开</TooltipContent>
    </Tooltip>
  );

  const reqPanel = (
    <Tabs
      value={collapsedPane === 'req' ? false : effectiveReqTab}
      onValueChange={(v) => {
        if (collapsedPane === 'req') setCollapsedPane('none');
        setReqTab(v);
      }}
      sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}
    >
      <Box sx={{ display: 'flex', height: '34px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel)', px: '0.625rem' }}>
        <TabsList>
          {visibleTabs.req.overview && <TabsTrigger value="overview">总览</TabsTrigger>}
          {visibleTabs.req.raw && <TabsTrigger value="raw">原始</TabsTrigger>}
          {visibleTabs.req.raw2 && <TabsTrigger value="raw2">原始2</TabsTrigger>}
          {showParamsTab && (
            <TabsTrigger value="params">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                参数<Box component="span" sx={{ color: 'var(--askable-green)' }}>({effectiveQueryParams.length})</Box>
              </Box>
            </TabsTrigger>
          )}
          {visibleTabs.req.headers && (
            <TabsTrigger value="headers">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                请求头<Box component="span" sx={{ color: 'var(--askable-green)' }}>({detail.reqHeaders?.length ?? 0})</Box>
              </Box>
            </TabsTrigger>
          )}
          {visibleTabs.req.body && <TabsTrigger value="body">请求体</TabsTrigger>}
          {showCookiesTab && (
            <TabsTrigger value="cookies">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                Cookies<Box component="span" sx={{ color: 'var(--askable-green)' }}>({cookies.length})</Box>
              </Box>
            </TabsTrigger>
          )}
          {showReqConsoleTab && (
            <TabsTrigger value="console">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                控制台
                <Box
                  component="span"
                  sx={{
                    color: reqScriptLogs.some((l) => l.level === 'error')
                      ? 'var(--status-5xx)'
                      : 'var(--askable-green)',
                  }}
                >
                  ({reqScriptLogs.length})
                </Box>
              </Box>
            </TabsTrigger>
          )}
          {showReqNoteTab && <TabsTrigger value="note">备注</TabsTrigger>}
          {showReqRulesTab && (
            <TabsTrigger value="rules">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--accent)' }}>
                <Sparkles size={ICON_SM} />
                拦截器({reqRules.length})
              </Box>
            </TabsTrigger>
          )}
        </TabsList>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          {httpTagConfig.method && <MethodPill method={detail.method} />}
          {httpTagConfig.reqSize && <InfoPill label={formatBytesCompact(reqTotalBytes)} />}
          {collapsedPane === 'req' ? renderExpandButton('req') : <PaneMoreMenu pane="req" />}
          {!standalone && inspectorOrientation === 'vertical' && collapsedPane !== 'req' && (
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
                <ScriptWrapIcon size={ICON_SM} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="复制原始请求"
              onClick={() => copyText(getReqRawCopyPayload(), '原始请求')}
            >
              <Copy size={ICON_SM} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="保存到文件"
              onClick={() => downloadText(`request-raw-${detail.sequence}.txt`, getReqRawCopyPayload())}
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

      <TabsContent value="params" sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {hasReqDecoded && (
          <Box sx={{ display: 'flex', height: '28px', flexShrink: 0, alignItems: 'center', px: '0.625rem', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)' }}>
            {renderTrackToolbar('req', hasReqDecoded, reqViewTrack, setReqViewTrack, detail.reqDecoded?.label || detail.reqDecoded?.ruleName)}
          </Box>
        )}
        <Box sx={{ flex: '1 1 0%', minHeight: 0, overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
          <KeyValueTable key={`${detail.id}-${reqViewTrack}`} rows={effectiveQueryParams} emptyLabel="无查询参数" themeMode={prefs.themeMode} onCopy={copyText} />
        </Box>
      </TabsContent>

      <TabsContent value="headers" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <HeadersTable key={detail.id} headers={detail.reqHeaders ?? []} themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="body">
        <BodyInspector
          text={effectiveReqBodyText}
          hex={effectiveReqBodyHex}
          isBinary={effectiveReqIsBinary}
          contentType={effectiveReqContentType}
          mode={reqBodyMode}
          onModeChange={setReqBodyMode}
          wrap={wrap}
          onToggleWrap={() => setWrap((w) => !w)}
          themeMode={prefs.themeMode}
          onCopy={(t) => copyText(t, '请求体')}
          filename={`request-${detail.sequence}.txt`}
          extraLeft={renderTrackToolbar('req', hasReqDecoded, reqViewTrack, setReqViewTrack, detail.reqDecoded?.label || detail.reqDecoded?.ruleName)}
        />
      </TabsContent>

      <TabsContent value="cookies" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <KeyValueTable key={detail.id} rows={cookies} emptyLabel="无 Cookie" themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="raw2" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
          <CodeViewer
            value={[
              `${detail.method || 'GET'} ${detail.path || '/'}${detail.rawQuery ? `?${detail.rawQuery}` : ''} HTTP/1.1`,
              ...(detail.reqHeaders ?? []).map((h) => `${h.key}: ${h.value}`),
              '',
              detail.reqIsBinary ? '<binary body>' : (detail.reqBodyText ?? ''),
            ].join('\n')}
            language="http"
            wrap={wrap}
            themeMode={prefs.themeMode}
          />
        </Box>
      </TabsContent>

      <TabsContent value="note" sx={{ p: '0.75rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <Box
            component="textarea"
            key={detail.id}
            defaultValue={detail.note ?? ''}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNoteDraft(e.target.value)}
            placeholder="输入请求备注..."
            sx={{
              width: '100%',
              minHeight: '140px',
              resize: 'vertical',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              p: '0.5rem',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-primary)',
              outline: 'none',
            }}
          />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button size="sm" onClick={() => void setNote(detail.id, noteDraft)}>
              保存备注
            </Button>
          </Box>
        </Box>
      </TabsContent>

      <TabsContent value="console" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <ScriptLogsPane logs={reqScriptLogs} />
      </TabsContent>

      <TabsContent value="rules" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <MatchedRulesPane rules={reqRules} />
      </TabsContent>
    </Tabs>
  );

  const respContentRawText = normalizeRawProtocolLine(detail.respRaw || detail.errorMessage || '');
  const getRespRawCopyPayload = () =>
    respRawMode === 'hex' ? formatBytesToHexDump(respRawBytes) : respContentRawText;

  const respPanel = (
    <Tabs
      value={collapsedPane === 'resp' ? false : effectiveRespTab}
      onValueChange={(v) => {
        if (collapsedPane === 'resp') setCollapsedPane('none');
        setRespTab(v);
      }}
      sx={{ display: 'flex', height: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-panel)' }}
    >
      <Box sx={{ display: 'flex', height: '34px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel)', px: '0.625rem' }}>
        <TabsList>
          {visibleTabs.resp.raw && <TabsTrigger value="raw">原始</TabsTrigger>}
          {visibleTabs.resp.raw2 && <TabsTrigger value="raw2">原始2</TabsTrigger>}
          {visibleTabs.resp.headers && (
            <TabsTrigger value="headers">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                响应头<Box component="span" sx={{ color: 'var(--askable-green)' }}>({detail.respHeaders?.length ?? 0})</Box>
              </Box>
            </TabsTrigger>
          )}
          {visibleTabs.resp.body && <TabsTrigger value="body">响应体</TabsTrigger>}
          {showWsTab && (
            <TabsTrigger value="ws">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                WebSocket<Box component="span" sx={{ color: 'var(--askable-green)' }}>({detail.wsFrames?.length ?? 0})</Box>
              </Box>
            </TabsTrigger>
          )}
          {showSseTab && <TabsTrigger value="sse">SSE</TabsTrigger>}
          {showSetCookiesTab && (
            <TabsTrigger value="setCookies">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                Set-Cookies<Box component="span" sx={{ color: 'var(--askable-green)' }}>({setCookies.length})</Box>
              </Box>
            </TabsTrigger>
          )}
          {showRespConsoleTab && (
            <TabsTrigger value="console">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
                控制台
                <Box
                  component="span"
                  sx={{
                    color: respScriptLogs.some((l) => l.level === 'error')
                      ? 'var(--status-5xx)'
                      : 'var(--askable-green)',
                  }}
                >
                  ({respScriptLogs.length})
                </Box>
              </Box>
            </TabsTrigger>
          )}
          {showRespRulesTab && (
            <TabsTrigger value="rules">
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--accent)' }}>
                <Sparkles size={ICON_SM} />
                拦截器({respRules.length})
              </Box>
            </TabsTrigger>
          )}
        </TabsList>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
          {httpTagConfig.protocol && <ProtocolPill protocol={detail.protocol} />}
          {httpTagConfig.status && <StatusPill code={detail.statusCode} />}
          {httpTagConfig.duration && (detail.timing?.totalMs ?? 0) > 0 && (
            <InfoPill label={formatDurationShort(detail.timing.totalMs)} />
          )}
          {httpTagConfig.respSize && <InfoPill label={formatBytesCompact(respTotalBytes)} />}
          {collapsedPane === 'resp' ? renderExpandButton('resp') : <PaneMoreMenu pane="resp" />}
          {!standalone && inspectorOrientation === 'horizontal' && collapsedPane !== 'resp' && (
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
                <ScriptWrapIcon size={ICON_SM} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title="复制原始响应"
              onClick={() => copyText(getRespRawCopyPayload(), '原始响应')}
            >
              <Copy size={ICON_SM} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="保存到文件"
              onClick={() => downloadText(`response-raw-${detail.sequence}.txt`, getRespRawCopyPayload())}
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

      <TabsContent value="raw2" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
          <CodeViewer
            value={[
              `HTTP/1.1 ${detail.statusCode} ${detail.statusText || ''}`.trim(),
              ...(detail.respHeaders ?? []).map((h) => `${h.key}: ${h.value}`),
              '',
              detail.respIsBinary ? '<binary body>' : (detail.respBodyText ?? ''),
            ].join('\n')}
            language="http"
            wrap={wrap}
            themeMode={prefs.themeMode}
          />
        </Box>
      </TabsContent>

      <TabsContent value="sse" sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>
          <CodeViewer value={detail.respBodyText ?? ''} language="text" wrap={wrap} themeMode={prefs.themeMode} />
        </Box>
      </TabsContent>

      <TabsContent value="setCookies" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <KeyValueTable key={detail.id} rows={setCookies} emptyLabel="无 Set-Cookie" themeMode={prefs.themeMode} onCopy={copyText} />
      </TabsContent>

      <TabsContent value="console" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <ScriptLogsPane logs={respScriptLogs} />
      </TabsContent>

      <TabsContent value="rules" sx={{ overflowY: 'auto', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}>
        <MatchedRulesPane rules={respRules} />
      </TabsContent>

      <TabsContent value="body">
        <BodyInspector
          text={effectiveRespBodyText}
          hex={effectiveRespBodyHex}
          isBinary={effectiveRespIsBinary}
          contentType={effectiveRespContentType}
          mode={respBodyMode}
          onModeChange={setRespBodyMode}
          wrap={wrap}
          onToggleWrap={() => setWrap((w) => !w)}
          themeMode={prefs.themeMode}
          onCopy={(t) => copyText(t, '响应体')}
          filename={`response-${detail.sequence}.${detail.mediaCategory === 'json' ? 'json' : 'txt'}`}
          extraLeft={renderTrackToolbar('resp', hasRespDecoded, respViewTrack, setRespViewTrack, detail.respDecoded?.label || detail.respDecoded?.ruleName)}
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

  const inspectorModals = (
    <>
      {urlDialog}
      <AskableModal
        open={customTabsModalOpen}
        onOpenChange={setCustomTabsModalOpen}
        title="自定义选项卡"
        width={460}
        footerRight={
          <>
            <AskableModalActionButton tone="muted" onClick={() => setCustomTabsModalOpen(false)}>
              取消
            </AskableModalActionButton>
            <AskableModalActionButton
              onClick={() => {
                updateVisibleTabs(draftVisibleTabs);
                setCustomTabsModalOpen(false);
              }}
            >
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ p: '1rem 1.25rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', fontSize: 'var(--fs-base)' }}>
          <Box>
            <Box sx={{ color: 'var(--text-primary)', fontSize: 'var(--fs-lg)', fontWeight: 500, mb: '0.75rem' }}>
              请求选项卡
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
              {(
                [
                  { key: 'overview', label: '总览', locked: true },
                  { key: 'raw', label: '原始', locked: false },
                  { key: 'raw2', label: '原始2', locked: false },
                  { key: 'params', label: '参数', locked: false },
                  { key: 'headers', label: '请求头', locked: true },
                  { key: 'body', label: '请求体', locked: true },
                  { key: 'trailers', label: '请求尾', locked: false },
                  { key: 'cookies', label: 'Cookies', locked: false },
                  { key: 'console', label: '控制台', locked: false },
                  { key: 'note', label: '备注', locked: false },
                  { key: 'rules', label: '拦截器', locked: false },
                ] as const
              ).map((item) => (
                <Box
                  key={item.key}
                  component="label"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.625rem',
                    cursor: item.locked ? 'default' : 'pointer',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Checkbox
                    checked={item.locked ? true : draftVisibleTabs.req[item.key]}
                    disabled={item.locked}
                    sx={item.locked ? { '&.Mui-disabled': { color: '#78787c' } } : undefined}
                    onCheckedChange={(checked) => {
                      if (item.locked) return;
                      setDraftVisibleTabs((prev) => ({
                        ...prev,
                        req: { ...prev.req, [item.key]: Boolean(checked) },
                      }));
                    }}
                  />
                  <span>{item.label}</span>
                </Box>
              ))}
            </Box>
          </Box>
          <Box>
            <Box sx={{ color: 'var(--text-primary)', fontSize: 'var(--fs-lg)', fontWeight: 500, mb: '0.75rem' }}>
              响应选项卡
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
              {(
                [
                  { key: 'raw', label: '原始', locked: false },
                  { key: 'raw2', label: '原始2', locked: false },
                  { key: 'earlyHints', label: '早期提示', locked: false },
                  { key: 'headers', label: '响应头', locked: true },
                  { key: 'body', label: '响应体', locked: true },
                  { key: 'trailers', label: '响应尾', locked: false },
                  { key: 'ws', label: 'WebSocket', locked: true },
                  { key: 'sse', label: 'SSE', locked: true },
                  { key: 'setCookies', label: 'Set-Cookies', locked: false },
                  { key: 'console', label: '控制台', locked: false },
                  { key: 'rules', label: '拦截器', locked: false },
                ] as const
              ).map((item) => (
                <Box
                  key={item.key}
                  component="label"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.625rem',
                    cursor: item.locked ? 'default' : 'pointer',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Checkbox
                    checked={item.locked ? true : draftVisibleTabs.resp[item.key]}
                    disabled={item.locked}
                    sx={item.locked ? { '&.Mui-disabled': { color: '#78787c' } } : undefined}
                    onCheckedChange={(checked) => {
                      if (item.locked) return;
                      setDraftVisibleTabs((prev) => ({
                        ...prev,
                        resp: { ...prev.resp, [item.key]: Boolean(checked) },
                      }));
                    }}
                  />
                  <span>{item.label}</span>
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      </AskableModal>

      <AskableModal
        open={httpConfigModalOpen}
        onOpenChange={setHttpConfigModalOpen}
        title="HTTP标签配置"
        width={460}
        footerRight={
          <>
            <AskableModalActionButton onClick={() => setHttpConfigModalOpen(false)}>
              关闭
            </AskableModalActionButton>
            <AskableModalActionButton
              onClick={() => {
                updateHttpTagConfig(draftTagConfig);
                setHttpConfigModalOpen(false);
              }}
            >
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ p: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.875rem', fontSize: 'var(--fs-base)' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {[
              { text: 'GET', active: draftTagConfig.method },
              { text: 'http/1.1', active: draftTagConfig.protocol },
              { text: '200', active: draftTagConfig.status },
              { text: '123 ms', active: draftTagConfig.duration },
              { text: '1.2 MB', active: draftTagConfig.reqSize || draftTagConfig.respSize },
            ].map((pill) => (
              <Box
                key={pill.text}
                component="span"
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: '9999px',
                  px: '10px',
                  py: '2px',
                  fontSize: 'var(--fs-sm)',
                  fontWeight: 600,
                  lineHeight: '18px',
                  backgroundColor: pill.active ? '#49a753' : 'rgba(73, 167, 83, 0.28)',
                  color: pill.active ? '#ffffff' : 'rgba(255, 255, 255, 0.45)',
                  transition: 'background-color 150ms, color 150ms',
                }}
              >
                {pill.text}
              </Box>
            ))}
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {(
              [
                ['method', '方法'],
                ['protocol', '协议'],
                ['status', '状态'],
                ['duration', '用时'],
                ['reqSize', '请求大小'],
                ['respSize', '响应大小'],
              ] as const
            ).map(([key, label]) => (
              <Box
                key={key}
                component="label"
                sx={{ display: 'flex', alignItems: 'center', gap: '0.625rem', cursor: 'pointer', color: 'var(--text-primary)' }}
              >
                <Checkbox
                  checked={draftTagConfig[key]}
                  onCheckedChange={(checked) =>
                    setDraftTagConfig((prev) => ({ ...prev, [key]: Boolean(checked) }))
                  }
                />
                <span>{label}</span>
              </Box>
            ))}
          </Box>
        </Box>
      </AskableModal>
    </>
  );

  if (collapsedPane === 'req') {
    return (
      <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
        <Box sx={{ height: '34px', flexShrink: 0, overflow: 'hidden' }}>{reqPanel}</Box>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>{respPanel}</Box>
        {inspectorModals}
      </Box>
    );
  }
  if (collapsedPane === 'resp') {
    return (
      <Box sx={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
        <Box sx={{ flex: '1 1 0%', minHeight: 0 }}>{reqPanel}</Box>
        <Box sx={{ height: '34px', flexShrink: 0, overflow: 'hidden', borderTop: '0.5px solid var(--border-subtle)' }}>{respPanel}</Box>
        {inspectorModals}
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
      {inspectorModals}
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

const OverviewKVTable: React.FC<{
  rows: OverviewRow[];
  onCopy: (txt: string, label: string) => void;
  onInspectServerAddr?: (addr: string) => void;
  onViewCert?: () => void;
  onDownloadCert?: () => void;
}> = ({ rows, onCopy, onInspectServerAddr, onViewCert, onDownloadCert }) => {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (key: string) =>
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <Box sx={{ width: '100%', fontSize: 'var(--fs-base)' }}>
      {rows.map((row) => {
        if (row.parentExpandKey && collapsedGroups[row.parentExpandKey]) {
          return null;
        }
        const isExpandable = Boolean(row.expandKey);
        const isCollapsed = Boolean(row.expandKey && collapsedGroups[row.expandKey]);
        return (
          <ContextMenu key={row.id}>
            <ContextMenuTrigger asChild>
              <Box
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  const target = e.target as HTMLElement;
                  if (target.closest('button')) return;
                  spawnRipple(e);
                }}
                onClick={() => {
                  const sel = window.getSelection()?.toString();
                  if (sel && sel.length > 0) return;
                  if (isExpandable && row.expandKey) {
                    toggleGroup(row.expandKey);
                    return;
                  }
                  if (row.value) onCopy(row.value, ` ${row.key}`);
                }}
                sx={{
                  position: 'relative',
                  display: 'flex',
                  width: '100%',
                  cursor: row.value || isExpandable ? 'pointer' : 'default',
                  alignItems: 'flex-start',
                  overflow: 'hidden',
                  transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms',
                  '&:hover': { backgroundColor: 'var(--bg-hover)' },
                }}
              >
                <Box
                  sx={{
                    width: '132px',
                    flexShrink: 0,
                    py: '5px',
                    pl: row.indent ? '20px' : '12px',
                    pr: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    color: row.isGroup ? 'var(--text-secondary)' : 'var(--text-primary)',
                    fontWeight: row.isGroup ? 500 : 400,
                  }}
                >
                  {row.indent && (
                    <Box component="span" sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-base)', lineHeight: 1 }}>
                      -
                    </Box>
                  )}
                  <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {row.key}
                  </Box>
                  {isExpandable && (
                    <Box component="span" sx={{ display: 'inline-flex', color: 'var(--text-muted)', ml: 'auto' }}>
                      {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                    </Box>
                  )}
                </Box>
                <Box
                  sx={{
                    userSelect: 'text',
                    minWidth: 0,
                    flex: '1 1 0%',
                    py: '5px',
                    pr: '12px',
                    wordBreak: 'break-all',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  {row.action === 'cert-actions' ? (
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            aria-label="查看"
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewCert?.();
                            }}
                            sx={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 22,
                              height: 22,
                              borderRadius: '4px',
                              color: 'var(--text-secondary)',
                              '&:hover': { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' },
                            }}
                          >
                            <Eye size={13} />
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent>查看</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <ButtonBase
                            type="button"
                            aria-label="保存"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadCert?.();
                            }}
                            sx={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 22,
                              height: 22,
                              borderRadius: '4px',
                              color: 'var(--text-secondary)',
                              '&:hover': { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' },
                            }}
                          >
                            <Download size={13} />
                          </ButtonBase>
                        </TooltipTrigger>
                        <TooltipContent>保存</TooltipContent>
                      </Tooltip>
                    </Box>
                  ) : (
                    <>
                      <Box component="span" sx={{ minWidth: 0, wordBreak: 'break-all' }}>
                        {row.value}
                      </Box>
                      {row.action === 'server-addr' && row.value && (
                        <ButtonBase
                          type="button"
                          title="IP查询"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectServerAddr?.(row.value);
                          }}
                          sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 18,
                            height: 18,
                            flexShrink: 0,
                            borderRadius: '3px',
                            color: 'var(--text-secondary)',
                            '&:hover': { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' },
                          }}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h7v2H5v14h14v-7h2v7q0 .825-.587 1.413T19 21zm4.7-5.3-1.4-1.4L17.6 5H14V3h7v7h-2V6.4z" />
                          </svg>
                        </ButtonBase>
                      )}
                    </>
                  )}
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
        );
      })}
    </Box>
  );
};

const OverviewPane: React.FC<{
  detail: TrafficRecord;
  onCopy: (txt: string, label: string) => void;
}> = ({ detail, onCopy }) => {
  const setViewModal = useAppStore((s) => s.setViewModal);
  const [certModalOpen, setCertModalOpen] = useState(false);

  const model = useMemo(() => buildOverviewModel(detail), [detail]);
  const t = detail.timing;
  const total = Math.max(t.totalMs, 0.1);
  const hasTlsStage = Boolean(
    detail.tls ||
      t.tlsMs > 0 ||
      detail.scheme === 'https' ||
      detail.scheme === 'wss'
  );
  const segments = [
    { label: 'DNS', val: t.dnsMs, color: '#06b6d4' },
    { label: 'TCP Connect', val: t.connectMs, color: '#f59e0b' },
    ...(hasTlsStage ? [{ label: 'TLS Handshake', val: t.tlsMs, color: '#a855f7' }] : []),
    { label: 'Request Sent', val: t.sendMs, color: '#ec4899' },
    { label: 'TTFB (Wait)', val: t.waitMs, color: '#22c55e' },
    { label: 'Download', val: t.receiveMs, color: '#3b82f6' },
  ];
  const showWaterfall = t.totalMs > 0 || segments.some((s) => s.val > 0);

  const cert = detail.tls?.certificate;
  const handleDownloadCert = async () => {
    if (!cert) return;
    const content = cert.pem || [
      `Subject: ${cert.subject.commonName || detail.host}`,
      `Issuer: ${cert.issuer.commonName || ''}`,
      `Valid From: ${formatCertTimestampMs(cert.notBeforeMs)}`,
      `Valid To: ${formatCertTimestampMs(cert.notAfterMs)}`,
      `SHA-1: ${cert.fingerprintSha1 || ''}`,
      `Serial: ${cert.serialNumber || ''}`,
    ].join('\n');
    const baseName = (cert.subject?.commonName || detail.host || 'server')
      .trim()
      .replace(/[\\/:\0]/g, '_');
    await api.saveTextFile(`${baseName || 'server'}.crt`, content);
  };

  return (
    <Box>
      <OverviewKVTable
        rows={model.coreRows}
        onCopy={onCopy}
        onInspectServerAddr={(addr) => {
          const ip = splitAddrPort(addr).host || addr;
          setViewModal({ kind: 'ip-lookup', query: ip });
        }}
      />

      {model.appRows && (
        <CollapsibleSection title="应用程序" defaultOpen>
          <OverviewKVTable rows={model.appRows} onCopy={onCopy} />
        </CollapsibleSection>
      )}

      {model.connectionRows && (
        <CollapsibleSection title="连接" defaultOpen>
          <OverviewKVTable rows={model.connectionRows} onCopy={onCopy} />
        </CollapsibleSection>
      )}

      {model.tlsRows && (
        <CollapsibleSection title="TLS" defaultOpen>
          <OverviewKVTable rows={model.tlsRows} onCopy={onCopy} />
        </CollapsibleSection>
      )}

      {model.certRows && (
        <CollapsibleSection title="服务端证书" defaultOpen>
          <OverviewKVTable
            rows={model.certRows}
            onCopy={onCopy}
            onViewCert={() => setCertModalOpen(true)}
            onDownloadCert={handleDownloadCert}
          />
        </CollapsibleSection>
      )}

      {(model.timingRows.length > 0 || showWaterfall) && (
        <CollapsibleSection title="时间" defaultOpen>
          {model.timingRows.length > 0 && (
            <OverviewKVTable rows={model.timingRows} onCopy={onCopy} />
          )}
          {showWaterfall && (
            <Box sx={{ display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-panel)', px: '0.75rem', py: '0.5rem', borderTop: model.timingRows.length > 0 ? '0.5px solid var(--border-subtle)' : 'none' }}>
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
          )}
        </CollapsibleSection>
      )}

      {model.sizeRows && (
        <CollapsibleSection title="大小" defaultOpen>
          <OverviewKVTable rows={model.sizeRows} onCopy={onCopy} />
        </CollapsibleSection>
      )}

      {cert && (
        <AskableModal
          open={certModalOpen}
          onOpenChange={setCertModalOpen}
          title="证书信息"
          width={620}
          height="min(620px, 85vh)"
          footerLeft={
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  onClick={handleDownloadCert}
                  aria-label="保存"
                  sx={{
                    width: 28,
                    height: 28,
                    borderRadius: '4px',
                    color: 'var(--text-secondary)',
                    '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                  }}
                >
                  <Download size={ICON_SM} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>保存</TooltipContent>
            </Tooltip>
          }
          footerRight={
            <AskableModalActionButton onClick={() => setCertModalOpen(false)}>
              关闭
            </AskableModalActionButton>
          }
        >
          <Scrollbar scrollX={false} defer={false} sx={{ flex: 1, minHeight: 0, height: '100%' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', px: '0.875rem', py: '0.75rem', fontSize: 'var(--fs-base)', userSelect: 'text' }}>
              {[
                { title: '主题名称', info: cert.subject },
                { title: '签发者', info: cert.issuer },
              ].map(({ title, info }) => {
                const entries = [
                  { label: '常用名称', value: info.commonName },
                  { label: '国家或地区', value: info.country },
                  { label: '省/市/自治区', value: info.province },
                  { label: '所在地', value: info.locality },
                  { label: '组织', value: info.organization },
                  { label: '组织单位', value: info.organizationalUnit },
                ].filter((item) => Boolean(item.value));
                if (entries.length === 0) return null;
                return (
                  <Box key={title}>
                    <Box sx={{ color: 'var(--text-primary)', mb: '0.375rem' }}>{title}</Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', pl: '1.25rem' }}>
                      {entries.map((item) => (
                        <Box key={item.label} sx={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem' }}>
                          <Box component="span" sx={{ color: 'var(--text-primary)', flexShrink: 0 }}>
                            {item.label}
                          </Box>
                          <Box component="span" sx={{ color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                            {item.value}
                          </Box>
                        </Box>
                      ))}
                    </Box>
                  </Box>
                );
              })}

              {[
                { label: '版本', value: cert.version ? String(cert.version) : '-' },
                { label: '序列号', value: cert.serialNumber ? cert.serialNumber.toLowerCase() : '-' },
                { label: '签名算法', value: cert.signatureAlgorithm || '-' },
                { label: '指纹SHA-1', value: cert.fingerprintSha1 || '-' },
                { label: '指纹SHA-256', value: cert.fingerprintSha256 || '-' },
                { label: '在此之前无效', value: formatCertTimestampUtcMs(cert.notBeforeMs) },
                { label: '在此之后无效', value: formatCertTimestampUtcMs(cert.notAfterMs) },
              ].map((field) => (
                <Box key={field.label}>
                  <Box sx={{ color: 'var(--text-primary)', mb: '0.25rem' }}>{field.label}</Box>
                  <Box sx={{ color: 'var(--text-secondary)', wordBreak: 'break-all', lineHeight: 1.45 }}>
                    {field.value}
                  </Box>
                </Box>
              ))}
            </Box>
          </Scrollbar>
        </AskableModal>
      )}
    </Box>
  );
};

const KeyValueTable: React.FC<{
  rows: { key: string; value: string }[];
  emptyLabel: string;
  themeMode: 'dark' | 'light' | 'system';
  onCopy: (txt: string, label: string) => void;
}> = ({ rows, emptyLabel, themeMode, onCopy }) => {
  if (rows.length === 0) {
    return <Box sx={{ p: '0.75rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>{emptyLabel}</Box>;
  }
  const resolvedDark =
    themeMode === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
      : themeMode === 'dark';
  const keyColor = resolvedDark ? '#74c476' : '#15803d';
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
  themeMode: 'dark' | 'light' | 'system';
  onCopy: (txt: string, label: string) => void;
}> = ({ headers, themeMode, onCopy }) => (
  <KeyValueTable rows={headers} emptyLabel="无头部字段" themeMode={themeMode} onCopy={onCopy} />
);

function formatTreePreview(value: unknown): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.slice(0, 3).map((v) =>
      typeof v === 'object' && v !== null ? (Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).length}}`) : JSON.stringify(v)
    );
    return `[${items.join(', ')}${value.length > 3 ? ', …' : ''}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  const items = entries.slice(0, 3).map(([k, v]) => {
    const valStr =
      typeof v === 'object' && v !== null ? (Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).length}}`) : JSON.stringify(v);
    return `${k}: ${valStr}`;
  });
  return `{${items.join(', ')}${entries.length > 3 ? ', …' : ''}}`;
}

function treeNodeMatchesSearch(name: string | undefined, value: unknown, q: string): boolean {
  if (!q) return false;
  if (name !== undefined && name.toLowerCase().includes(q)) return true;
  if (typeof value !== 'object' || value === null) {
    return String(value).toLowerCase().includes(q);
  }
  const children = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  return children.some(([k, v]) => treeNodeMatchesSearch(k, v, q));
}

const JsonTreeNode: React.FC<{
  name?: string;
  isArrayItem?: boolean;
  value: unknown;
  path?: string;
  depth?: number;
  searchQuery?: string;
  expandSignal?: { open: boolean; version: number } | null;
  onCopyText?: (txt: string) => void;
}> = ({
  name,
  isArrayItem = false,
  value,
  path = '$',
  depth = 0,
  searchQuery = '',
  expandSignal = null,
  onCopyText,
}) => {
  const [open, setOpen] = useState(depth < 2);
  const q = searchQuery.trim().toLowerCase();
  const isObj = typeof value === 'object' && value !== null;

  React.useEffect(() => {
    if (expandSignal) {
      setOpen(expandSignal.open);
    }
  }, [expandSignal]);

  const hasChildMatch = React.useMemo(
    () => (isObj && q ? treeNodeMatchesSearch(undefined, value, q) : false),
    [isObj, q, value]
  );

  React.useEffect(() => {
    if (q && hasChildMatch) {
      setOpen(true);
    }
  }, [q, hasChildMatch]);

  const rowHoverSx = {
    '& .tree-row-actions': { opacity: 0, transition: 'opacity 120ms' },
    '&:hover': { backgroundColor: 'var(--bg-hover)' },
    '&:hover .tree-row-actions': { opacity: 1 },
  } as const;

  const copyValueText = () => {
    if (!onCopyText) return;
    const txt = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    onCopyText(txt);
  };

  const renderActions = () =>
    onCopyText ? (
      <Box
        className="tree-row-actions"
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', ml: 'auto', pl: '0.5rem', flexShrink: 0 }}
      >
        <Box
          component="span"
          role="button"
          title="复制值"
          onClick={copyValueText}
          sx={{
            px: '4px',
            py: '1px',
            borderRadius: '3px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            '&:hover': { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' },
          }}
        >
          值
        </Box>
        <Box
          component="span"
          role="button"
          title={`复制路径 (${path})`}
          onClick={() => onCopyText(path)}
          sx={{
            px: '4px',
            py: '1px',
            borderRadius: '3px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            '&:hover': { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' },
          }}
        >
          路径
        </Box>
      </Box>
    ) : null;

  const nameMatches = Boolean(q && name !== undefined && name.toLowerCase().includes(q));

  if (!isObj) {
    const valStr = JSON.stringify(value);
    const valMatches = Boolean(q && valStr.toLowerCase().includes(q));
    return (
      <Box
        sx={{
          fontFamily: 'var(--font-mono)',
          fontVariantNumeric: 'tabular-nums',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.375rem',
          py: '3px',
          px: '6px',
          borderRadius: '4px',
          fontSize: 'var(--fs-base)',
          wordBreak: 'break-all',
          ...rowHoverSx,
        }}
      >
        {name !== undefined && (
          <Box
            component="span"
            sx={{
              color: isArrayItem ? 'var(--text-muted)' : '#74c476',
              flexShrink: 0,
              backgroundColor: nameMatches ? 'rgba(232, 125, 30, 0.28)' : 'transparent',
              borderRadius: '2px',
            }}
          >
            {isArrayItem ? `[${name}]:` : `${name}:`}
          </Box>
        )}
        <Box
          component="span"
          sx={{
            color:
              typeof value === 'string'
                ? '#ef5b78'
                : typeof value === 'number'
                  ? '#4eb5f5'
                  : typeof value === 'boolean'
                    ? '#c594c5'
                    : 'var(--text-muted)',
            fontStyle: value === null ? 'italic' : 'normal',
            backgroundColor: valMatches ? 'rgba(232, 125, 30, 0.28)' : 'transparent',
            borderRadius: '2px',
          }}
        >
          {valStr}
        </Box>
        {renderActions()}
      </Box>
    );
  }

  const isArr = Array.isArray(value);
  const entries = isArr
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const countBadge = isArr ? `[${entries.length}]` : `{${entries.length}}`;
  const rootLabel = isArr ? 'Array' : 'Object';

  return (
    <Box>
      <ButtonBase
        type="button"
        onClick={() => setOpen((o) => !o)}
        sx={{
          fontFamily: 'var(--font-mono)',
          fontVariantNumeric: 'tabular-nums',
          display: 'flex',
          width: '100%',
          cursor: 'pointer',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: '0.3rem',
          py: '3px',
          px: '4px',
          borderRadius: '4px',
          textAlign: 'left',
          fontSize: 'var(--fs-base)',
          ...rowHoverSx,
        }}
      >
        <Box component="span" sx={{ display: 'inline-flex', width: '0.875rem', flexShrink: 0, color: 'var(--text-muted)' }}>
          {open ? <ChevronDown size={ICON_SM} /> : <ChevronRight size={ICON_SM} />}
        </Box>
        {name !== undefined ? (
          <Box
            component="span"
            sx={{
              color: isArrayItem ? 'var(--text-muted)' : '#74c476',
              flexShrink: 0,
              backgroundColor: nameMatches ? 'rgba(232, 125, 30, 0.28)' : 'transparent',
              borderRadius: '2px',
            }}
          >
            {isArrayItem ? `[${name}]` : name}
          </Box>
        ) : (
          <Box component="span" sx={{ color: 'var(--text-secondary)', fontWeight: 500, flexShrink: 0 }}>
            {rootLabel}
          </Box>
        )}
        <Box
          component="span"
          sx={{
            fontSize: '11px',
            px: '5px',
            py: '0px',
            borderRadius: '3px',
            backgroundColor: 'var(--bg-input)',
            color: 'var(--text-muted)',
            flexShrink: 0,
          }}
        >
          {countBadge}
        </Box>
        {!open && entries.length > 0 && (
          <Box
            component="span"
            sx={{
              color: 'var(--text-muted)',
              fontSize: 'var(--fs-sm)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {formatTreePreview(value)}
          </Box>
        )}
        {renderActions()}
      </ButtonBase>
      {open && entries.length > 0 && (
        <Box
          sx={{
            ml: '10px',
            pl: '10px',
            borderLeft: '1px solid var(--border-subtle)',
          }}
        >
          {entries.map(([k, v]) => (
            <JsonTreeNode
              key={k}
              name={k}
              isArrayItem={isArr}
              value={v}
              path={isArr ? `${path}[${k}]` : /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`}
              depth={depth + 1}
              searchQuery={searchQuery}
              expandSignal={expandSignal}
              onCopyText={onCopyText}
            />
          ))}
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
  themeMode: 'dark' | 'light' | 'system';
  onCopy: (content: string) => void;
  filename: string;
  extraLeft?: React.ReactNode;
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
  extraLeft,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [treeExpandSignal, setTreeExpandSignal] = useState<{ open: boolean; version: number } | null>(null);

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
  const hexBytes = useMemo(
    () => (effectiveMode === 'hex' ? parseHexDumpBytes(hex) : new Uint8Array(0)),
    [effectiveMode, hex]
  );
  const content = effectiveMode === 'hex' ? '' : formatted;
  const getExportContent = () =>
    effectiveMode === 'hex' ? formatBytesToHexDump(hexBytes) || hex : formatted;

  const modes: { id: BodyFormat; label: string }[] = isBinary
    ? [{ id: 'hex', label: 'Hex' }]
    : isJson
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
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          {extraLeft}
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
          {effectiveMode === 'tree' && parsedJson !== null && (
            <>
              <ButtonBase
                type="button"
                onClick={() => setTreeExpandSignal((s) => ({ open: true, version: (s?.version ?? 0) + 1 }))}
                sx={{ borderRadius: '4px', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', cursor: 'pointer', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
              >
                全部展开
              </ButtonBase>
              <ButtonBase
                type="button"
                onClick={() => setTreeExpandSignal((s) => ({ open: false, version: (s?.version ?? 0) + 1 }))}
                sx={{ borderRadius: '4px', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', cursor: 'pointer', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
              >
                全部收起
              </ButtonBase>
            </>
          )}
          {effectiveMode !== 'hex' && effectiveMode !== 'tree' && (
            <Button
              variant="ghost"
              size="icon-sm"
              title="自动换行"
              onClick={onToggleWrap}
              sx={[wrap && { color: 'var(--accent)' }]}
            >
              <ScriptWrapIcon size={ICON_SM} />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" title="复制内容" onClick={() => onCopy(getExportContent())}>
            <Copy size={ICON_SM} />
          </Button>
          <Button variant="ghost" size="icon-sm" title="下载保存" onClick={() => downloadText(filename, getExportContent())}>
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
          <Box sx={{ p: '0.5rem 0.625rem' }}>
            <JsonTreeNode
              value={parsedJson}
              searchQuery={searchTerm}
              expandSignal={treeExpandSignal}
              onCopyText={onCopy}
            />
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

const ScriptLogsPane: React.FC<{ logs: ScriptLogEntry[] }> = ({ logs }) => (
  <Box sx={{ p: '0.625rem', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
    {logs.length === 0 ? (
      <Box sx={{ py: '2rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
        暂无脚本控制台日志
      </Box>
    ) : (
      logs.map((entry, idx) => (
        <Box
          key={`${entry.timestampMs}-${idx}`}
          sx={{
            borderRadius: '6px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-panel-alt)',
            px: '0.625rem',
            py: '0.45rem',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: '0.2rem', fontSize: 'var(--fs-xs)' }}>
            <Box component="span" sx={{ fontWeight: 600, color: entry.level === 'error' ? 'var(--status-5xx)' : 'var(--accent)' }}>
              {entry.ruleName || 'Script'} · {entry.level === 'error' ? 'ERROR' : 'INFO'}
            </Box>
            <Box component="span" sx={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              {entry.timestampMs ? new Date(entry.timestampMs).toLocaleTimeString() : ''}
            </Box>
          </Box>
          <Box
            component="pre"
            sx={{
              m: 0,
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-sm)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              color: entry.level === 'error' ? 'var(--status-5xx)' : 'var(--text-primary)',
            }}
          >
            {entry.message}
          </Box>
        </Box>
      ))
    )}
  </Box>
);

const MatchedRulesPane: React.FC<{ rules: NonNullable<TrafficRecord['matchedRules']> }> = ({ rules }) => (
  <Box sx={{ p: '0.625rem' }}>
    {rules.map((mr, i) => (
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
