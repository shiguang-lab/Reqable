import { ICON_SM, ICON_MD } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React from 'react';
import { BookmarkPlusIcon, GLYPH, AskableGlyph, SearchIcon } from '../atoms/AskableIcons';
import { useAppStore } from '../../store/appStore';
import type { MediaCategory, SearchCondition, SearchOperator, SearchScope } from '../../types/models';
import {
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Scrollbar,
} from '../ui';

const MEDIA_PILLS: { id: MediaCategory; label: string }[] = [
  { id: 'json', label: 'JSON' },
  { id: 'xml', label: 'XML' },
  { id: 'text', label: '文本' },
  { id: 'html', label: 'HTML' },
  { id: 'js', label: 'JS' },
  { id: 'image', label: '图片' },
  { id: 'media', label: '媒体' },
  { id: 'binary', label: '二进制' },
];

const STATUS_PILLS = ['1xx', '2xx', '3xx', '4xx', '5xx'];

export const SEARCH_SCOPES: { value: SearchScope; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'url', label: 'URL' },
  { value: 'method', label: '方法' },
  { value: 'req_type', label: '请求类型' },
  { value: 'req_headers', label: '请求头' },
  { value: 'req_body', label: '请求体' },
  { value: 'resp_type', label: '响应类型' },
  { value: 'resp_headers', label: '响应头' },
  { value: 'resp_body', label: '响应体' },
  { value: 'code', label: '状态码' },
  { value: 'server_addr', label: '服务器地址' },
  { value: 'client_addr', label: '客户端地址' },
  { value: 'highlight', label: '高亮' },
  { value: 'interceptor', label: '拦截器' },
  { value: 'note', label: '备注' },
  { value: 'console', label: '控制台' },
];

export const SEARCH_OPERATORS: { value: SearchOperator; label: string }[] = [
  { value: 'contains', label: '包含' },
  { value: 'not_contains', label: '不包含' },
  { value: 'equals', label: '等于' },
  { value: 'not_equals', label: '不等于' },
  { value: 'starts_with', label: '开始于' },
  { value: 'ends_with', label: '结束于' },
  { value: 'wildcard', label: '匹配通配符' },
  { value: 'not_wildcard', label: '不匹配通配符' },
  { value: 'regex', label: '匹配正则' },
  { value: 'not_regex', label: '不匹配正则' },
];

export interface ColumnOption {
  id: string;
  label: string;
}

/** Align with official Reqable header context-menu groups. */
export const HEADER_PRIMARY_COLUMNS: ColumnOption[] = [
  { id: 'sequence', label: 'ID' },
  { id: 'icon', label: '图标' },
  { id: 'name', label: '名称' },
  { id: 'path', label: '路径' },
  { id: 'url', label: 'URL' },
];

export const HEADER_CORE_COLUMNS: ColumnOption[] = [
  { id: 'method', label: '方法' },
  { id: 'statusCode', label: '状态码' },
  { id: 'protocol', label: '协议' },
  { id: 'host', label: '域名' },
  { id: 'durationMs', label: '时长' },
  { id: 'streamId', label: '流ID' },
  { id: 'connectionId', label: '连接ID' },
  { id: 'source', label: '来源' },
  { id: 'proxy', label: '代理' },
  { id: 'hasRewriteHit', label: '拦截器' },
  { id: 'device', label: '设备' },
];

export const HEADER_APP_COLUMNS: ColumnOption[] = [
  { id: 'appName', label: '应用程序' },
  { id: 'appId', label: '应用ID' },
  { id: 'note', label: '备注' },
];

/** @deprecated Prefer HEADER_CORE_COLUMNS + HEADER_APP_COLUMNS (official grouping). */
export const HEADER_SECONDARY_COLUMNS: ColumnOption[] = [
  ...HEADER_CORE_COLUMNS,
  ...HEADER_APP_COLUMNS,
];

/** Align with official docs: 服务器IP/端口 + 本机IP/端口. */
export const ADDRESS_COLUMN_OPTIONS: ColumnOption[] = [
  { id: 'remoteAddr', label: '服务器IP' },
  { id: 'serverPort', label: '服务器端口' },
  { id: 'clientIp', label: '本机IP' },
  { id: 'clientPort', label: '本机端口' },
];

/** Align with official docs: 请求开始/结束 + 响应开始/结束. */
export const TIME_COLUMN_OPTIONS: ColumnOption[] = [
  { id: 'startTime', label: '请求开始' },
  { id: 'reqEndTime', label: '请求结束' },
  { id: 'respStartTime', label: '响应开始' },
  { id: 'endTime', label: '响应结束' },
];

