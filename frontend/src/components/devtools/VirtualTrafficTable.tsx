import { ICON_SM } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ColumnSizingState,
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type Row,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { OverlayScrollbarsComponentRef } from 'overlayscrollbars-react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  CircleMinus,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  ADDRESS_COLUMN_OPTIONS,
  COLUMN_OPTIONS,
  COMMON_REQ_HEADER_COLUMNS,
  COMMON_RESP_HEADER_COLUMNS,
  type ColumnOption,
  HEADER_APP_COLUMNS,
  HEADER_CORE_COLUMNS,
  HEADER_PRIMARY_COLUMNS,
  SIZE_COLUMN_OPTIONS,
  TIME_COLUMN_OPTIONS,
} from './FilterBar';
import { api } from '../../services/api';
import { useAppStore, type SessionTabState } from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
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
  AskableModal,
  AskableModalActionButton,
  Checkbox,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Scrollbar,
  TextInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui';
import type {
  HeaderEntry,
  RewriteActionType,
  RewriteRule,
  TrafficRecord,
  TrafficSummary,
} from '../../types/models';
import { ensureSSLProxyProfiles } from '../../types/models';

/** Official highlight colors — text color (not row wash). */
const HIGHLIGHT_COLORS: { id: string; label: string; hex: string; shortcut: string }[] = [
  { id: 'red', label: '红色', hex: '#ef4444', shortcut: '⌥1' },
  { id: 'yellow', label: '黄色', hex: '#eab308', shortcut: '⌥2' },
  { id: 'green', label: '绿色', hex: '#22c55e', shortcut: '⌥3' },
  { id: 'blue', label: '蓝色', hex: '#3b82f6', shortcut: '⌥4' },
  { id: 'cyan', label: '青色', hex: '#06b6d4', shortcut: '⌥5' },
  { id: 'strike', label: '划线', hex: '', shortcut: '⌥-' },
];

const getHighlightTextColor = (colorId?: string) => {
  if (!colorId || colorId === 'strike') return undefined;
  return HIGHLIGHT_COLORS.find((c) => c.id === colorId)?.hex;
};

const isHighlightStrike = (colorId?: string) => colorId === 'strike';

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

function formatHeaderLabel(key: string): string {
  return key
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join('-');
}

function lookupHeaderValue(map: Record<string, string> | undefined, key: string): string {
  if (!map) return '';
  if (map[key] !== undefined) return map[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase() === lower) return v;
  }
  return '';
}

/** Status cell text: code / ERR / ... / empty — used as first column when copying a row. */
function formatStatusValue(row: TrafficSummary): string {
  if (row.statusCode > 0) return String(row.statusCode);
  if (row.state === 'failed') return 'ERR';
  if (row.state === 'completed' || row.state === 'aborted') return '';
  return '...';
}

/** Plain-text cell value for clipboard export of a traffic row. */
function formatTrafficColumnValue(colId: string, row: TrafficSummary): string {
  if (colId.startsWith('reqHeader:')) {
    return lookupHeaderValue(row.reqHeaders, colId.slice('reqHeader:'.length));
  }
  if (colId.startsWith('respHeader:')) {
    return lookupHeaderValue(row.respHeaders, colId.slice('respHeader:'.length));
  }
  switch (colId) {
    case 'dot':
      return formatStatusValue(row);
    case 'sequence':
      return String(row.sequence ?? '');
    case 'icon':
      return row.mediaCategory || '';
    case 'method':
      return row.method || '';
    case 'url':
      return row.url || '';
    case 'appName':
      return row.appName || '';
    case 'statusCode':
      return formatStatusValue(row);
    case 'remoteAddr':
      return formatServerIP(row.remoteAddr);
    case 'durationMs':
      return formatDuration(row.durationMs);
    case 'totalSize':
      return formatBytes(row.respSize || row.totalSize);
    case 'name': {
      const seg = (row.path || '/').split('/').filter(Boolean).pop() || '/';
      return seg;
    }
    case 'path':
      return row.path || '/';
    case 'protocol':
      return formatProtocolLabel(row.protocol);
    case 'host':
      return row.host || '';
    case 'streamId':
      return row.streamId ?? '';
    case 'hasRewriteHit':
      return (row.matchedRuleNames ?? []).join(', ');
    case 'appId':
      return row.appId || '';
    case 'note':
      return row.note || '';
    case 'connectionId':
      return row.connectionId || '';
    case 'source':
      return row.source || '';
    case 'proxy':
      return row.proxy || '';
    case 'device':
      return row.device || '';
    case 'serverPort':
      return formatPort(row.remoteAddr) || row.port || '';
    case 'clientIp':
      return formatServerIP(row.clientAddr);
    case 'clientPort':
      return formatPort(row.clientAddr);
    case 'startTime':
      return formatTimestamp(row.timing?.startMs || row.timestampMs || 0);
    case 'reqEndTime': {
      const start = row.timing?.startMs || row.timestampMs || 0;
      if (start <= 0) return '';
      const t = row.timing;
      const delta = (t?.dnsMs ?? 0) + (t?.connectMs ?? 0) + (t?.tlsMs ?? 0) + (t?.sendMs ?? 0);
      return formatTimestamp(start + delta);
    }
    case 'respStartTime': {
      const start = row.timing?.startMs || row.timestampMs || 0;
      if (start <= 0) return '';
      const t = row.timing;
      const delta =
        (t?.dnsMs ?? 0) +
        (t?.connectMs ?? 0) +
        (t?.tlsMs ?? 0) +
        (t?.sendMs ?? 0) +
        (t?.waitMs ?? 0);
      return formatTimestamp(start + delta);
    }
    case 'endTime': {
      const start = row.timing?.startMs || row.timestampMs || 0;
      return start > 0 ? formatTimestamp(start + (row.durationMs || 0)) : '';
    }
    case 'reqSize':
      return formatBytes(row.reqSize);
    case 'respSize':
      return formatBytes(row.respSize);
    default:
      return '';
  }
}

function formatTrafficRowLine(row: TrafficSummary, columnIds: string[]): string {
  return columnIds.map((id) => formatTrafficColumnValue(id, row)).join('\t');
}

/**
 * Official Reqable submenu = builtin names +「管理头部」自定义名 only.
 * Do NOT dump every header seen in traffic (that made our submenu diverge).
 */
function buildHeaderOptions(
  names: string[],
  prefix: 'reqHeader:' | 'respHeader:'
): { id: string; key: string; label: string }[] {
  const seen = new Set<string>();
  const out: { id: string; key: string; label: string }[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // Prefer provided casing (Content-Type); otherwise Title-Case from key
    const label = /[A-Z]/.test(trimmed) ? trimmed : formatHeaderLabel(key);
    out.push({ id: `${prefix}${key}`, key, label });
  }
  return out;
}

function renderCellText(
  text: string | number,
  opts?: { mono?: boolean; fontSize?: string; color?: string }
): React.ReactElement {
  const style =
    opts?.fontSize || opts?.color
      ? {
          ...(opts.fontSize ? { fontSize: opts.fontSize } : undefined),
          ...(opts.color ? { color: opts.color } : undefined),
        }
      : undefined;
  return (
    <span
      className={opts?.mono ? 'askable-cell-text askable-cell-text--mono' : 'askable-cell-text'}
      style={style}
    >
      {text}
    </span>
  );
}

