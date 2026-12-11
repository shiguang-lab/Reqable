import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type ColumnSizingState,
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import {
  ADDRESS_COLUMN_OPTIONS,
  COLUMN_OPTIONS,
  COMMON_REQ_HEADER_COLUMNS,
  COMMON_RESP_HEADER_COLUMNS,
  type ColumnOption,
  HEADER_PRIMARY_COLUMNS,
  HEADER_SECONDARY_COLUMNS,
  SIZE_COLUMN_OPTIONS,
  TIME_COLUMN_OPTIONS,
} from './FilterBar';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { downloadText, useWorkspaceStore } from '../../store/workspaceStore';
import {
  CURSOR_COL_RESIZE,
  CURSOR_RESIZE_LEFT,
  CURSOR_RESIZE_RIGHT,
} from '../../lib/cursors';
import {
  AppRealIcon,
  formatBytes,
  formatDuration,
  formatProtocolLabel,
  MediaIcon,
  MethodText,
  statusColor,
} from '../atoms/Badges';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Scrollbar,
} from '../ui';
import type { HeaderEntry, RewriteActionType, RewriteRule, TrafficSummary } from '../../types/models';

const HIGHLIGHT_COLORS: { id: string; label: string; hex: string; bg: string }[] = [
  { id: 'red', label: '红色', hex: '#ef4444', bg: 'rgba(239, 68, 68, 0.14)' },
  { id: 'orange', label: '橙色', hex: '#f97316', bg: 'rgba(249, 115, 22, 0.14)' },
  { id: 'yellow', label: '黄色', hex: '#eab308', bg: 'rgba(234, 179, 8, 0.15)' },
  { id: 'green', label: '绿色', hex: '#22c55e', bg: 'rgba(34, 197, 94, 0.14)' },
  { id: 'cyan', label: '青色', hex: '#06b6d4', bg: 'rgba(6, 182, 212, 0.14)' },
  { id: 'blue', label: '蓝色', hex: '#3b82f6', bg: 'rgba(59, 130, 246, 0.14)' },
  { id: 'purple', label: '紫色', hex: '#a855f7', bg: 'rgba(168, 85, 247, 0.14)' },
];

const getHighlightBg = (colorId?: string) =>
  HIGHLIGHT_COLORS.find((c) => c.id === colorId)?.bg;

function formatServerIP(addr?: string): string {
  const raw = (addr || '').trim();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end > 1) return raw.slice(1, end);
  }
  const idx = raw.lastIndexOf(':');
  if (idx > 0 && raw.indexOf(':') === idx) {
    return raw.slice(0, idx);
  }
  return raw;
}

function formatPort(addr?: string): string {
  const raw = (addr || '').trim();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']:');
    return end > 1 ? raw.slice(end + 2) : '';
  }
  const idx = raw.lastIndexOf(':');
  if (idx > 0 && raw.indexOf(':') === idx) {
    return raw.slice(idx + 1);
  }
  return '';
}