export const SIZE_COLUMN_OPTIONS: ColumnOption[] = [
  { id: 'totalSize', label: '大小' },
  { id: 'reqSize', label: '请求体大小' },
  { id: 'respSize', label: '响应体大小' },
];

/**
 * Builtin request-header columns — exact official submenu defaults:
 * Content-Encoding / Content-Length / Content-Type +「管理头部」.
 */
export const COMMON_REQ_HEADER_COLUMNS: string[] = [
  'Content-Encoding',
  'Content-Length',
  'Content-Type',
];

/**
 * Builtin response-header columns — exact list from official docs screenshot
 * (column_01.png): Cache-Control … Vary +「管理头部」.
 */
export const COMMON_RESP_HEADER_COLUMNS: string[] = [
  'Cache-Control',
  'Connection',
  'Content-Encoding',
  'Content-Length',
  'Content-Type',
  'Date',
  'ETag',
  'Keep-Alive',
  'Last-Modified',
  'Server',
  'Vary',
];

export const COLUMN_OPTIONS: ColumnOption[] = [
  ...HEADER_PRIMARY_COLUMNS,
  ...HEADER_CORE_COLUMNS,
  ...HEADER_APP_COLUMNS,
  ...ADDRESS_COLUMN_OPTIONS,
  ...TIME_COLUMN_OPTIONS,
  ...SIZE_COLUMN_OPTIONS,
];