const AppNameCell: React.FC<{ appId: string; appName: string }> = React.memo(({ appId, appName }) => {
  const icon = useAppStore((s) => s.appIcons[appId] || s.appIcons[appName]);
  return (
    <span style={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.375rem', paddingRight: '0.25rem' }}>
      <AppRealIcon icon={icon} name={appName} size={ICON_SM} />
      <span className="askable-cell-text">{appName}</span>
    </span>
  );
});

interface TrafficRowProps {
  tableRow: Row<TrafficSummary>;
  rowIndex: number;
  start: number;
  gridTemplate: string;
  columnLayoutKey: string;
  isSelected: boolean;
  onRowClick: (row: TrafficSummary, rowIndex: number, e: React.MouseEvent<HTMLDivElement>) => void;
  onRowDoubleClick: (id: string) => void;
  onRowContextMenu: (row: TrafficSummary, e: React.MouseEvent<HTMLDivElement>) => void;
}

const TrafficRow = React.memo<TrafficRowProps>(
  ({
    tableRow,
    rowIndex,
    start,
    gridTemplate,
    isSelected,
    onRowClick,
    onRowDoubleClick,
    onRowContextMenu,
  }) => {
    const row = tableRow.original;
    const hlColor = getHighlightTextColor(row.highlight);
    const hlStrike = isHighlightStrike(row.highlight);
    let className = 'askable-traffic-row';
    if (isSelected) className += ' askable-traffic-row--selected';
    if (hlColor) className += ' askable-traffic-row--hl';
    if (hlStrike) className += ' askable-traffic-row--strike';

    const style: React.CSSProperties & { '--row-hl-color'?: string } = {
      transform: `translateY(${start}px)`,
      gridTemplateColumns: gridTemplate,
    };
    if (hlColor) {
      style['--row-hl-color'] = hlColor;
    }

    return (
      <div
        data-traffic-row-id={row.id}
        className={className}
        style={style}
        onMouseDown={(e) => {
          if (e.shiftKey) e.preventDefault();
        }}
        onClick={(e) => onRowClick(row, rowIndex, e)}
        onDoubleClick={() => onRowDoubleClick(row.id)}
        onContextMenu={(e) => onRowContextMenu(row, e)}
      >
        {tableRow.getVisibleCells().map((cell) => (
          <div
            key={cell.id}
            className={
              cell.column.id === 'dot'
                ? 'askable-traffic-cell askable-traffic-cell--dot'
                : 'askable-traffic-cell'
            }
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </div>
        ))}
      </div>
    );
  }
);
TrafficRow.displayName = 'TrafficRow';

interface VirtualTableBodyProps {
  rows: Row<TrafficSummary>[];
  scrollContainerEl: HTMLElement | null;
  gridTemplate: string;
  columnLayoutKey: string;
  selectedId: string | null;
  selectedIds: string[];
  onRowClick: (row: TrafficSummary, rowIndex: number, e: React.MouseEvent<HTMLDivElement>) => void;
  onRowDoubleClick: (id: string) => void;
  onRowContextMenu: (row: TrafficSummary, e: React.MouseEvent<HTMLDivElement>) => void;
  contextMenuRow: TrafficSummary | null;
  onContextMenuOpenChange: (open: boolean) => void;
  renderContextMenu: (row: TrafficSummary) => React.ReactNode;
}

const VirtualTableBody: React.FC<VirtualTableBodyProps> = ({
  rows,
  scrollContainerEl,
  gridTemplate,
  columnLayoutKey,
  selectedId,
  selectedIds,
  onRowClick,
  onRowDoubleClick,
  onRowContextMenu,
  contextMenuRow,
  onContextMenuOpenChange,
  renderContextMenu,
}) => {
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerEl,
    estimateSize: () => 24,
    overscan: 24,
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

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <ContextMenu onOpenChange={onContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          style={{ position: 'relative', width: '100%', height: rowVirtualizer.getTotalSize() }}
          onContextMenuCapture={(e) => {
            const rowEl = (e.target as HTMLElement | null)?.closest('[data-traffic-row-id]');
            if (!rowEl) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          {virtualItems.map((vRow) => {
            const tableRow = rows[vRow.index];
            const row = tableRow.original;
            const isSelected = row.id === selectedId || selectedSet.has(row.id);
            return (
              <TrafficRow
                key={row.id}
                tableRow={tableRow}
                rowIndex={vRow.index}
                start={vRow.start}
                gridTemplate={gridTemplate}
                columnLayoutKey={columnLayoutKey}
                isSelected={isSelected}
                onRowClick={onRowClick}
                onRowDoubleClick={onRowDoubleClick}
                onRowContextMenu={onRowContextMenu}
              />
            );
          })}
        </div>
      </ContextMenuTrigger>
      {contextMenuRow ? renderContextMenu(contextMenuRow) : null}
    </ContextMenu>
  );
};

const columnHelper = createColumnHelper<TrafficSummary>();

export const VirtualTrafficTable: React.FC = () => {
  const liveItems = useAppStore((s) => s.items);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const tabs = useAppStore((s) => s.tabs);
  const activeSession = tabs.find((t): t is SessionTabState => t.id === activeTabId && t.kind === 'session');
  const items = activeSession ? activeSession.items : liveItems;
  const selectedId = useAppStore((s) => s.selectedId);
  const selectedIds = useAppStore((s) => s.selectedIds);
  const setSelectedIds = useAppStore((s) => s.setSelectedIds);
  const selectRecord = useAppStore((s) => s.selectRecord);
  const visibleColumns = useAppStore((s) => s.visibleColumns);
  const toggleColumn = useAppStore((s) => s.toggleColumn);
  const resetColumns = useAppStore((s) => s.resetColumns);
  const openAddBookmarkModal = useAppStore((s) => s.openAddBookmarkModal);
  const openSaveApiModal = useAppStore((s) => s.openSaveApiModal);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const setHighlight = useAppStore((s) => s.setHighlight);
  const highlightMarkAsRead = useAppStore((s) => s.highlightMarkAsRead);
  const setHighlightMarkAsRead = useAppStore((s) => s.setHighlightMarkAsRead);
  const setAutoHighlightOpen = useAppStore((s) => s.setAutoHighlightOpen);
  const setNoteModalRecord = useAppStore((s) => s.setNoteModalRecord);
  const setViewModal = useAppStore((s) => s.setViewModal);
  const deleteRecords = useAppStore((s) => s.deleteRecords);
  const copyCURL = useAppStore((s) => s.copyCURL);
  const createRewriteFromRecord = useAppStore((s) => s.createRewriteFromRecord);
  const openRewriteRuleModal = useAppStore((s) => s.openRewriteRuleModal);
  const showToast = useAppStore((s) => s.showToast);

  const openRewriteFromRecord = async (row: TrafficSummary, type: RewriteActionType) => {
    const raw = await useAppStore.getState().resolveRecordDetail(row.id);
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
  const [manageHeadersOpen, setManageHeadersOpen] = useState(false);
  const [customReqHeaders, setCustomReqHeaders] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('askable.customRequestHeaderNames');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [customRespHeaders, setCustomRespHeaders] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('askable.customResponseHeaderNames');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  /** Draft state while「管理头部」dialog is open (apply on 完成). */
  const [draftCustomReq, setDraftCustomReq] = useState<string[]>([]);
  const [draftCustomResp, setDraftCustomResp] = useState<string[]>([]);
  const [draftChecked, setDraftChecked] = useState<Set<string>>(() => new Set());
  const [addingSide, setAddingSide] = useState<'req' | 'resp' | null>(null);
  const [addDraft, setAddDraft] = useState('');
  const lastResizeAtRef = useRef<number>(0);
  const [scrollContainerEl, setScrollContainerEl] = useState<HTMLElement | null>(null);
  const scrollbarRef = useRef<OverlayScrollbarsComponentRef | null>(null);
  const [contextMenuRowId, setContextMenuRowId] = useState<string | null>(null);
  /** Row rect in webview CSS px for native share-sheet anchoring. */
  const shareAnchorRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    localStorage.setItem('askable.customRequestHeaderNames', JSON.stringify(customReqHeaders));
  }, [customReqHeaders]);
  useEffect(() => {
    localStorage.setItem('askable.customResponseHeaderNames', JSON.stringify(customRespHeaders));
  }, [customRespHeaders]);

  const reqHeaderOptions = useMemo(
    () => buildHeaderOptions([...COMMON_REQ_HEADER_COLUMNS, ...customReqHeaders], 'reqHeader:'),
    [customReqHeaders]
  );

  const respHeaderOptions = useMemo(
    () => buildHeaderOptions([...COMMON_RESP_HEADER_COLUMNS, ...customRespHeaders], 'respHeader:'),
    [customRespHeaders]
  );

  const setVisibleColumns = useAppStore((s) => s.setVisibleColumns);

  const openManageHeaders = () => {
    setDraftCustomReq([...customReqHeaders]);
    setDraftCustomResp([...customRespHeaders]);
    setDraftChecked(
      new Set(visibleColumns.filter((id) => id.startsWith('reqHeader:') || id.startsWith('respHeader:')))
    );
    setAddingSide(null);
    setAddDraft('');
    setManageHeadersOpen(true);
  };

  const closeManageHeaders = () => {
    setManageHeadersOpen(false);
    setAddingSide(null);
    setAddDraft('');
  };

  const toggleDraftHeader = (colId: string) => {
    setDraftChecked((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else next.add(colId);
      return next;
    });
  };

  const isBuiltinHeader = (side: 'req' | 'resp', key: string) => {
    const builtins = side === 'req' ? COMMON_REQ_HEADER_COLUMNS : COMMON_RESP_HEADER_COLUMNS;
    return builtins.some((h) => h.toLowerCase() === key);
  };

  const closeAddHeader = () => {
    setAddingSide(null);
    setAddDraft('');
  };

  const commitAddHeader = () => {
    if (!addingSide) return;
    const side = addingSide;
    const raw = addDraft.trim();
    if (!raw) return;
    const key = raw.toLowerCase();
    const label = /[A-Z]/.test(raw) ? raw : formatHeaderLabel(key);
    const prefix = side === 'req' ? 'reqHeader:' : 'respHeader:';
    if (isBuiltinHeader(side, key)) {
      setDraftChecked((prev) => new Set(prev).add(`${prefix}${key}`));
      closeAddHeader();
      return;
    }
    if (side === 'req') {
      setDraftCustomReq((prev) =>
        prev.some((h) => h.toLowerCase() === key) ? prev : [...prev, label]
      );
    } else {
      setDraftCustomResp((prev) =>
        prev.some((h) => h.toLowerCase() === key) ? prev : [...prev, label]
      );
    }
    setDraftChecked((prev) => new Set(prev).add(`${prefix}${key}`));
    closeAddHeader();
  };

  const removeDraftCustomHeader = (side: 'req' | 'resp', key: string) => {
    if (isBuiltinHeader(side, key)) return;
    const colId = `${side === 'req' ? 'reqHeader' : 'respHeader'}:${key}`;
    if (side === 'req') {
      setDraftCustomReq((prev) => prev.filter((h) => h.toLowerCase() !== key));
    } else {
      setDraftCustomResp((prev) => prev.filter((h) => h.toLowerCase() !== key));
    }
    setDraftChecked((prev) => {
      const next = new Set(prev);
      next.delete(colId);
      return next;
    });
  };

  const applyManageHeaders = () => {
    setCustomReqHeaders(draftCustomReq);
    setCustomRespHeaders(draftCustomResp);
    const nonHeader = visibleColumns.filter(
      (id) => !id.startsWith('reqHeader:') && !id.startsWith('respHeader:')
    );
    setVisibleColumns([...nonHeader, ...Array.from(draftChecked)]);
    closeManageHeaders();
  };

  const draftReqNames = useMemo(
    () => buildHeaderOptions([...COMMON_REQ_HEADER_COLUMNS, ...draftCustomReq], 'reqHeader:'),
    [draftCustomReq]
  );
  const draftRespNames = useMemo(
    () => buildHeaderOptions([...COMMON_RESP_HEADER_COLUMNS, ...draftCustomResp], 'respHeader:'),
    [draftCustomResp]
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
            <span style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
              {row.bookmarked ? (
                <Bookmark
                  size={ICON_SM}
                  fill="#f59e0b"
                  style={{ color: '#f59e0b' }}
                />
              ) : (
                <span
                  style={{
                    height: '8px',
                    width: '8px',
                    borderRadius: '9999px',
                    background:
                      row.state === 'completed'
                        ? '#5ec269'
                        : row.state === 'failed'
                          ? '#f87171'
                          : '#eab242',
                  }}
                />
              )}
            </span>
          );
        },
      }),
      columnHelper.accessor('sequence', {
        header: 'ID',
        size: 60,
        minSize: 44,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor('mediaCategory', {
        id: 'icon',
        header: '图标',
        size: 56,
        minSize: 44,
        enableSorting: false,
        cell: (info) => {
          const row = info.row.original;
          return (
            <span style={{ display: 'inline-flex', width: '100%', alignItems: 'center', justifyContent: 'flex-start', paddingLeft: '0.25rem' }}>
              <MediaIcon
                category={info.getValue()}
                method={row.method}
                state={row.state}
                statusCode={row.statusCode}
              />
            </span>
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
        size: 420,
        minSize: 120,
        cell: (info) => {
          const row = info.row.original;
          return (
            <span style={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.375rem', paddingRight: '0.5rem' }}>
              {row.hasDecoded && (
                <span
                  title="已生成解码展示视图"
                  style={{
                    display: 'inline-flex',
                    height: 15,
                    flexShrink: 0,
                    alignItems: 'center',
                    borderRadius: '3px',
                    padding: '0 4px',
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 600,
                    backgroundColor: 'color-mix(in srgb, var(--askable-green) 16%, transparent)',
                    color: 'var(--askable-green)',
                  }}
                >
                  已解码
                </span>
              )}
              {row.hasScriptError && (
                <span
                  title="脚本执行报错，点击查看控制台日志"
                  style={{
                    display: 'inline-flex',
                    height: 15,
                    flexShrink: 0,
                    alignItems: 'center',
                    borderRadius: '3px',
                    padding: '0 4px',
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 600,
                    backgroundColor: 'color-mix(in srgb, var(--status-5xx) 16%, transparent)',
                    color: 'var(--status-5xx)',
                  }}
                >
                  脚本错误
                </span>
              )}
              {(row.hasRewriteRuleHit ?? (row.hasRewriteHit && !row.hasScriptHit)) && (
                <span
                  title={`命中重写: ${(row.matchedRuleNames ?? []).join(', ')}`}
                  style={{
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
                </span>
              )}
              {row.hasScriptHit && (
                <span
                  title={`命中脚本: ${(row.matchedRuleNames ?? []).join(', ')}`}
                  style={{
                    display: 'inline-flex',
                    height: 15,
                    flexShrink: 0,
                    alignItems: 'center',
                    gap: '2px',
                    borderRadius: '3px',
                    padding: '0 4px',
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 600,
                    backgroundColor: 'color-mix(in srgb, var(--askable-green) 16%, transparent)',
                    color: 'var(--askable-green)',
                  }}
                >
                  <Sparkles size={ICON_SM} />
                  脚本
                </span>
              )}
              <span className="askable-cell-text" title={row.url}>
                {row.url}
              </span>
            </span>
          );
        },
      }),
      columnHelper.accessor('appName', {
        header: '应用程序',
        size: 112,
        minSize: 70,
        cell: (info) => {
          const row = info.row.original;
          return <AppNameCell appId={row.appId} appName={row.appName} />;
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
            <span
              className="askable-cell-text askable-cell-text--mono"
              style={{ fontWeight: 500, color: statusColor(code) }}
            >
              {code > 0
                ? code
                : row.state === 'failed'
                  ? 'ERR'
                  : row.state === 'completed' || row.state === 'aborted'
                    ? ''
                    : '...'}
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => formatServerIP(row.remoteAddr), {
        id: 'remoteAddr',
        header: '服务器IP',
        size: 120,
        minSize: 80,
        cell: (info) => renderCellText(formatProtocolLabel(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor('durationMs', {
        header: '时长',
        size: 72,
        minSize: 56,
        cell: (info) => renderCellText(formatDuration(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor('totalSize', {
        header: '大小',
        size: 76,
        minSize: 56,
        cell: (info) => {
          const row = info.row.original;
          return renderCellText(formatBytes(row.respSize || row.totalSize), { mono: true });
        },
      }),
      columnHelper.accessor('path', {
        header: '名称',
        id: 'name',
        size: 140,
        minSize: 64,
        cell: (info) => {
          const seg = (info.getValue() || '/').split('/').filter(Boolean).pop() || '/';
          return renderCellText(seg);
        },
      }),
      columnHelper.accessor('path', {
        header: '路径',
        id: 'path',
        size: 160,
        minSize: 64,
        cell: (info) => renderCellText(info.getValue() || '/', { mono: true }),
      }),
      columnHelper.accessor('protocol', {
        header: '协议',
        size: 76,
        minSize: 56,
        cell: (info) => renderCellText(formatProtocolLabel(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor('host', {
        header: '域名',
        size: 160,
        minSize: 80,
        cell: (info) => renderCellText(info.getValue() || ''),
      }),
      columnHelper.accessor('streamId', {
        header: '流ID',
        size: 64,
        minSize: 48,
        cell: (info) => renderCellText(info.getValue() ?? '', { mono: true }),
      }),
      columnHelper.accessor('hasRewriteHit', {
        header: '拦截器',
        size: 80,
        minSize: 56,
        cell: (info) => {
          const names = info.row.original.matchedRuleNames ?? [];
          return renderCellText(names.length > 0 ? names.join(', ') : '', { color: 'var(--accent)' });
        },
      }),
      columnHelper.accessor('appId', {
        header: '应用ID',
        size: 140,
        minSize: 70,
        cell: (info) => renderCellText(info.getValue() || '', { mono: true, fontSize: 'var(--fs-sm)' }),
      }),
      columnHelper.accessor('note', {
        header: '备注',
        size: 140,
        minSize: 64,
        cell: (info) => renderCellText(info.getValue() || '', { color: 'var(--warn-yellow)' }),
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
      columnHelper.accessor((row) => formatServerIP(row.clientAddr), {
        id: 'clientIp',
        header: '本机IP',
        size: 120,
        minSize: 80,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => formatPort(row.clientAddr), {
        id: 'clientPort',
        header: '本机端口',
        size: 84,
        minSize: 60,
        cell: (info) => renderCellText(info.getValue(), { mono: true }),
      }),
      columnHelper.accessor((row) => row.timing?.startMs || row.timestampMs || 0, {
        id: 'startTime',
        header: '请求开始',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => {
        const start = row.timing?.startMs || row.timestampMs || 0;
        if (start <= 0) return 0;
        const t = row.timing;
        const delta =
          (t?.dnsMs ?? 0) + (t?.connectMs ?? 0) + (t?.tlsMs ?? 0) + (t?.sendMs ?? 0);
        return start + delta;
      }, {
        id: 'reqEndTime',
        header: '请求结束',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => {
        const start = row.timing?.startMs || row.timestampMs || 0;
        if (start <= 0) return 0;
        const t = row.timing;
        const delta =
          (t?.dnsMs ?? 0) +
          (t?.connectMs ?? 0) +
          (t?.tlsMs ?? 0) +
          (t?.sendMs ?? 0) +
          (t?.waitMs ?? 0);
        return start + delta;
      }, {
        id: 'respStartTime',
        header: '响应开始',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
      }),
      columnHelper.accessor((row) => {
        const start = row.timing?.startMs || row.timestampMs || 0;
        return start > 0 ? start + (row.durationMs || 0) : 0;
      }, {
        id: 'endTime',
        header: '响应结束',
        size: 108,
        minSize: 84,
        cell: (info) => renderCellText(formatTimestamp(info.getValue()), { mono: true }),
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
        columnHelper.accessor((row) => lookupHeaderValue(row.reqHeaders, h.key), {
          id: h.id,
          header: `${h.label} ↑`,
          size: 140,
          minSize: 70,
          cell: (info) => renderCellText(info.getValue(), { mono: true }),
        })
      ),
      ...respHeaderOptions.map((h) =>
        columnHelper.accessor((row) => lookupHeaderValue(row.respHeaders, h.key), {
          id: h.id,
          header: `${h.label} ↓`,
          size: 140,
          minSize: 70,
          cell: (info) => renderCellText(info.getValue(), { mono: true }),
        })
      ),
    ],
    [reqHeaderOptions, respHeaderOptions]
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
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      if (rows.length === 0 && scrollContainerEl) {
        scrollContainerEl.scrollTop = 0;
      }
      scrollbarRef.current?.osInstance()?.update(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [rows.length, scrollContainerEl]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (rows.length === 0) return;
    const idx = rows.findIndex((r) => r.original.id === selectedId);
    const key = e.key.toLowerCase();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = rows[Math.min(rows.length - 1, idx < 0 ? 0 : idx + 1)];
      if (next) void selectRecord(next.original.id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = rows[Math.max(0, idx <= 0 ? 0 : idx - 1)];
      if (prev) void selectRecord(prev.original.id);
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 'c' && selectedId) {
      e.preventDefault();
      void copyCURL(selectedId);
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Enter' && selectedId) {
      e.preventDefault();
      void handleEditReplay(selectedId);
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'Enter' && selectedId) {
      e.preventDefault();
      const ids = selectedIds.includes(selectedId) && selectedIds.length > 1 ? selectedIds : [selectedId];
      const rows = ids
        .map((id) => items.find((x) => x.id === id))
        .filter((x): x is TrafficSummary => Boolean(x));
      if (!canReplayRows(rows)) {
        showToast('无法重发该请求');
        return;
      }
      void replayTimes(ids, 1);
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 'i') {
      e.preventDefault();
      setSelectedIds(
        items.filter((x) => !selectedIds.includes(x.id)).map((x) => x.id)
      );
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'i' && selectedId) {
      e.preventDefault();
      const row = items.find((x) => x.id === selectedId);
      if (!row) return;
      const ids =
        selectedIds.includes(selectedId) && selectedIds.length > 1 ? selectedIds : [selectedId];
      openAddToApiCollection(row, ids);
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'a') {
      e.preventDefault();
      setSelectedIds(items.map((x) => x.id));
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'n' && selectedId) {
      e.preventDefault();
      void (async () => {
        const row = items.find((x) => x.id === selectedId);
        if (highlightMarkAsRead && row?.highlight) {
          await setHighlight([selectedId], '', { silent: true });
        }
        await api.openRecordWindow(selectedId).catch((err) =>
          showToast(String(err?.message || err || '打开新窗口失败'))
        );
      })();
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'u' && selectedId) {
      e.preventDefault();
      const row = items.find((x) => x.id === selectedId);
      if (row) setViewModal({ kind: 'url', url: row.url });
    } else if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && selectedId) {
      const ids =
        selectedIds.includes(selectedId) && selectedIds.length > 1 ? selectedIds : [selectedId];
      if (e.key === '1') {
        e.preventDefault();
        void setHighlight(ids, 'red');
        return;
      }
      if (e.key === '2') {
        e.preventDefault();
        void setHighlight(ids, 'yellow');
        return;
      }
      if (e.key === '3') {
        e.preventDefault();
        void setHighlight(ids, 'green');
        return;
      }
      if (e.key === '4') {
        e.preventDefault();
        void setHighlight(ids, 'blue');
        return;
      }
      if (e.key === '5') {
        e.preventDefault();
        void setHighlight(ids, 'cyan');
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        void setHighlight(ids, 'strike');
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        void setHighlight(ids, '');
        return;
      }
    }
    if (e.altKey && !e.metaKey && !e.ctrlKey && key === 'u' && selectedId) {
      e.preventDefault();
      const row = items.find((x) => x.id === selectedId);
      if (row) setViewModal({ kind: 'qrcode', url: row.url });
    } else if (e.altKey && !e.metaKey && !e.ctrlKey && key === 's' && selectedId) {
      e.preventDefault();
      const row = items.find((x) => x.id === selectedId);
      if (row) setViewModal({ kind: 'codegen', recordId: row.id, url: row.url });
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 'y') {
      e.preventDefault();
      const ids = selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : [];
      const rows = ids
        .map((id) => items.find((x) => x.id === id))
        .filter((x): x is TrafficSummary => Boolean(x));
      if (rows.length > 0) useAppStore.getState().addToComparePool(rows);
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'y') {
      e.preventDefault();
      const ids = selectedIds.length === 2
        ? selectedIds
        : selectedIds.length > 0
          ? selectedIds
          : selectedId
            ? [selectedId]
            : [];
      if (ids.length !== 2) {
        showToast('请先选中两条记录再对比');
        return;
      }
      const rows = ids
        .map((id) => items.find((x) => x.id === id))
        .filter((x): x is TrafficSummary => Boolean(x));
      if (rows.length === 2) useAppStore.getState().compareBoth(rows);
    } else if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      const targetIds = selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : [];
      if (targetIds.length > 0) void deleteRecords(targetIds);
    }
  };

  /** Official「编辑」: open a new REST Composer tab prefilled from the record. */
  const handleEditReplay = async (id: string) => {
    const detail = await useAppStore.getState().resolveRecordDetail(id);
    if (!detail) {
      showToast('无法加载请求详情');
      return;
    }
    let title = detail.host || 'Untitled';
    try {
      title = new URL(detail.url).host || title;
    } catch {
      // keep host fallback
    }
    useAppStore.getState().openNewRestTab({
      title,
      method: detail.method || 'GET',
      url: detail.url || '',
      headers: detail.reqHeaders ?? [],
      body: detail.reqIsBinary ? '' : (detail.reqBodyText ?? ''),
    });
  };

  const formatHeaderBlock = (headers: HeaderEntry[] | undefined) =>
    (headers ?? [])
      .filter((h) => !h.disabled && h.key)
      .map((h) => `${h.key}: ${h.value ?? ''}`)
      .join('\n');

  const composedRequest = (detail: TrafficRecord) => {
    if (detail.reqRaw?.trim()) return detail.reqRaw;
    const path = `${detail.path || '/'}${detail.rawQuery ? `?${detail.rawQuery}` : ''}`;
    const start = `${(detail.method || 'GET').toUpperCase()} ${path} ${detail.protocol || 'HTTP/1.1'}`;
    const headers = formatHeaderBlock(detail.reqHeaders);
    const body = detail.reqIsBinary ? '' : detail.reqBodyText || '';
    return [start, headers, '', body].join('\n').replace(/\n+$/, '');
  };

  const composedResponse = (detail: TrafficRecord) => {
    if (detail.respRaw?.trim()) return detail.respRaw;
    if (detail.errorMessage?.trim()) return detail.errorMessage;
    const start = `${detail.protocol || 'HTTP/1.1'} ${detail.statusCode || 0}${
      detail.statusText ? ` ${detail.statusText}` : ''
    }`.trim();
    const headers = formatHeaderBlock(detail.respHeaders);
    const body = detail.respIsBinary ? '' : detail.respBodyText || '';
    return [start, headers, '', body].join('\n').replace(/\n+$/, '');
  };

  type ExportKind =
    | 'request'
    | 'requestRaw'
    | 'reqHeaders'
    | 'reqBody'
    | 'reqBodyRaw'
    | 'response'
    | 'responseRaw'
    | 'respHeaders'
    | 'respBody'
    | 'respBodyRaw'
    | 'reqAndResp'
    | 'reqAndRespRaw'
    | 'session'
    | 'sessionRaw'
    | 'partial'
    | 'structure'
    | 'csv'
    | 'har';

  /** Official-style default: `[1] request_collab.dingtalk.com_message.txt` */
  const exportDefaultName = (row: TrafficSummary, kindLabel: string, ext: string) => {
    const host = (row.host || 'unknown').replace(/[^\w.-]+/g, '_');
    const pathHint = (row.path || '').split('/').filter(Boolean).pop() || 'root';
    const safePath = pathHint.replace(/[^\w.-]+/g, '_').slice(0, 32);
    return `[${row.sequence}] ${kindLabel}_${host}_${safePath}.${ext}`;
  };

  const saveExported = async (filename: string, content: string) => {
    try {
      const ok = await api.saveTextFile(filename, content);
      if (ok) showToast('已导出');
    } catch (err) {
      showToast(String((err as Error)?.message || err || '导出失败'));
    }
  };

  /** Official share name: `host_2026_12_11_22_24_05.har` */
  const shareHarName = (row: TrafficSummary) => {
    const host = (row.host || 'askable').replace(/[^\w.-]+/g, '_');
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = [
      d.getFullYear(),
      pad(d.getMonth() + 1),
      pad(d.getDate()),
      pad(d.getHours()),
      pad(d.getMinutes()),
      pad(d.getSeconds()),
    ].join('_');
    return `${host}_${stamp}.har`;
  };

  const shareRecords = async (row: TrafficSummary, ids: string[]) => {
    try {
      const content = await api.exportHAR(ids);
      const anchor = shareAnchorRef.current;
      await api.shareTextFile(shareHarName(row), content, anchor ?? undefined);
    } catch (err) {
      showToast(String((err as Error)?.message || err || '分享失败'));
    }
  };

  const exportRecordContent = async (row: TrafficSummary, ids: string[], kind: ExportKind) => {
    if (kind === 'har') {
      const content = await api.exportHAR(ids);
      const harName =
        ids.length === 1
          ? exportDefaultName(row, 'har', 'har')
          : `[${row.sequence}] har_${ids.length}_records.har`;
      await saveExported(harName, content);
      return;
    }
    if (kind === 'csv') {
      const rows = ids
        .map((id) => items.find((x) => x.id === id))
        .filter((x): x is TrafficSummary => Boolean(x));
      const header = ['ID', 'Method', 'URL', 'Status', 'App', 'DurationMs', 'ReqSize', 'RespSize'];
      const lines = rows.map((r) =>
        [r.sequence, r.method, r.url, r.statusCode, r.appName, r.durationMs, r.reqSize, r.respSize]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      );
      const csvName =
        ids.length === 1
          ? exportDefaultName(row, 'csv', 'csv')
          : `[${row.sequence}] csv_${ids.length}_records.csv`;
      await saveExported(csvName, [header.join(','), ...lines].join('\n'));
      return;
    }

    const details = await Promise.all(
      ids.map((id) => useAppStore.getState().resolveRecordDetail(id))
    );
    const list = details.filter((d): d is TrafficRecord => Boolean(d));
    if (list.length === 0) {
      showToast('导出失败：记录不存在');
      return;
    }
    const primary = list.find((d) => d.id === row.id) ?? list[0];

    let content = '';
    let filename = exportDefaultName(row, 'export', 'txt');

    switch (kind) {
      case 'request':
        content = composedRequest(primary);
        filename = exportDefaultName(row, 'request', 'txt');
        break;
      case 'requestRaw':
        content = primary.reqRaw || composedRequest(primary);
        filename = exportDefaultName(row, 'request_raw', 'txt');
        break;
      case 'reqHeaders':
        content = formatHeaderBlock(primary.reqHeaders);
        filename = exportDefaultName(row, 'request_headers', 'txt');
        break;
      case 'reqBody':
        content = primary.reqBodyText || '';
        filename = exportDefaultName(row, 'request_body', 'txt');
        break;
      case 'reqBodyRaw':
        content = primary.reqBodyHex || primary.reqBodyText || '';
        filename = exportDefaultName(row, 'request_body_raw', primary.reqBodyHex ? 'hex' : 'txt');
        break;
      case 'response':
        content = composedResponse(primary);
        filename = exportDefaultName(row, 'response', 'txt');
        break;
      case 'responseRaw':
        content = primary.respRaw || composedResponse(primary);
        filename = exportDefaultName(row, 'response_raw', 'txt');
        break;
      case 'respHeaders':
        content = formatHeaderBlock(primary.respHeaders);
        filename = exportDefaultName(row, 'response_headers', 'txt');
        break;
      case 'respBody':
        content = primary.respBodyText || '';
        filename = exportDefaultName(row, 'response_body', 'txt');
        break;
      case 'respBodyRaw':
        content = primary.respBodyHex || primary.respBodyText || '';
        filename = exportDefaultName(row, 'response_body_raw', primary.respBodyHex ? 'hex' : 'txt');
        break;
      case 'reqAndResp':
        content = `${composedRequest(primary)}\n\n${composedResponse(primary)}`.trim();
        filename = exportDefaultName(row, 'request_response', 'txt');
        break;
      case 'reqAndRespRaw':
        content = `${primary.reqRaw || composedRequest(primary)}\n\n${
          primary.respRaw || composedResponse(primary)
        }`.trim();
        filename = exportDefaultName(row, 'request_response_raw', 'txt');
        break;
      case 'session':
        content = list.map((d) => `${composedRequest(d)}\n\n${composedResponse(d)}`).join('\n\n---\n\n');
        filename = exportDefaultName(row, 'session', 'txt');
        break;
      case 'sessionRaw':
        content = list
          .map((d) => `${d.reqRaw || composedRequest(d)}\n\n${d.respRaw || composedResponse(d)}`)
          .join('\n\n---\n\n');
        filename = exportDefaultName(row, 'session_raw', 'txt');
        break;
      case 'partial': {
        const partials = items.filter((x) => x.statusCode === 206 && x.url === row.url);
        const partialDetails = await Promise.all(
          partials.map((p) => useAppStore.getState().resolveRecordDetail(p.id))
        );
        content = partialDetails
          .filter((d): d is TrafficRecord => Boolean(d))
          .map((d) => composedResponse(d))
          .join('\n\n---\n\n');
        filename = exportDefaultName(row, 'partial', 'txt');
        break;
      }
      case 'structure':
        content = JSON.stringify(list.length === 1 ? list[0] : list, null, 2);
        filename = exportDefaultName(row, 'structure', 'json');
        break;
      default:
        return;
    }

    if (!content) {
      showToast('没有可导出的内容');
      return;
    }
    await saveExported(filename, content);
  };

  /**
   * Official disables「API 集合」when the traffic cannot be saved as an HTTP/WS API.
   * Matches Reqable: CONNECT tunnels (also disable 重发) and incomplete captures.
   * WebSocket is allowed. Multi-select is allowed when every selected row is eligible.
   */
  const canSaveToApiCollection = (rows: TrafficSummary[]): boolean => {
    if (rows.length === 0) return false;
    return rows.every((r) => {
      const method = (r.method || '').trim().toUpperCase();
      if (!method || method === 'CONNECT') return false;
      if (!(r.url || '').trim() && !(r.host || '').trim()) return false;
      return true;
    });
  };

  /** Official disables「重发」for CONNECT / empty URL rows. */
  const canReplayRows = (rows: TrafficSummary[]): boolean => {
    if (rows.length === 0) return false;
    return rows.every((r) => {
      const method = (r.method || '').trim().toUpperCase();
      if (!method || method === 'CONNECT') return false;
      if (!(r.url || '').trim()) return false;
      return true;
    });
  };

  /** Official「添加到 → API 集合」— open 保存API dialog. */
  const openAddToApiCollection = (row: TrafficSummary, ids?: string[]) => {
    const rows =
      ids && ids.length > 1
        ? ids
            .map((id) => items.find((x) => x.id === id))
            .filter((x): x is TrafficSummary => Boolean(x))
        : [row];
    if (!canSaveToApiCollection(rows)) return;
    // Save dialog is per-request; use the context row (official batch still picks one name/collection UI).
    openSaveApiModal({
      recordId: row.id,
      defaultName: row.host || row.url || '未命名',
      method: row.method,
      url: row.url,
    });
  };

  /** Official「添加到 → 新会话」— open a new session tab with selected records. */
  const addToNewSession = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      await useAppStore.getState().createSessionFromIds(ids);
    } catch (err) {
      showToast(String((err as Error)?.message || err || '创建会话失败'));
    }
  };

  /** Official「添加到 → 我的收藏」. */
  const addToFavorites = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => toggleFavorite(id, true)));
      showToast(ids.length === 1 ? '已加入我的收藏' : `已加入我的收藏（${ids.length}）`);
    } catch (err) {
      showToast(String((err as Error)?.message || err || '收藏失败'));
    }
  };


  /** Official 重发: send the same request N times through the local proxy (each becomes a new row). */
  const replayTimes = async (ids: string[], times: number) => {
    const rows = ids
      .map((id) => items.find((x) => x.id === id))
      .filter((x): x is TrafficSummary => Boolean(x));
    if (!canReplayRows(rows)) {
      showToast('无法重发该请求');
      return;
    }
    const n = Math.max(1, Math.floor(times));
    try {
      for (let i = 0; i < n; i++) {
        await Promise.all(ids.map((id) => useAppStore.getState().replayRecord(id)));
      }
      const total = n * ids.length;
      showToast(total === 1 ? '已重发' : `已重发 ${total} 条`);
    } catch (err) {
      showToast(String((err as Error)?.message || err || '重发失败'));
    }
  };

  const customReplay = (ids: string[]) => {
    const rows = ids
      .map((id) => items.find((x) => x.id === id))
      .filter((x): x is TrafficSummary => Boolean(x));
    if (!canReplayRows(rows)) {
      showToast('无法重发该请求');
      return;
    }
    useAppStore.getState().setReplayOptionsModal({ ids });
  };

  const resolveActionRows = (row: TrafficSummary): TrafficSummary[] => {
    const ids =
      selectedIds.includes(row.id) && selectedIds.length > 1 ? selectedIds : [row.id];
    return ids
      .map((id) => items.find((x) => x.id === id))
      .filter((x): x is TrafficSummary => Boolean(x));
  };

  const handleRowClickRef = useRef<(row: TrafficSummary, rowIndex: number, e: React.MouseEvent<HTMLDivElement>) => void>(() => {});
  handleRowClickRef.current = (row: TrafficSummary, rowIndex: number, e: React.MouseEvent<HTMLDivElement>) => {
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

  const handleRowClick = useCallback(
    (row: TrafficSummary, rowIndex: number, e: React.MouseEvent<HTMLDivElement>) => {
      handleRowClickRef.current(row, rowIndex, e);
    },
    []
  );

  const handleRowDoubleClick = useCallback(
    (id: string) => {
      void selectRecord(id, true);
    },
    [selectRecord]
  );

  const handleRowContextMenuRef = useRef<(row: TrafficSummary, e: React.MouseEvent<HTMLDivElement>) => void>(() => {});
  handleRowContextMenuRef.current = (row: TrafficSummary, e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    shareAnchorRef.current = { x: r.left, y: r.top, w: r.width, h: r.height };
    setContextMenuRowId(row.id);
    if (!selectedIds.includes(row.id)) {
      setSelectedIds([row.id]);
    }
    void selectRecord(row.id);
  };

  const handleRowContextMenu = useCallback(
    (row: TrafficSummary, e: React.MouseEvent<HTMLDivElement>) => {
      handleRowContextMenuRef.current(row, e);
    },
    []
  );

  const handleContextMenuOpenChange = useCallback((open: boolean) => {
    if (!open) setContextMenuRowId(null);
  }, []);

  const contextMenuRow = useMemo(
    () => (contextMenuRowId ? items.find((x) => x.id === contextMenuRowId) ?? null : null),
    [contextMenuRowId, items]
  );

  const flatHeaders = table.getFlatHeaders();
  const minTotalWidth = flatHeaders.reduce((acc, h) => acc + h.getSize(), 0);
  const gridTemplate = flatHeaders.map((h) => `${h.getSize()}px`).join(' ');
  const columnLayoutKey = flatHeaders.map((h) => h.id).join('|');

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
      ref={setScrollContainerEl}
      scrollRef={scrollbarRef}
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
              sx={{ position: 'sticky', top: '0px', zIndex: 10, display: 'grid', height: '30px', flexShrink: 0, alignItems: 'center', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-table-head)', fontSize: 'var(--fs-lg)', fontWeight: 400, color: 'var(--text-primary)' , gridTemplateColumns: gridTemplate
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
            const label = flexRender(header.column.columnDef.header, header.getContext());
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
                    <Box
                      component="span"
                      sx={{
                        width: '14px',
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {checked ? <Check size={14} strokeWidth={3.5} /> : null}
                    </Box>
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.label}</Box>
                  </ContextMenuItem>
                );
              };
              const renderSubGroup = (
                label: string,
                options: ColumnOption[],
                opts?: { minWidth?: string; footer?: React.ReactNode }
              ) => (
                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                    <Box component="span">{label}</Box>
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent sx={{ minWidth: opts?.minWidth ?? '152px', maxHeight: '360px' }}>
                    {options.map(renderColItem)}
                    {opts?.footer}
                  </ContextMenuSubContent>
                </ContextMenuSub>
              );
              // Official Reqable order: primary → core → app → address/time/size → headers → reset
              return (
                <>
                  {HEADER_PRIMARY_COLUMNS.map(renderColItem)}
                  <ContextMenuSeparator />
                  {HEADER_CORE_COLUMNS.map(renderColItem)}
                  <ContextMenuSeparator />
                  {HEADER_APP_COLUMNS.map(renderColItem)}
                  {renderSubGroup('地址', ADDRESS_COLUMN_OPTIONS)}
                  {renderSubGroup('时间', TIME_COLUMN_OPTIONS)}
                  {renderSubGroup('大小', SIZE_COLUMN_OPTIONS)}
                  <ContextMenuSeparator />
                  {renderSubGroup('请求头部', reqHeaderOptions, {
                    minWidth: '196px',
                    footer: (
                      <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => openManageHeaders()}>
                          <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                          <Box component="span">管理头部</Box>
                        </ContextMenuItem>
                      </>
                    ),
                  })}
                  {renderSubGroup('响应头部', respHeaderOptions, {
                    minWidth: '216px',
                    footer: (
                      <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => openManageHeaders()}>
                          <Box component="span" sx={{ width: '0.875rem', flexShrink: 0 }} />
                          <Box component="span">管理头部</Box>
                        </ContextMenuItem>
                      </>
                    ),
                  })}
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
            <VirtualTableBody
              rows={rows}
              scrollContainerEl={scrollContainerEl}
              gridTemplate={gridTemplate}
              columnLayoutKey={columnLayoutKey}
              selectedId={selectedId}
              selectedIds={selectedIds}
              onRowClick={handleRowClick}
              onRowDoubleClick={handleRowDoubleClick}
              onRowContextMenu={handleRowContextMenu}
              contextMenuRow={contextMenuRow}
              onContextMenuOpenChange={handleContextMenuOpenChange}
              renderContextMenu={(row) => {
                const actionIds =
                  selectedIds.includes(row.id) && selectedIds.length > 1 ? selectedIds : [row.id];
                return (
                  <ContextMenuContent sx={{ width: '196px' }}>
                      <ContextMenuItem onSelect={() => void copyCURL(row.id)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>复制cURL</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘C</Box>
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>复制</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '176px' }}>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.url);
                              showToast('已复制到剪贴板');
                            }}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>URL</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘C</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.host);
                              showToast('已复制到剪贴板');
                            }}
                          >
                            域名
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.path);
                              showToast('已复制到剪贴板');
                            }}
                          >
                            路径
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(formatServerIP(row.remoteAddr));
                              showToast('已复制到剪贴板');
                            }}
                          >
                            服务器IP
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(formatServerIP(row.clientAddr));
                              showToast('已复制到剪贴板');
                            }}
                          >
                            客户端IP
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.remoteAddr || '');
                              showToast('已复制到剪贴板');
                            }}
                          >
                            服务器地址
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.clientAddr || '');
                              showToast('已复制到剪贴板');
                            }}
                          >
                            客户端地址
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            onSelect={() => {
                              const columnIds = table
                                .getVisibleLeafColumns()
                                .map((c) => c.id);
                              // Ensure status is always the first column (official: 状态值).
                              const ordered = columnIds.includes('dot')
                                ? columnIds
                                : ['dot', ...columnIds];
                              void navigator.clipboard.writeText(
                                formatTrafficRowLine(row, ordered)
                              );
                              showToast('已复制到剪贴板');
                            }}
                          >
                            行
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            disabled={!row.note?.trim()}
                            onSelect={() => {
                              void navigator.clipboard.writeText(row.note || '');
                              showToast('已复制到剪贴板');
                            }}
                          >
                            备注
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>选择</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '176px' }}>
                          <ContextMenuItem
                            onSelect={() => setSelectedIds(items.map((x) => x.id))}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>全选</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘A</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              setSelectedIds(
                                items
                                  .filter((x) => !selectedIds.includes(x.id))
                                  .map((x) => x.id)
                              )
                            }
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>反选</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘I</Box>
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            onSelect={() =>
                              setSelectedIds(
                                items.filter((x) => x.host === row.host).map((x) => x.id)
                              )
                            }
                          >
                            相同域名
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              setSelectedIds(
                                items
                                  .filter((x) => x.host === row.host && x.path === row.path)
                                  .map((x) => x.id)
                              )
                            }
                          >
                            相同路径
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              setSelectedIds(
                                items.filter((x) => x.url === row.url).map((x) => x.id)
                              )
                            }
                          >
                            相同URL
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            disabled={!row.connectionId}
                            onSelect={() => {
                              if (!row.connectionId) return;
                              setSelectedIds(
                                items
                                  .filter((x) => x.connectionId === row.connectionId)
                                  .map((x) => x.id)
                              );
                            }}
                          >
                            复用连接
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          {/* Official: batch-select related 206 Partial Content records. */}
                          <ContextMenuItem
                            disabled={row.statusCode !== 206}
                            onSelect={() => {
                              if (row.statusCode !== 206) return;
                              setSelectedIds(
                                items
                                  .filter(
                                    (x) => x.statusCode === 206 && x.url === row.url
                                  )
                                  .map((x) => x.id)
                              );
                            }}
                          >
                            分布内容
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>查看</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '176px' }}>
                          <ContextMenuItem
                            onSelect={() => {
                              void (async () => {
                                if (highlightMarkAsRead && row.highlight) {
                                  await setHighlight([row.id], '', { silent: true });
                                }
                                await api.openRecordWindow(row.id).catch((err) =>
                                  showToast(String(err?.message || err || '打开新窗口失败'))
                                );
                              })();
                            }}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>新窗口打开</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘N</Box>
                          </ContextMenuItem>
                          <ContextMenuItem onSelect={() => void api.openExternalURL(row.url)}>
                            浏览器打开
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            onSelect={() => setViewModal({ kind: 'url', url: row.url })}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>URL</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘U</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              setViewModal({ kind: 'codegen', recordId: row.id, url: row.url })
                            }
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>生成代码</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌥S</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => setViewModal({ kind: 'qrcode', url: row.url })}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>二维码</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌥U</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              void (async () => {
                                const detail = await useAppStore.getState().resolveRecordDetail(row.id);
                                const path = detail?.appPath?.trim();
                                if (!path) {
                                  showToast('无法定位应用目录');
                                  return;
                                }
                                try {
                                  await api.revealInFinder(path);
                                } catch (err) {
                                  showToast(String((err as Error)?.message || err || '打开应用目录失败'));
                                }
                              })();
                            }}
                          >
                            应用目录
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>对比</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '188px' }}>
                          <ContextMenuItem
                            disabled={actionIds.length !== 2}
                            onSelect={() => {
                              const rows = resolveActionRows(row);
                              if (rows.length !== 2) return;
                              useAppStore.getState().compareBoth(rows);
                            }}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>对比两者</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘Y</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              const rows = resolveActionRows(row);
                              if (rows.length === 0) return;
                              useAppStore.getState().addToComparePool(rows);
                            }}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>添加到对比池</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘Y</Box>
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>导出</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '200px' }}>
                          {(() => {
                            const hasReqBody = row.reqSize > 0;
                            const hasResp =
                              row.statusCode > 0 ||
                              row.state === 'completed' ||
                              row.state === 'failed' ||
                              row.respSize > 0;
                            const hasRespBody = row.respSize > 0;
                            const hasPartial = row.statusCode === 206;
                            const item = (
                              label: string,
                              kind: ExportKind,
                              disabled = false
                            ) => (
                              <ContextMenuItem
                                key={kind + label}
                                disabled={disabled}
                                onSelect={() => {
                                  if (disabled) return;
                                  void exportRecordContent(row, actionIds, kind);
                                }}
                              >
                                {label}
                              </ContextMenuItem>
                            );
                            return (
                              <>
                                {item('请求', 'request')}
                                {item('请求(原始)', 'requestRaw')}
                                {item('请求头', 'reqHeaders')}
                                {item('请求体', 'reqBody', !hasReqBody)}
                                {item('请求体(原始)', 'reqBodyRaw', !hasReqBody)}
                                <ContextMenuSeparator />
                                {item('响应', 'response', !hasResp)}
                                {item('响应(原始)', 'responseRaw', !hasResp)}
                                {item('响应头', 'respHeaders', !hasResp)}
                                {item('响应体', 'respBody', !hasRespBody)}
                                {item('响应体(原始)', 'respBodyRaw', !hasRespBody)}
                                <ContextMenuSeparator />
                                {item('请求 + 响应', 'reqAndResp')}
                                {item('请求(原始) + 响应(原始)', 'reqAndRespRaw')}
                                <ContextMenuSeparator />
                                {item('会话', 'session')}
                                {item('会话(原始)', 'sessionRaw')}
                                <ContextMenuSeparator />
                                {item('分部内容', 'partial', !hasPartial)}
                                <ContextMenuSeparator />
                                {item('结构', 'structure')}
                                {item('CSV', 'csv')}
                                {item('HAR', 'har')}
                              </>
                            );
                          })()}
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => {
                        void shareRecords(row, actionIds);
                      }}>
                        分享
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuItem onSelect={() => void handleEditReplay(row.id)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>编辑</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⇧⌘Enter</Box>
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger disabled={!canReplayRows(resolveActionRows(row))}>
                          重发
                        </ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '120px' }}>
                          {([1, 2, 3, 4, 5] as const).map((n) => (
                            <ContextMenuItem
                              key={n}
                              onSelect={() => void replayTimes(actionIds, n)}
                            >
                              <Box component="span" sx={{ flex: '1 1 0%' }}>{n} 次</Box>
                              {n === 1 && (
                                <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘Enter</Box>
                              )}
                            </ContextMenuItem>
                          ))}
                          <ContextMenuItem onSelect={() => customReplay(actionIds)}>
                            自定义...
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => setNoteModalRecord({ id: row.id, note: row.note ?? '' })}>
                        {row.note ? '编辑备注' : '添加备注'}
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>SSL代理</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '200px' }}>
                          <ContextMenuItem
                            onSelect={() =>
                              useAppStore.getState().openSSLProxyCreate({
                                name: '未命名',
                                mode: 'intercept',
                                rules: row.host ? [row.host] : [],
                              })
                            }
                          >
                            新建
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          {(
                            ensureSSLProxyProfiles(useAppStore.getState().interceptionConfig)
                              .sslProxyProfiles || []
                          )
                            .filter((p) => !p.locked)
                            .map((p) => (
                              <ContextMenuItem
                                key={p.id}
                                onSelect={() =>
                                  void useAppStore
                                    .getState()
                                    .addHostToSSLProxyProfile(p.id, row.host || '')
                                }
                              >
                                {`添加到 ${p.name}`}
                              </ContextMenuItem>
                            ))}
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuSeparator />

                      <ContextMenuItem
                        onSelect={() =>
                          void useAppStore.getState().createMirrorRuleFromTraffic(row.host || '')
                        }
                      >
                        镜像
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>网关</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '168px' }}>
                          {(
                            [
                              { action: 'allow', layer: 'L4', label: 'L4 - 仅允许' },
                              { action: 'bypass', layer: 'L4', label: 'L4 - 绕行' },
                              { action: 'block', layer: 'L4', label: 'L4 - 屏蔽' },
                            ] as const
                          ).map((item) => (
                            <ContextMenuItem
                              key={item.label}
                              onSelect={() =>
                                void useAppStore
                                  .getState()
                                  .createGatewayRuleFromTraffic(
                                    item.action,
                                    item.layer,
                                    row.host,
                                    row.port ?? ''
                                  )
                              }
                            >
                              {item.label}
                            </ContextMenuItem>
                          ))}
                          <ContextMenuSeparator />
                          {(
                            [
                              { action: 'allow', layer: 'L7', label: 'L7 - 仅允许' },
                              { action: 'bypass', layer: 'L7', label: 'L7 - 绕行' },
                              { action: 'block', layer: 'L7', label: 'L7 - 屏蔽 (出)' },
                              { action: 'block_in', layer: 'L7', label: 'L7 - 屏蔽 (入)' },
                              { action: 'suspend', layer: 'L7', label: 'L7 - 挂起 (出)' },
                              { action: 'suspend_in', layer: 'L7', label: 'L7 - 挂起 (入)' },
                            ] as const
                          ).map((item) => (
                            <ContextMenuItem
                              key={item.label}
                              onSelect={() =>
                                void useAppStore
                                  .getState()
                                  .createGatewayRuleFromTraffic(
                                    item.action,
                                    item.layer,
                                    row.host,
                                    row.port ?? ''
                                  )
                              }
                            >
                              {item.label}
                            </ContextMenuItem>
                          ))}
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem
                        onSelect={() =>
                          useWorkspaceStore.getState().openScriptModal({
                            id: '',
                            name: '未命名',
                            method: row.method || '',
                            url: row.url || '',
                            wildcard: false,
                            enabled: true,
                            onRequest: true,
                            onResponse: false,
                            mode: 'mutate',
                            code: '',
                          })
                        }
                      >
                        脚本
                      </ContextMenuItem>

                      {(() => {
                        const stateless = useWorkspaceStore
                          .getState()
                          .scripts.filter((s) => s.mode !== 'mitm_codec');
                        if (stateless.length === 0) return null;
                        return (
                          <ContextMenuSub>
                            <ContextMenuSubTrigger>使用解码器查看</ContextMenuSubTrigger>
                            <ContextMenuSubContent sx={{ width: '180px' }}>
                              {stateless.map((sc) => (
                                <ContextMenuItem
                                  key={sc.id}
                                  onSelect={() => {
                                    void useWorkspaceStore
                                      .getState()
                                      .decodeRecordWithScript(row.id, sc.id)
                                      .then(() => {
                                        useAppStore.getState().showToast(`已应用解码：${sc.name}`);
                                      })
                                      .catch((err) => {
                                        useAppStore
                                          .getState()
                                          .showToast(String((err as Error)?.message || err || '解码失败'), { variant: 'error' });
                                      });
                                  }}
                                >
                                  {sc.name}
                                </ContextMenuItem>
                              ))}
                            </ContextMenuSubContent>
                          </ContextMenuSub>
                        );
                      })()}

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

                      <ContextMenuItem
                        onSelect={() =>
                          useAppStore.getState().openBreakpointCreate({
                            name: '未命名',
                            method: row.method || '',
                            url: row.url || '',
                            wildcard: false,
                            onRequest: true,
                            onResponse: true,
                            enabled: true,
                          })
                        }
                      >
                        断点
                      </ContextMenuItem>

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>高亮</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '148px' }}>
                          {HIGHLIGHT_COLORS.map((c) => (
                            <ContextMenuItem key={c.id} onSelect={() => void setHighlight(actionIds, c.id)}>
                              {c.id === 'strike' ? (
                                <Box
                                  component="span"
                                  sx={{
                                    display: 'inline-block',
                                    width: '0.625rem',
                                    height: '2px',
                                    borderRadius: '1px',
                                    backgroundColor: 'var(--text-secondary)',
                                    flexShrink: 0,
                                  }}
                                />
                              ) : (
                                <Box
                                  component="span"
                                  sx={{
                                    display: 'inline-block',
                                    height: '0.625rem',
                                    width: '0.625rem',
                                    borderRadius: '9999px',
                                    backgroundColor: c.hex,
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              <Box component="span" sx={{ flex: '1 1 0%' }}>{c.label}</Box>
                              <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>{c.shortcut}</Box>
                            </ContextMenuItem>
                          ))}
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            onSelect={(e) => {
                              // Radix closes on select; keep toggle without navigating away.
                              e.preventDefault();
                              setHighlightMarkAsRead(!highlightMarkAsRead);
                            }}
                          >
                            <Box
                              component="span"
                              sx={{
                                display: 'inline-flex',
                                width: 14,
                                justifyContent: 'center',
                                color: '#ffffff',
                              }}
                            >
                              {highlightMarkAsRead ? <Check size={14} strokeWidth={3} /> : null}
                            </Box>
                            <Box component="span" sx={{ flex: '1 1 0%' }}>标记已阅</Box>
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void setHighlight(actionIds, '')}>
                            <Box component="span" sx={{ flex: '1 1 0%' }}>重置</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌥0</Box>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => {
                              window.setTimeout(() => setAutoHighlightOpen(true), 0);
                            }}
                          >
                            自动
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

                      <ContextMenuSeparator />

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>添加到</ContextMenuSubTrigger>
                        <ContextMenuSubContent sx={{ width: '148px' }}>
                          <ContextMenuItem
                            disabled={!canSaveToApiCollection(resolveActionRows(row))}
                            onSelect={() => openAddToApiCollection(row, actionIds)}
                          >
                            <Box component="span" sx={{ flex: '1 1 0%' }}>API 集合</Box>
                            <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘I</Box>
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void addToNewSession(actionIds)}>
                            新会话
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => void addToFavorites(actionIds)}>
                            我的收藏
                          </ContextMenuItem>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      <ContextMenuItem onSelect={() => void deleteRecords(actionIds)}>
                        <Box component="span" sx={{ flex: '1 1 0%' }}>删除{actionIds.length > 1 ? ` (${actionIds.length})` : ''}</Box>
                        <Box component="span" sx={{ fontSize: 'var(--fs-sm)', opacity: 0.6 }}>⌘⌫</Box>
                      </ContextMenuItem>
                    </ContextMenuContent>
                );
              }}
            />
          )}
        </Box>
      </Box>
    </Scrollbar>

      <AskableModal
        open={manageHeadersOpen}
        onOpenChange={(open) => {
          if (!open) closeManageHeaders();
        }}
        title="管理头部"
        width={580}
        height={620}
        inset
        bodySx={{ padding: '4px 0 8px', display: 'flex', flexDirection: 'column', minHeight: 0 }}
        footerRight={
          <>
            <AskableModalActionButton onClick={closeManageHeaders}>取消</AskableModalActionButton>
            <AskableModalActionButton onClick={applyManageHeaders}>完成</AskableModalActionButton>
          </>
        }
      >
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            minHeight: 0,
            flex: 1,
            height: '100%',
          }}
        >
          {(
            [
              { side: 'req' as const, title: '请求头', names: draftReqNames },
              { side: 'resp' as const, title: '响应头', names: draftRespNames },
            ] as const
          ).map(({ side, title, names }, colIdx) => (
            <Box
              key={side}
              sx={{
                display: 'flex',
                minHeight: 0,
                flexDirection: 'column',
                borderLeft: colIdx === 1 ? '1px solid #424244' : 'none',
                px: '12px',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  height: '32px',
                  flexShrink: 0,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  // Match Checkbox root padding (5px) so title lines up with the square
                  pl: '5px',
                  color: 'var(--text-primary)',
                  fontSize: 'var(--fs-xl)',
                }}
              >
                <Box component="span">{title}</Box>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => {
                        setAddingSide(side);
                        setAddDraft('');
                      }}
                      sx={{
                        display: 'inline-flex',
                        height: '28px',
                        width: '28px',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '9999px',
                        color: 'var(--accent)',
                        '&:hover': { backgroundColor: 'rgba(255,255,255,0.08)' },
                      }}
                    >
                      <Plus size={20} strokeWidth={2.5} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent side="top">添加头部</TooltipContent>
                </Tooltip>
              </Box>
              <Scrollbar
                scrollX={false}
                defer={false}
                sx={{
                  flex: 1,
                  minHeight: 0,
                }}
              >
                {names.map((h) => {
                  const custom = !isBuiltinHeader(side, h.key);
                  const checked = draftChecked.has(h.id);
                  return (
                    <Box
                      key={h.id}
                      sx={{
                        display: 'flex',
                        height: '32px',
                        flexShrink: 0,
                        alignItems: 'center',
                        gap: '2px',
                        '&:hover': { backgroundColor: 'rgba(255,255,255,0.04)' },
                      }}
                    >
                        <Box
                          component="label"
                          sx={{
                            display: 'flex',
                            minWidth: 0,
                            flex: 1,
                            height: '100%',
                            alignItems: 'center',
                            gap: '10px',
                            cursor: 'pointer',
                          }}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleDraftHeader(h.id)}
                            aria-label={h.label}
                          />
                          <Box
                            component="span"
                            sx={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontSize: '13px',
                              fontFamily: 'var(--font-mono)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {h.label}
                          </Box>
                        </Box>
                      {custom && (
                        <ButtonBase
                          type="button"
                          title="删除"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            removeDraftCustomHeader(side, h.key);
                          }}
                          sx={{
                            display: 'inline-flex',
                            height: '20px',
                            width: '20px',
                            flexShrink: 0,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '9999px',
                            color: 'var(--accent)',
                            '&:hover': { backgroundColor: 'var(--accent-soft)' },
                          }}
                        >
                          <CircleMinus size={14} strokeWidth={2} />
                        </ButtonBase>
                      )}
                    </Box>
                  );
                })}
              </Scrollbar>
            </Box>
          ))}
        </Box>
      </AskableModal>

      <AskableModal
        open={addingSide !== null}
        onOpenChange={(open) => {
          if (!open) closeAddHeader();
        }}
        title={addingSide === 'resp' ? '响应头' : '请求头'}
        width={360}
        inset={false}
        footerRight={
          <>
            <AskableModalActionButton onClick={closeAddHeader}>取消</AskableModalActionButton>
            <AskableModalActionButton disabled={!addDraft.trim()} onClick={commitAddHeader}>
              完成
            </AskableModalActionButton>
          </>
        }
      >
        <Box sx={{ px: '20px', pb: '8px', pt: '4px' }}>
          <Box sx={{ mb: '6px', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            名称{' '}
            <Box component="span" sx={{ color: '#f87171' }}>
              *
            </Box>
          </Box>
          <TextInput
            autoFocus
            value={addDraft}
            placeholder="Header-Name"
            onChange={(e) => setAddDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && addDraft.trim()) commitAddHeader();
            }}
            sx={{
              boxSizing: 'border-box',
              height: '34px',
              width: '100%',
              borderRadius: '5px',
              border: '1px solid #464648 !important',
              backgroundColor: '#242426',
              px: '12px',
              fontSize: 'var(--fs-lg)',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-primary)',
              outline: 'none',
              '&:focus': { borderColor: 'var(--accent) !important' },
            }}
          />
        </Box>
      </AskableModal>
    </Box>
  );
};