function formatTimestamp(ms?: number): string {
  if (!ms || ms <= 0) return '';
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const mmm = String(Math.floor(ms % 1000)).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${mmm}`;
}

function formatSubDuration(ms?: number): string {
  return ms && ms > 0 ? formatDuration(ms) : '';
}

function formatHeaderLabel(key: string): string {
  return key
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join('-');
}

function buildHeaderOptions(
  defaults: string[],
  prefix: 'reqHeader:' | 'respHeader:',
  items: TrafficSummary[],
  field: 'reqHeaders' | 'respHeaders',
  visibleColumns: string[]
): { id: string; key: string; label: string }[] {
  const byLower = new Map<string, string>();
  for (const name of defaults) {
    byLower.set(name.toLowerCase(), name);
  }
  for (const colId of visibleColumns) {
    if (colId.startsWith(prefix)) {
      const k = colId.slice(prefix.length);
      if (k && !byLower.has(k)) byLower.set(k, formatHeaderLabel(k));
    }
  }
  for (const item of items) {
    const map = item[field];
    if (!map) continue;
    for (const k of Object.keys(map)) {
      const lower = k.toLowerCase();
      if (lower && !byLower.has(lower)) byLower.set(lower, formatHeaderLabel(lower));
    }
  }
  return Array.from(byLower.entries()).map(([key, label]) => ({
    id: `${prefix}${key}`,
    key,
    label,
  }));
}

function renderCellText(
  text: string,
  opts?: { mono?: boolean; fontSize?: string; color?: string }
): React.ReactElement {
  return (
    <Box
      component="span"
      sx={[
        {
          display: 'block',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: opts?.fontSize ?? 'var(--fs-base)',
        },
        Boolean(opts?.mono) && { fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' },
        { color: opts?.color ?? 'var(--text-primary)' },
      ]}
    >
      {text}
    </Box>
  );
}

const columnHelper = createColumnHelper<TrafficSummary>();

export const VirtualTrafficTable: React.FC = () => {
  const items = useAppStore((s) => s.items);
  const appIcons = useAppStore((s) => s.appIcons);
  const selectedId = useAppStore((s) => s.selectedId);
  const selectedIds = useAppStore((s) => s.selectedIds);
  const setSelectedIds = useAppStore((s) => s.setSelectedIds);
  const selectRecord = useAppStore((s) => s.selectRecord);
  const visibleColumns = useAppStore((s) => s.visibleColumns);
  const toggleColumn = useAppStore((s) => s.toggleColumn);
  const resetColumns = useAppStore((s) => s.resetColumns);
  const openAddBookmarkModal = useAppStore((s) => s.openAddBookmarkModal);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const setHighlight = useAppStore((s) => s.setHighlight);
  const setNoteModalRecord = useAppStore((s) => s.setNoteModalRecord);
  const setEditReplayRecord = useAppStore((s) => s.setEditReplayRecord);
  const deleteRecords = useAppStore((s) => s.deleteRecords);
  const replayRecord = useAppStore((s) => s.replayRecord);
  const copyCURL = useAppStore((s) => s.copyCURL);
  const createRewriteFromRecord = useAppStore((s) => s.createRewriteFromRecord);
  const openRewriteRuleModal = useAppStore((s) => s.openRewriteRuleModal);
  const showToast = useAppStore((s) => s.showToast);

  const openRewriteFromRecord = async (row: TrafficSummary, type: RewriteActionType) => {
    const raw = await api.getRecordDetail(row.id).catch(() => null);
    // Wails 绑定返回的是模型实例，先转成纯对象再派生草稿，避免字段丢失
    const detail = raw ? (JSON.parse(JSON.stringify(raw)) as typeof raw) : null;
    const plainHeaders = (list?: HeaderEntry[] | null): HeaderEntry[] =>
      (list ?? []).map((h) => ({ key: h.key, value: h.value }));

    const draft: RewriteRule = {
      id: '',
      folderId: '',
      name: '未命名',
      isEnabled: true,
      order: useAppStore.getState().rewriteConfig.rules.length,
      method: row.method || '',
      url: row.url,
      wildcard: false,
      action: {
        type,
        headers: [],
        body: { type: 1, payload: '' },
      },
    };
    if (type === 1) {
      draft.action.requestLineEnabled = false;
      draft.action.headersEnabled = false;
      draft.action.bodyEnabled = false;
      draft.action.method = detail?.method || row.method || 'GET';
      draft.action.path = detail?.path || row.path || '/';
      draft.action.headers = plainHeaders(detail?.reqHeaders);
      draft.action.body = { type: 1, payload: detail?.reqBodyText ?? '' };
    } else if (type === 2) {
      draft.action.statusLineEnabled = false;
      draft.action.headersEnabled = false;
      draft.action.bodyEnabled = false;
      draft.action.code = detail?.statusCode || row.statusCode || 200;
      draft.action.statusText = detail?.statusText || row.statusText || '';
      draft.action.headers = plainHeaders(detail?.respHeaders);
      draft.action.body = { type: 1, payload: detail?.respBodyText ?? '' };
    } else if (type === 3 || type === 4) {
      draft.action.modifies = [];
    }
    openRewriteRuleModal(draft);
  };

  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [showPathOnly, setShowPathOnly] = useState(false);
  const [compareBaseId, setCompareBaseId] = useState<string | null>(null);
  const lastResizeAtRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLElement | null>(null);

  const reqHeaderOptions = useMemo(
    () => buildHeaderOptions(COMMON_REQ_HEADER_COLUMNS, 'reqHeader:', items, 'reqHeaders', visibleColumns),
    [items, visibleColumns]
  );

  const respHeaderOptions = useMemo(
    () => buildHeaderOptions(COMMON_RESP_HEADER_COLUMNS, 'respHeader:', items, 'respHeaders', visibleColumns),
    [items, visibleColumns]
  );

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: 'dot',
        size: 27,
        minSize: 27,
        maxSize: 27,
        enableSorting: false,
        enableResizing: false,
        header: () => null,
        cell: (info) => {
          const row = info.row.original;
          return (
            <Box component="span" sx={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
              {row.bookmarked ? (
                <Bookmark
                  size={ICON_SM}
                  fill="#f59e0b"
                  style={{ color: '#f59e0b' }}
                />
              ) : (
                <Box component="span"
                  sx={{ height: '8px', width: '8px', borderRadius: '9999px', background: row.state === 'completed'
                        ? '#5ec269'
                        : row.state === 'failed'
                          ? '#f87171'
                          : '#eab242' }} />
              )}
            </Box>
          );
        },
      }),
      columnHelper.accessor('sequence', {
        header: 'ID',
        size: 46,
        minSize: 36,
        cell: (info) => {
          return (
            <Box component="span"
              sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
            >
              {info.getValue()}
            </Box>
          );
        },
      }),
      columnHelper.accessor('mediaCategory', {
        header: '图标',
        size: 56,
        minSize: 44,
        enableSorting: false,
        cell: (info) => {
          const row = info.row.original;
          return (
            <Box component="span" sx={{ display: 'inline-flex', width: '100%', alignItems: 'center', justifyContent: 'flex-start', pl: '0.25rem' }}>
              <MediaIcon
                category={info.getValue()}
                method={row.method}
                state={row.state}
                statusCode={row.statusCode}
              />
            </Box>
          );
        },
      }),
      columnHelper.accessor('method', {
        header: '方法',
        size: 67,
        minSize: 50,
        cell: (info) => (
          <MethodText method={info.getValue()} />
        ),
      }),
      columnHelper.accessor('url', {
        header: 'URL',
        size: 260,
        minSize: 120,
        cell: (info) => {
          const row = info.row.original;
          const displayUrl = showPathOnly ? row.path || row.url : row.url;
          return (
            <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.375rem', pr: '0.5rem' }}>
              {row.hasRewriteHit && (
                <Box component="span"
                  title={`命中重写: ${(row.matchedRuleNames ?? []).join(', ')}`}
                  sx={{
                    display: 'inline-flex',
                    height: 15,
                    flexShrink: 0,
                    alignItems: 'center',
                    gap: '2px',
                    borderRadius: '3px',
                    padding: '0 4px',
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 600,
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  <Sparkles size={ICON_SM} />
                  重写
                </Box>
              )}
              <Box component="span"
                sx={[{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
                title={row.url}
              >
                {displayUrl}
              </Box>
            </Box>
          );
        },
      }),
      columnHelper.accessor('appName', {
        header: '应用程序',
        size: 112,
        minSize: 70,
        cell: (info) => {
          const row = info.row.original;
          const icon = appIcons[row.appId] || appIcons[row.appName];
          return (
            <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.375rem', pr: '0.25rem' }}>
              <AppRealIcon icon={icon} name={row.appName} size={ICON_SM} />
              <Box component="span"
                sx={[{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
              >
                {info.getValue()}
              </Box>
            </Box>
          );
        },
      }),
      columnHelper.accessor('statusCode', {
        header: '状态码',
        size: 64,
        minSize: 50,
        cell: (info) => {
          const row = info.row.original;
          const code = info.getValue();
          return (
            <Box component="span"
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-base)', fontWeight: 500 , color: statusColor(code)
              }}>
              {code > 0
                ? code
                : row.state === 'failed'
                  ? 'ERR'
                  : row.state === 'completed' || row.state === 'aborted'
                    ? ''
                    : '...'}
            </Box>
          );
        },
      }),
      columnHelper.accessor((row) => formatServerIP(row.remoteAddr), {
        id: 'remoteAddr',
        header: '服务器IP',
        size: 120,
        minSize: 80,
        cell: (info) => {
          return (
            <Box component="span"
              sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
            >
              {formatProtocolLabel(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('durationMs', {
        header: '时长',
        size: 72,
        minSize: 56,
        cell: (info) => {
          return (
            <Box component="span"
              sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
            >
              {formatDuration(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('totalSize', {
        header: '大小',
        size: 76,
        minSize: 56,
        cell: (info) => {
          const row = info.row.original;
          return (
            <Box component="span"
              sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}
            >
              {formatBytes(row.respSize || row.totalSize)}
            </Box>
          );
        },
      }),
      columnHelper.accessor('path', {
        header: '名称',
        id: 'name',
        size: 140,
        minSize: 64,
        cell: (info) => {
          const seg = (info.getValue() || '/').split('/').filter(Boolean).pop() || '/';
          return (
            <Box component="span" sx={[{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}>
              {seg}
            </Box>
          );
        },
      }),
      columnHelper.accessor('path', {
        header: '路径',
        id: 'path',
        size: 160,
        minSize: 64,
        cell: (info) => {
          return (
            <Box component="span" sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}>
              {info.getValue() || '/'}
            </Box>
          );
        },
      }),
      columnHelper.accessor('protocol', {
        header: '协议',
        size: 76,
        minSize: 56,
        cell: (info) => {
          return (
            <Box component="span" sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}>
              {formatProtocolLabel(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('host', {
        header: '域名',
        size: 160,
        minSize: 80,
        cell: (info) => {
          return (
            <Box component="span" sx={[{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}>
              {formatProtocolLabel(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('streamId', {
        header: '流ID',
        size: 64,
        minSize: 48,
        cell: (info) => {
          return (
            <Box component="span" sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)' }, { color: 'var(--text-primary)' }]}>
              {formatProtocolLabel(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('hasRewriteHit', {
        header: '拦截器',
        size: 80,
        minSize: 56,
        cell: (info) => {
          const names = info.row.original.matchedRuleNames ?? [];
          return (
            <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--accent)' }}>
              {names.length > 0 ? names.join(', ') : ''}
            </Box>
          );
        },
      }),
      columnHelper.accessor('appId', {
        header: '应用ID',
        size: 140,
        minSize: 70,
        cell: (info) => {
          return (
            <Box component="span" sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-sm)' }, { color: 'var(--text-primary)' }]}>
              {formatProtocolLabel(info.getValue())}
            </Box>
          );
        },
      }),
      columnHelper.accessor('note', {
        header: '备注',
        size: 140,
        minSize: 64,
        cell: (info) => (
          <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--warn-yellow)' }}>
            {info.getValue() || ''}
          </Box>
        ),
      }),
      columnHelper.accessor('connectionId', {
        header: '连接ID',
        size: 72,
        minSize: 52,
        cell: (info) => renderCellText(info.getValue() || '', { mono: true }),
      }),
      columnHelper.accessor('source', {
        header: '来源',
        size: 84,
        minSize: 56,
        cell: (info) => renderCellText(info.getValue() || ''),
      }),
      columnHelper.accessor('proxy', {
        header: '代理',
        size: 120,
        minSize: 64,
        cell: (info) => renderCellText(info.getValue() || '', { mono: true }),
      }),
      columnHelper.accessor('device', {
        header: '设备',
        size: 96,
        minSize: 60,
        cell: (info) => renderCellText(info.getValue() || ''),
      }),
      columnHelper.accessor((row) => formatPort(row.remoteAddr) || row.port || '', {
        id: 'serverPort',
        header: '服务器端口',
        size: 84,
        minSize: 60,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => row.remoteAddr || (row.host && row.port ? `${row.host}:${row.port}` : ''), {
        id: 'serverAddr',
        header: '服务器地址',
        size: 150,
        minSize: 90,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => formatServerIP(row.clientAddr), {
        id: 'clientIp',
        header: '客户端IP',
        size: 120,
        minSize: 80,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => formatPort(row.clientAddr), {
        id: 'clientPort',
        header: '客户端端口',
        size: 84,
        minSize: 60,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => row.clientAddr || '', {
        id: 'clientAddr',
        header: '客户端地址',
        size: 150,
        minSize: 90,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.startMs || row.timestampMs || 0, {
        id: 'startTime',
        header: '开始时间',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => {
        const start = row.timing?.startMs || row.timestampMs || 0;
        return start > 0 ? start + (row.durationMs || 0) : 0;
      }, {
        id: 'endTime',
        header: '结束时间',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.dnsMs ?? 0, {
        id: 'dnsMs',
        header: 'DNS耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.connectMs ?? 0, {
        id: 'connectMs',
        header: '连接耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.tlsMs ?? 0, {
        id: 'tlsMs',
        header: 'TLS耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.sendMs ?? 0, {
        id: 'sendMs',
        header: '发送耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.waitMs ?? 0, {
        id: 'waitMs',
        header: '等待耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.receiveMs ?? 0, {
        id: 'receiveMs',
        header: '接收耗时',
        size: 80,
        minSize: 56,
        cell: (info) => renderCellText(formatSubDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor('reqSize', {
        id: 'reqSize',
        header: '请求体大小',
        size: 88,
        minSize: 60,
        cell: (info) => renderCellText(formatBytes(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor('respSize', {
        id: 'respSize',
        header: '响应体大小',
        size: 88,
        minSize: 60,
        cell: (info) => renderCellText(formatBytes(info.getValue()), { mono: true }),
      }),
      ...reqHeaderOptions.map((h) =>
        columnHelper.accessor((row) => row.reqHeaders?.[h.key] ?? '', {
          id: h.id,
          header: `请求: ${h.label}`,
          size: 140,
          minSize: 70,
          cell: (info) => renderCellText(info.getValue(), { mono: true }),
        })
      ),
      ...respHeaderOptions.map((h) =>
        columnHelper.accessor((row) => row.respHeaders?.[h.key] ?? '', {
          id: h.id,
          header: `响应: ${h.label}`,
          size: 140,
          minSize: 70,
          cell: (info) => renderCellText(info.getValue(), { mono: true }),
        })
      ),
    ],
    [showPathOnly, appIcons, reqHeaderOptions, respHeaderOptions]
  );

  const columnVisibility = useMemo(() => {
    const vis: Record<string, boolean> = {};
    for (const c of COLUMN_OPTIONS) {
      vis[c.id] = visibleColumns.includes(c.id);
    }
    for (const c of reqHeaderOptions) {
      vis[c.id] = visibleColumns.includes(c.id);
    }
    for (const c of respHeaderOptions) {
      vis[c.id] = visibleColumns.includes(c.id);
    }
    return vis;
  }, [visibleColumns, reqHeaderOptions, respHeaderOptions]);

  const table = useReactTable({
    data: items,
    columns,
    state: { sorting, columnSizing, columnVisibility },
    onSortingChange: setSorting,
    onColumnSizingChange: setColumnSizing,
    columnResizeMode: 'onChange',
    enableSortingRemoval: true,
    sortDescFirst: false,
    getCoreRowModel: getCoreRowModel(),
    // Only applies when `sorting` is non-empty; empty keeps capture order.
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 24,
    overscan: 14,
  });

  const lastScrolledIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId || lastScrolledIdRef.current === selectedId) return;
    const idx = rows.findIndex((r) => r.original.id === selectedId);
    if (idx >= 0) {
      lastScrolledIdRef.current = selectedId;
      rowVirtualizer.scrollToIndex(idx, { align: 'auto' });
    }
  }, [selectedId, rows, rowVirtualizer]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (rows.length === 0) return;
    const idx = rows.findIndex((r) => r.original.id === selectedId);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = rows[Math.min(rows.length - 1, idx < 0 ? 0 : idx + 1)];
      if (next) void selectRecord(next.original.id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = rows[Math.max(0, idx <= 0 ? 0 : idx - 1)];
      if (prev) void selectRecord(prev.original.id);
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c' && selectedId) {
      e.preventDefault();
      void copyCURL(selectedId);
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Enter' && selectedId) {
      e.preventDefault();
      void handleEditReplay(selectedId);
    } else if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      const targetIds = selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : [];
      if (targetIds.length > 0) void deleteRecords(targetIds);
    }
  };

  const handleEditReplay = async (id: string) => {
    const detail = await api.getRecordDetail(id).catch(() => null);
    if (detail) setEditReplayRecord(detail);
  };

  const copyDetailField = async (id: string, kind: 'reqHeaders' | 'respHeaders' | 'reqBody' | 'respBody' | 'raw' | 'json') => {
    const detail = await api.getRecordDetail(id).catch(() => null);
    if (!detail) return;
    let out = '';
    if (kind === 'reqHeaders') {
      out = (detail.reqHeaders ?? []).map((h) => `${h.key}: ${h.value}`).join('\n');
    } else if (kind === 'respHeaders') {
      out = (detail.respHeaders ?? []).map((h) => `${h.key}: ${h.value}`).join('\n');
    } else if (kind === 'reqBody') {
      out = detail.reqBodyText ?? '';
    } else if (kind === 'respBody') {
      out = detail.respBodyText ?? '';
    } else if (kind === 'raw') {
      out = `${detail.reqRaw ?? ''}\n\n${detail.respRaw ?? ''}`.trim();
    } else if (kind === 'json') {
      out = JSON.stringify(detail, null, 2);
    }
    await navigator.clipboard.writeText(out);
    showToast('已复制到剪贴板');
  };

  const exportHAR = async (ids: string[]) => {
    const content = await api.exportHAR(ids);
    downloadText(content, `askable-${Date.now()}.har`, 'application/json');
    showToast(`已导出 ${ids.length} 条记录为 HAR`);
  };

  const addToCollection = async (row: TrafficSummary) => {
    const detail = await api.getRecordDetail(row.id).catch(() => null);
    const name = window.prompt('保存 API 到集合', `${row.method} ${row.host}${row.path}`)?.trim();
    if (!name) return;
    await useWorkspaceStore.getState().saveRequest({
      id: '',
      name,
      method: row.method,
      url: row.url,
      headers: detail?.reqHeaders ?? [],
      body: detail?.reqBodyText ?? '',
    });
  };

  const addToRest = async (row: TrafficSummary) => {
    const detail = await api.getRecordDetail(row.id).catch(() => null);
    useAppStore.getState().openNewRestTab({
      title: `${row.method} ${row.host}${row.path}`,
      method: row.method,
      url: row.url,
      headers: detail?.reqHeaders ?? [],
      body: detail?.reqBodyText ?? '',
    });
  };

  const setSSLEnabledForHost = async (host: string, bypass: boolean) => {
    const current = useAppStore.getState().prefs.sslBypassHosts ?? [];
    const next = bypass
      ? Array.from(new Set([...current, host]))
      : current.filter((item) => item !== host);
    await api.setSSLBypassHosts(next);
    useAppStore.setState((s) => ({ prefs: { ...s.prefs, sslBypassHosts: next } }));
    showToast(bypass ? `已绕过 ${host} 的 SSL 代理` : `已启用 ${host} 的 SSL 代理`);
  };

  const scheduledReplay = (ids: string[]) => {
    const seconds = Number(window.prompt('间隔多少秒重发？', '5'));
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    let round = 0;
    const timer = window.setInterval(() => {
      round += 1;
      void Promise.all(ids.map((id) => useAppStore.getState().replayRecord(id)));
      showToast(`第 ${round} 轮重发已发送`);
      if (round >= 10) window.clearInterval(timer);
    }, seconds * 1000);
    showToast(`已开始定时重发，共 10 轮，间隔 ${seconds} 秒`);
  };

  const compareWithBase = async (row: TrafficSummary) => {
    if (!compareBaseId) {
      showToast('请先设置对比基准');
      return;
    }
    const [base, current] = await Promise.all([
      api.getRecordDetail(compareBaseId).catch(() => null),
      api.getRecordDetail(row.id).catch(() => null),
    ]);
    if (!base || !current) {
      showToast('对比记录不存在');
      return;
    }
    useWorkspaceStore.getState().showInfo('请求对比', [
      `方法：${base.method} → ${current.method}`,
      `URL：${base.url} → ${current.url}`,
      `状态码：${base.statusCode} → ${current.statusCode}`,
      `耗时：${base.timing.totalMs.toFixed(1)}ms → ${current.timing.totalMs.toFixed(1)}ms`,
      `请求体大小：${base.reqBodySize} → ${current.reqBodySize}`,
      `响应体大小：${base.respBodySize} → ${current.respBodySize}`,
    ]);
  };

  const handleRowClick = (row: TrafficSummary, rowIndex: number, e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey) {
      const exists = selectedIds.includes(row.id);
      const next = exists ? selectedIds.filter((id) => id !== row.id) : [...selectedIds, row.id];
      setSelectedIds(next);
      void selectRecord(row.id);
      return;
    }
    if (e.shiftKey && selectedId) {
      const anchor = rows.findIndex((r) => r.original.id === selectedId);
      if (anchor >= 0) {
        const [start, end] = anchor < rowIndex ? [anchor, rowIndex] : [rowIndex, anchor];
        setSelectedIds(rows.slice(start, end + 1).map((r) => r.original.id));
        return;
      }
    }
    setSelectedIds([row.id]);
    void selectRecord(row.id);
  };

  const flatHeaders = table.getFlatHeaders();
  const minTotalWidth = flatHeaders.reduce((acc, h) => acc + h.getSize(), 0);
  const gridTemplate = flatHeaders.map((h) => `${h.getSize()}px`).join(' ');

  const activeResizingHeader = flatHeaders.find((h) => h.column.getIsResizing());
  const activeResizeCursor = activeResizingHeader
    ? activeResizingHeader.getSize() <= (activeResizingHeader.column.columnDef.minSize ?? 36)
      ? CURSOR_RESIZE_RIGHT
      : activeResizingHeader.column.columnDef.maxSize &&
          activeResizingHeader.getSize() >= activeResizingHeader.column.columnDef.maxSize
        ? CURSOR_RESIZE_LEFT
        : CURSOR_COL_RESIZE
    : '';

  useEffect(() => {
    if (!activeResizeCursor) return;
    document.body.style.setProperty('--active-resize-cursor', activeResizeCursor);
    document.body.classList.add('force-resize-cursor');
    return () => {
      document.body.classList.remove('force-resize-cursor');
      document.body.style.removeProperty('--active-resize-cursor');
    };
  }, [activeResizeCursor]);

  return (
    <Box
      tabIndex={0}
      onKeyDown={handleKeyDown}
      sx={{ position: 'relative', height: '100%', width: '100%', outline: 'none' }}
    >
    <Scrollbar
      ref={scrollContainerRef}
      defer={false}
      sx={{ height: '100%', width: '100%', backgroundColor: 'var(--bg-panel)' }}
    >
      {/* Unified full-width wrapper so Header + Zebra Background + Rows scroll horizontally together */}
      <Box
        sx={{ display: 'flex', minHeight: '100%', width: '100%', flexDirection: 'column' , minWidth: minTotalWidth
      }}>
        {/* Sticky Table Header matching Askable: 30px height, 1px #434343 column dividers, width resize + click sort + right-click column picker */}
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <Box
              sx={{ position: 'sticky', top: '0px', zIndex: 10, display: 'grid', height: '30px', flexShrink: 0, alignItems: 'center', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-table-head)', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' , gridTemplateColumns: gridTemplate
            }}>
          {table.getHeaderGroups()[0].headers.map((header) => {
            const sorted = header.column.getIsSorted();
            const canResize = header.column.getCanResize();
            const canSort = header.column.getCanSort();
            const curSize = header.getSize();
            const minSize = header.column.columnDef.minSize ?? 36;
            const maxSize = header.column.columnDef.maxSize;
            const resizeCursor =
              curSize <= minSize
                ? CURSOR_RESIZE_RIGHT
                : maxSize && curSize >= maxSize
                  ? CURSOR_RESIZE_LEFT
                  : CURSOR_COL_RESIZE;
            const label =
              header.id === 'url' && showPathOnly
                ? '路径'
                : flexRender(header.column.columnDef.header, header.getContext());
            return (
              <Box
                key={header.id}
                sx={{
                  position: 'relative',
                  display: 'flex',
                  height: '100%',
                  minWidth: 0,
                  borderRight: '1px solid #434343',
                }}
              >
                <ButtonBase
                  type="button"
                  disableRipple={!canSort}
                  disabled={!canSort && header.id === 'dot'}
                  onClick={(e) => {
                    if (Date.now() - lastResizeAtRef.current < 200) return;
                    if (!canSort) return;
                    header.column.getToggleSortingHandler()?.(e);
                  }}
                  sx={[
                    {
                      display: 'flex',
                      width: '100%',
                      height: '100%',
                      minWidth: 0,
                      alignItems: 'center',
                      gap: '0.25rem',
                      px: header.id === 'dot' ? 0 : '0.625rem',
                      justifyContent: header.id === 'dot' ? 'center' : 'flex-start',
                      borderRadius: 0,
                      color: 'inherit',
                      userSelect: 'none',
                      textAlign: 'left',
                    },
                    canSort && {
                      cursor: 'pointer',
                      '&:hover': { backgroundColor: 'var(--bg-hover)', color: '#ffffff' },
                    },
                  ]}
                >
                  <Box
                    component="span"
                    sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
                  >
                    {label}
                  </Box>
                  {/* Only the active sort column shows a line chevron; unsorted columns stay clean */}
                  {canSort && sorted && (
                    <Box
                      component="span"
                      aria-hidden
                      sx={{
                        ml: 'auto',
                        display: 'inline-flex',
                        flexShrink: 0,
                        alignItems: 'center',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {sorted === 'asc' ? (
                        <ChevronUp size={14} strokeWidth={1.75} />
                      ) : (
                        <ChevronDown size={14} strokeWidth={1.75} />
                      )}
                    </Box>
                  )}
                </ButtonBase>

                {canResize && (
                  <Box
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      const markResizeEnd = () => {
                        lastResizeAtRef.current = Date.now();
                        window.removeEventListener('mouseup', markResizeEnd);
                      };
                      window.addEventListener('mouseup', markResizeEnd);
                      header.getResizeHandler()(e);
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      const markResizeEnd = () => {
                        lastResizeAtRef.current = Date.now();
                        window.removeEventListener('touchend', markResizeEnd);
                      };
                      window.addEventListener('touchend', markResizeEnd);
                      header.getResizeHandler()(e);
                    }}
                    sx={{
                      position: 'absolute',
                      right: '-4px',
                      top: 0,
                      bottom: 0,
                      zIndex: 20,
                      width: '9px',
                      backgroundColor: header.column.getIsResizing()
                        ? 'var(--accent-soft)'
                        : 'transparent',
                      cursor: resizeCursor,
                    }}
                  />
                )}
              </Box>
            );
          })}
            </Box>
          </ContextMenuTrigger>
          <ContextMenuContent sx={{ width: '176px' }}>
            {(() => {
              const renderColItem = (col: ColumnOption) => {
                const checked = visibleColumns.includes(col.id);
                return (
                  <ContextMenuItem key={col.id} onSelect={() => toggleColumn(col.id)}>
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0, textAlign: 'center', fontSize: 'var(--fs-sm)' }}>{checked ? '✓' : ''}</Box>
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.label}</Box>
                  </ContextMenuItem>
                );
              };
              const renderSubGroup = (label: string, options: ColumnOption[], contentSx?: Record<string, unknown>) => (
                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                    <Box component="span">{label}</Box>
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent sx={{ minWidth: '152px', maxHeight: '360px', ...contentSx }}>
                    {options.map(renderColItem)}
                  </ContextMenuSubContent>
                </ContextMenuSub>
              );
              return (
                <>
                  <ContextMenuItem onSelect={() => setShowPathOnly((v) => !v)}>
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0, textAlign: 'center', fontSize: 'var(--fs-sm)' }}>
                      {showPathOnly ? '✓' : ''}
                    </Box>
                    <Box component="span">仅显示路径</Box>
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={sorting.length === 0}
                    onSelect={() => setSorting([])}
                  >
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                    <Box component="span">清除排序</Box>
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  {HEADER_PRIMARY_COLUMNS.map(renderColItem)}
                  <ContextMenuSeparator />
                  {HEADER_SECONDARY_COLUMNS.map(renderColItem)}
                  {renderSubGroup('地址', ADDRESS_COLUMN_OPTIONS)}
                  {renderSubGroup('时间', TIME_COLUMN_OPTIONS)}
                  {renderSubGroup('大小', SIZE_COLUMN_OPTIONS)}
                  <ContextMenuSeparator />
                  {renderSubGroup('请求头部', reqHeaderOptions, { minWidth: '196px' })}
                  {renderSubGroup('响应头部', respHeaderOptions, { minWidth: '216px' })}
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => resetColumns()}>
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                    <Box component="span">重置全部</Box>
                  </ContextMenuItem>
                </>
              );
            })()}
          </ContextMenuContent>
        </ContextMenu>

        {/* Zebra-striped body covering 100% of scrollable width & height */}
        <Box sx={{ backgroundImage: 'repeating-linear-gradient(to bottom, var(--bg-panel) 0px, var(--bg-panel) 24px, var(--bg-panel-alt) 24px, var(--bg-panel-alt) 48px)', backgroundAttachment: 'local', position: 'relative', flex: '1 1 0%', width: '100%' }}>
          {rows.length > 0 && (
            <Box sx={{ position: 'relative', width: '100%' , height: rowVirtualizer.getTotalSize()}}>
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const tableRow = rows[vRow.index];
                const row = tableRow.original;
                const isSelected = row.id === selectedId || selectedIds.includes(row.id);
                const actionIds = selectedIds.includes(row.id) && selectedIds.length > 1 ? selectedIds : [row.id];
                const hlBg = !isSelected ? getHighlightBg(row.highlight) : undefined;

                return (
                  <ContextMenu key={row.id}>
                    <ContextMenuTrigger asChild>
                      <Box
                        onMouseDown={(e) => {
                          if (e.shiftKey) e.preventDefault();
                        }}
                        onClick={(e) => handleRowClick(row, vRow.index, e)}
                        onDoubleClick={() => void selectRecord(row.id, true)}
                        onContextMenu={() => {
                          if (!selectedIds.includes(row.id)) {
                            setSelectedIds([row.id]);
                          }
                          void selectRecord(row.id);
                        }}
                        style={{
                          transform: `translateY(${vRow.start}px)`,
                          gridTemplateColumns: gridTemplate,
                          backgroundColor: hlBg,
                        }}
                        sx={[{ position: 'absolute', left: '0px', top: '0px', display: 'grid', height: '24px', width: '100%', cursor: 'pointer', alignItems: 'center', fontSize: 'var(--fs-base)' }, isSelected ? { backgroundColor: 'var(--bg-selected)', boxShadow: 'inset 2px 0 0 var(--accent)' } : { '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
                      >
                        {tableRow.getVisibleCells().map((cell) => (
                          <Box
                            key={cell.id}
                            sx={[
                              { minWidth: 0, overflow: 'hidden', px: '0.625rem' },
                              cell.column.id === 'dot' && { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', px: '0px' },
                            ]}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </Box>
                        ))}
                      </Box>
                    </ContextMenuTrigger>

                    <ContextMenuContent sx={{ width: '196px' }}>
                      <ContextMenuItem onSelect={() => void copyCURL(row.id)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>复制cURL</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘C</Box>
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>复制</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '168px' }}>
                          <ContextMenuItem onSelect={() => { void navigator.clipboard.writeText(row.url); showToast('已复制 URL'); }}>
                            复制URL
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => { void navigator.clipboard.writeText(row.host); showToast('已复制域名'); }}>
                            复制域名
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => { void navigator.clipboard.writeText(row.path); showToast('已复制路径'); }}>
                            复制路径
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              try {
                                const q = new URL(row.url).search.replace(/^\?/, '');
                                void navigator.clipboard.writeText(q);
                                showToast('已复制 Query');
                              } catch {
                                showToast('无 Query 参数');
                              }
                            }}
                          >
                            复制Query
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => { void navigator.clipboard.writeText(formatServerIP(row.remoteAddr)); showToast('已复制服务器IP'); }}>
                            复制服务器IP
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'raw')}>
                            复制请求
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'reqHeaders')}>
                            复制请求头
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'reqBody')}>
                            复制请求体
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'raw')}>
                            复制响应
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'respHeaders')}>
                            复制响应头
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'respBody')}>
                            复制响应体
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>选择</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '184px' }}>
                          <ContextMenuItem onSelect={() => setSelectedIds(items.filter((x) => x.host === row.host).map((x) => x.id))}>
                            选择同域名 ({items.filter((x) => x.host === row.host).length})
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => setSelectedIds(items.filter((x) => x.path === row.path).map((x) => x.id))}>
                            选择同路径 ({items.filter((x) => x.path === row.path).length})
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => setSelectedIds(items.filter((x) => x.appId === row.appId).map((x) => x.id))}>
                            选择同应用 ({items.filter((x) => x.appId === row.appId).length})
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => setSelectedIds(items.filter((x) => x.statusCode === row.statusCode).map((x) => x.id))}>
                            选择同状态码 ({items.filter((x) => x.statusCode === row.statusCode).length})
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => setSelectedIds(items.map((x) => x.id))}>
                            全选 ({items.length})
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => setSelectedIds(items.filter((x) => !selectedIds.includes(x.id)).map((x) => x.id))}>
                            反选
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => setSelectedIds([row.id])}>
                            仅选当前项
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>查看</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '164px' }}>
                          <ContextMenuItem onSelect={() => void selectRecord(row.id, true)}>
                            详情面板
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void handleEditReplay(row.id)}>
                            新窗口
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void api.openExternalURL(row.url)}>
                            浏览器打开
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>对比</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => {
                            setCompareBaseId(row.id);
                            showToast('已设为对比基准');
                          }}>
                            设为对比基准
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void compareWithBase(row)}>
                            与基准对比
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => {
                            setCompareBaseId(null);
                            showToast('已清除对比基准');
                          }}>
                            清除基准
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>导出</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '164px' }}>
                          <ContextMenuItem onSelect={() => void copyCURL(row.id)}>
                            cURL
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'raw')}>
                            原始报文
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void copyDetailField(row.id, 'json')}>
                            JSON
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void exportHAR(actionIds)}>
                            HAR
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => {
                        void navigator.clipboard.writeText(row.url);
                        showToast('链接已复制，可分享给同事');
                      }}>
                        分享
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuItem onSelect={() => void handleEditReplay(row.id)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>编辑</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘Enter</Box>
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>重发</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => void replayRecord(row.id)}>
                            立即重发
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => {
                            void Promise.all(actionIds.map((id) => useAppStore.getState().replayRecord(id)));
                            showToast(`已重发 ${actionIds.length} 条请求`);
                          }}>
                            批量重发
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => scheduledReplay(actionIds)}>
                            定时重发
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => setNoteModalRecord({ id: row.id, note: row.note ?? '' })}>
                        {row.note ? '编辑备注' : '添加备注'}
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>SSL代理</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => void setSSLEnabledForHost(row.host, false)}>
                            启用此域名
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void setSSLEnabledForHost(row.host, true)}>
                            绕过此域名
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>镜像</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('mirror')}>
                            添加规则
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('mirror')}>
                            管理规则
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>网关</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('gateway')}>
                            屏蔽此URL
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('gateway')}>
                            屏蔽此域名
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('gateway')}>
                            管理规则
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>脚本</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => {
                            const draft = {
                              id: '',
                              name: `${row.host} 脚本`,
                              url: row.url,
                              wildcard: true,
                              enabled: true,
                              onRequest: true,
                              onResponse: false,
                              code: 'def handle(ctx):\n    return ctx\n',
                            };
                            useWorkspaceStore.setState({ scriptModalOpen: true, scriptDraft: draft });
                          }}>
                            新建脚本
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useWorkspaceStore.getState().openScriptModal()}>
                            管理脚本
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>重写</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => void openRewriteFromRecord(row, 0)}>
                            重定向URL
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void openRewriteFromRecord(row, 1)}>
                            替换请求
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void openRewriteFromRecord(row, 2)}>
                            替换响应
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void openRewriteFromRecord(row, 3)}>
                            修改请求
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void openRewriteFromRecord(row, 4)}>
                            修改响应
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>断点</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '156px' }}>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('breakpoint')}>
                            断点此URL
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('breakpoint')}>
                            断点请求
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('breakpoint')}>
                            断点响应
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => useAppStore.getState().setInterceptionModalTab('breakpoint')}>
                            管理规则
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>高亮</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '152px' }}>
                          {HIGHLIGHT_COLORS.map((c) => (
                            <ContextMenuItem key={c.id} onSelect={() => void setHighlight(actionIds, c.id)}>
                              <Box component="span"
                                sx={{ display: 'inline-block', height: '0.625rem', width: '0.625rem', borderRadius: '9999px' , background: c.hex }} />
                              <Box component="span">{c.label}</Box>
                            </ContextMenuItem>
                          ))}
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void setHighlight(actionIds, '')}>
                            清除高亮
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>书签</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '152px' }}>
                          <ContextMenuItem
                            disabled={!row.host}
                            onSelect={() => {
                              const host = row.host;
                              window.setTimeout(() => {
                                openAddBookmarkModal({
                                  kind: 'domain',
                                  host,
                                  path: '',
                                  initialPattern: host,
                                });
                              }, 0);
                            }}
                          >
                            添加域名
                          </ContextMenuItem>
                          <ContextMenuItem
                            disabled={!row.host || !row.path || row.path === '/'}
                            onSelect={() => {
                              const host = row.host;
                              const path = row.path || '';
                              const initialPattern = `${host}/${path.replace(/^\//, '')}`;
                              window.setTimeout(() => {
                                openAddBookmarkModal({
                                  kind: 'path',
                                  host,
                                  path,
                                  initialPattern,
                                });
                              }, 0);
                            }}
                          >
                            添加路径
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem
                        onSelect={() => void toggleFavorite(row.id, !row.favorited)}
                      >
                        {row.favorited ? '移出我的收藏' : '加入我的收藏'}
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>添加到</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '152px' }}>
                          <ContextMenuItem onSelect={() => void addToCollection(row)}>
                            集合
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void addToRest(row)}>
                            API 测试
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => void deleteRecords(actionIds)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>删除{actionIds.length > 1 ? ` (${actionIds.length})` : ''}</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘⌫</Box>
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </Box>
          )}
        </Box>
      </Box>
    </Scrollbar>
    </Box>
  );
};