export const FilterBar: React.FC = () => {
  const filterQuery = useAppStore((s) => s.filterQuery);
  const setFilterQuery = useAppStore((s) => s.setFilterQuery);
  const resetFilterQuery = useAppStore((s) => s.resetFilterQuery);
  const advancedSearchOpen = useAppStore((s) => s.advancedSearchOpen);
  const setAdvancedSearchOpen = useAppStore((s) => s.setAdvancedSearchOpen);
  const previewMode = useAppStore((s) => s.previewMode);
  const togglePreviewMode = useAppStore((s) => s.togglePreviewMode);
  const setSaveSearchModalOpen = useAppStore((s) => s.setSaveSearchModalOpen);
  const showToast = useAppStore((s) => s.showToast);

  const hasSearchPattern = (filterQuery.conditions ?? []).some((c) => (c.pattern ?? '').trim().length > 0);

  const isAllSelected =
    !filterQuery.schemeFilter &&
    !filterQuery.protocolFilter &&
    !filterQuery.onlyRewritten &&
    (filterQuery.mediaFilters?.length ?? 0) === 0 &&
    (filterQuery.statusGroups?.length ?? 0) === 0;

  const toggleScheme = (scheme: string) => {
    void setFilterQuery((prev) => ({
      ...prev,
      schemeFilter: prev.schemeFilter === scheme ? '' : scheme,
    }));
  };

  const toggleProtocol = (proto: string) => {
    void setFilterQuery((prev) => ({
      ...prev,
      protocolFilter: prev.protocolFilter === proto ? '' : proto,
    }));
  };

  const toggleMedia = (cat: MediaCategory) => {
    void setFilterQuery((prev) => {
      const list = prev.mediaFilters ?? [];
      const exists = list.includes(cat);
      return {
        ...prev,
        mediaFilters: exists ? list.filter((m) => m !== cat) : [...list, cat],
      };
    });
  };

  const toggleStatus = (grp: string) => {
    void setFilterQuery((prev) => {
      const list = prev.statusGroups ?? [];
      const exists = list.includes(grp);
      return {
        ...prev,
        statusGroups: exists ? list.filter((g) => g !== grp) : [...list, grp],
      };
    });
  };

  const addCondition = () => {
    const newCond: SearchCondition = {
      id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
      scope: 'all',
      operator: 'contains',
      pattern: '',
      regex: false,
      caseSensitive: false,
    };
    void setFilterQuery((prev) => ({
      ...prev,
      conditions: [...(prev.conditions ?? []), newCond],
    }));
    if (!advancedSearchOpen) setAdvancedSearchOpen(true);
  };

  const updateCondition = (id: string, patch: Partial<SearchCondition>) => {
    void setFilterQuery((prev) => ({
      ...prev,
      conditions: (prev.conditions ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const removeCondition = (id: string) => {
    const remaining = (filterQuery.conditions ?? []).filter((c) => c.id !== id);
    void setFilterQuery((prev) => ({
      ...prev,
      conditions: remaining,
    }));
    if (remaining.length === 0) {
      setAdvancedSearchOpen(false);
    }
  };

  const toggleSearchPanel = () => {
    const next = !advancedSearchOpen;
    setAdvancedSearchOpen(next);
    if (next && (filterQuery.conditions?.length ?? 0) === 0) {
      addCondition();
    }
  };

  return (
    <Box sx={{ flexShrink: 0, backgroundColor: 'var(--bg-panel)' }}>
      {/* Quick Filter Pills Strip matching Askable 3.3.17 (crops/search_table.png) */}
      <Box sx={{ display: 'flex', height: '34px', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', px: '0.875rem' }}>
        <Scrollbar scrollY={false} defer={false} sx={{ minWidth: 0, flex: '1 1 0%' }}>
          <Box sx={{ display: 'flex', minWidth: 'max-content', alignItems: 'center', gap: '1px' }}>
          <Pill active={isAllSelected} onClick={() => void resetFilterQuery()}>
            All
          </Pill>
          <PillSpacer />
          <Pill active={filterQuery.schemeFilter === 'http'} onClick={() => toggleScheme('http')}>
            HTTP
          </Pill>
          <Pill active={filterQuery.schemeFilter === 'https'} onClick={() => toggleScheme('https')}>
            HTTPS
          </Pill>
          <Pill
            active={filterQuery.schemeFilter === 'websocket'}
            onClick={() => toggleScheme('websocket')}
          >
            WebSocket
          </Pill>
          <Pill active={filterQuery.schemeFilter === 'sse'} onClick={() => toggleScheme('sse')}>
            SSE
          </Pill>

          <PillSpacer />

          <Pill active={filterQuery.protocolFilter === 'http1'} onClick={() => toggleProtocol('http1')}>
            HTTP1
          </Pill>
          <Pill active={filterQuery.protocolFilter === 'http2'} onClick={() => toggleProtocol('http2')}>
            HTTP2
          </Pill>

          <PillSpacer />

          {MEDIA_PILLS.map((m) => (
            <Pill
              key={m.id}
              active={Boolean(filterQuery.mediaFilters?.includes(m.id))}
              onClick={() => toggleMedia(m.id)}
            >
              {m.label}
            </Pill>
          ))}

          <PillSpacer />

          {STATUS_PILLS.map((st) => (
            <Pill
              key={st}
              active={Boolean(filterQuery.statusGroups?.includes(st))}
              onClick={() => toggleStatus(st)}
            >
              {st}
            </Pill>
          ))}
          </Box>
        </Scrollbar>

        {/* Right icons matching real Askable */}
        <Box sx={{ position: 'relative', display: 'flex', flexShrink: 0, alignItems: 'center', gap: '0.875rem', color: 'var(--text-secondary)' }}>
          {advancedSearchOpen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <ButtonBase
                  type="button"
                  onClick={() => setSaveSearchModalOpen(true)}
                  sx={[{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { color: 'var(--text-primary)' } }, hasSearchPattern || !isAllSelected ? { color: 'var(--text-primary)' } : { color: 'var(--text-secondary)' }]}
                >
                  <BookmarkPlusIcon size={ICON_MD} />
                </ButtonBase>
              </TooltipTrigger>
              <TooltipContent>保存搜索条件</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={toggleSearchPanel}
                sx={[{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', '&:hover': { color: 'var(--text-primary)' } }, advancedSearchOpen && { color: 'var(--warn-yellow)' }]}
              >
                <SearchIcon size={ICON_MD} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>搜索 (⌘F)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonBase
                type="button"
                onClick={togglePreviewMode}
                sx={[{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', '&:hover': { color: 'var(--text-primary)' } }, previewMode && { color: 'var(--warn-yellow)' }]}
              >
                <AskableGlyph code={GLYPH.GRID_VIEW} size={ICON_MD} />
              </ButtonBase>
            </TooltipTrigger>
            <TooltipContent>预览模式</TooltipContent>
          </Tooltip>
        </Box>
      </Box>

      {/* Unified Multi-Condition Search Bar matching crops/search_table.png */}
      {advancedSearchOpen && (
        <Box sx={{ display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-panel)', pb: '7px' }}>
          {(filterQuery.conditions ?? []).map((cond, idx) => (
            <Box
              key={cond.id}
              sx={{ display: 'flex', height: '34px', alignItems: 'center', gap: '0.625rem', px: '0.875rem', ml: '-5px' }}
            >
              <Checkbox
                checked={cond.enabled}
                onCheckedChange={(checked) => updateCondition(cond.id, { enabled: Boolean(checked) })}
              />

              {/* Joined 3-part bordered container so ONLY the focused segment highlights */}
              <Box sx={{ display: 'flex', height: '31px', minWidth: 0, flex: '1 1 0%', alignItems: 'center' }}>
                <Select
                  value={cond.scope}
                  onValueChange={(val) => updateCondition(cond.id, { scope: val as SearchScope })}
                >
                  <SelectTrigger
                    solidCaret
                    sx={{ height: '100%', width: '114px', flexShrink: 0, borderTopLeftRadius: '4px', borderBottomLeftRadius: '4px', borderTopRightRadius: 0, borderBottomRightRadius: 0, borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'transparent', px: '0.75rem', fontSize: 'var(--fs-lg)', '&:hover': { backgroundColor: 'var(--bg-hover)' }, '&.Mui-focused': { position: 'relative', zIndex: 10, borderColor: 'var(--accent)' } }}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent sx={{ maxHeight: '340px' }}>
                    {SEARCH_SCOPES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={cond.operator || 'contains'}
                  onValueChange={(val) => updateCondition(cond.id, { operator: val as SearchOperator })}
                >
                  <SelectTrigger
                    solidCaret
                    sx={{ ml: 'calc(0.5px * -1)', height: '100%', width: '124px', flexShrink: 0, borderRadius: 0, borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'transparent', px: '0.75rem', fontSize: 'var(--fs-lg)', '&:hover': { backgroundColor: 'var(--bg-hover)' }, '&.Mui-focused': { position: 'relative', zIndex: 10, borderColor: 'var(--accent)' } }}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent sx={{ maxHeight: '340px' }}>
                    {SEARCH_OPERATORS.map((op) => (
                      <SelectItem key={op.value} value={op.value}>
                        {op.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Box sx={{ ml: 'calc(0.5px * -1)', display: 'flex', height: '100%', minWidth: 0, flex: '1 1 0%', alignItems: 'center', gap: '0.625rem', borderTopRightRadius: '4px', borderBottomRightRadius: '4px', borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-subtle)', backgroundColor: 'transparent', px: '0.75rem', '&:focus-within': { position: 'relative', zIndex: 10, borderColor: 'var(--accent)' } }}>
                  <TextInput
                    value={cond.pattern ?? ''}
                    onChange={(e) => updateCondition(cond.id, { pattern: e.target.value })}
                    placeholder="搜索内容"
                    sx={{ height: '100%', minWidth: 0, flex: '1 1 0%', border: 'none', backgroundColor: 'transparent', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', '&::placeholder': { color: 'var(--text-muted)' } }}
                  />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        onClick={() => updateCondition(cond.id, { deepSearch: !cond.deepSearch })}
                        sx={[{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }, cond.deepSearch ? { color: 'var(--accent)' } : {}]}
                      >
                        <AskableGlyph code={GLYPH.FILTER_CHAIN} size={ICON_MD} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>深度搜索</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        onClick={() => updateCondition(cond.id, { caseSensitive: !cond.caseSensitive })}
                        sx={[{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }, cond.caseSensitive && { color: 'var(--accent)' }]}
                      >
                        <AskableGlyph code={GLYPH.CASE_AA} size={ICON_SM} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>匹配大小写</TooltipContent>
                  </Tooltip>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ButtonBase
                      type="button"
                      onClick={() => removeCondition(cond.id)}
                      sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', '&:hover': { color: 'var(--text-primary)' } }}
                    >
                      <AskableGlyph code={GLYPH.MINUS_CIRCLE} size={ICON_MD} />
                    </ButtonBase>
                  </TooltipTrigger>
                  <TooltipContent>删除此项</TooltipContent>
                </Tooltip>
                {idx === (filterQuery.conditions?.length ?? 1) - 1 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <ButtonBase
                        type="button"
                        onClick={addCondition}
                        sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.125rem', '&:hover': { color: 'var(--text-primary)' } }}
                      >
                        <AskableGlyph code={GLYPH.PLUS_CIRCLE} size={ICON_MD} />
                      </ButtonBase>
                    </TooltipTrigger>
                    <TooltipContent>新增搜索项</TooltipContent>
                  </Tooltip>
                )}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};

const Pill: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({
  active,
  onClick,
  children,
}) => (
  <ButtonBase
    type="button"
    onClick={onClick}
    sx={[{ height: '22px', flexShrink: 0, whiteSpace: 'nowrap', borderRadius: '4px', px: '6px', fontSize: 'var(--fs-lg)', fontWeight: 400, cursor: 'pointer', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, active ? { backgroundColor: 'var(--bg-active)', color: 'var(--text-primary)' } : { backgroundColor: 'transparent', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }]}
  >
    {children}
  </ButtonBase>
);

const PillSpacer: React.FC = () => <Box component="span" sx={{ mx: '2px', height: '0.75rem', width: '0.5px', flexShrink: 0, backgroundColor: 'var(--border-subtle)' }} />;
