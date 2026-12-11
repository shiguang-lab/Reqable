import { ICON_SM } from '../../designsystem/iconSizes';
import { styled } from '@mui/material/styles';
import type { SxProps, Theme } from '@mui/material/styles';
import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import { selectMethodColor } from '../atoms/Badges';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { SleepingClipboardIcon } from '../atoms/AskableIcons';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Scrollbar,
} from '../ui';
import { CodeViewer } from './CodeViewer';
import { ModifyItemDialog, modifyTypeLabel } from './ModifyItemDialog';
import type { HeaderEntry, RewriteModifyItem, RewriteRule } from '../../types/models';

const ACTION_TITLES: Record<number, string> = {
  0: '重定向URL',
  1: '替换请求',
  2: '替换响应',
  3: '修改请求',
  4: '修改响应',
};

const METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const STATUS_CODES: { code: number; text: string }[] = [
  { code: 100, text: 'Continue' },
  { code: 101, text: 'Switching Protocols' },
  { code: 102, text: 'Processing' },
  { code: 103, text: 'Early Hints' },
  { code: 200, text: 'OK' },
  { code: 201, text: 'Created' },
  { code: 202, text: 'Accepted' },
  { code: 203, text: 'Non-Authoritative Information' },
  { code: 204, text: 'No Content' },
  { code: 205, text: 'Reset Content' },
  { code: 206, text: 'Partial Content' },
  { code: 207, text: 'Multi-Status' },
  { code: 208, text: 'Already Reported' },
  { code: 226, text: 'IM Used' },
  { code: 300, text: 'Multiple Choices' },
  { code: 301, text: 'Moved Permanently' },
  { code: 302, text: 'Found' },
  { code: 303, text: 'See Other' },
  { code: 304, text: 'Not Modified' },
  { code: 305, text: 'Use Proxy' },
  { code: 307, text: 'Temporary Redirect' },
  { code: 308, text: 'Permanent Redirect' },
  { code: 400, text: 'Bad Request' },
  { code: 401, text: 'Unauthorized' },
  { code: 402, text: 'Payment Required' },
  { code: 403, text: 'Forbidden' },
  { code: 404, text: 'Not Found' },
  { code: 405, text: 'Method Not Allowed' },
  { code: 406, text: 'Not Acceptable' },
  { code: 407, text: 'Proxy Authentication Required' },
  { code: 408, text: 'Request Timeout' },
  { code: 409, text: 'Conflict' },
  { code: 410, text: 'Gone' },
  { code: 411, text: 'Length Required' },
  { code: 412, text: 'Precondition Failed' },
  { code: 413, text: 'Payload Too Large' },
  { code: 414, text: 'URI Too Long' },
  { code: 415, text: 'Unsupported Media Type' },
  { code: 416, text: 'Range Not Satisfiable' },
  { code: 417, text: 'Expectation Failed' },
  { code: 418, text: "I'm a Teapot" },
  { code: 422, text: 'Unprocessable Entity' },
  { code: 425, text: 'Too Early' },
  { code: 426, text: 'Upgrade Required' },
  { code: 428, text: 'Precondition Required' },
  { code: 429, text: 'Too Many Requests' },
  { code: 431, text: 'Request Header Fields Too Large' },
  { code: 451, text: 'Unavailable For Legal Reasons' },
  { code: 500, text: 'Internal Server Error' },
  { code: 501, text: 'Not Implemented' },
  { code: 502, text: 'Bad Gateway' },
  { code: 503, text: 'Service Unavailable' },
  { code: 504, text: 'Gateway Timeout' },
  { code: 505, text: 'HTTP Version Not Supported' },
];

const STATUS_TEXT = (code: number) => STATUS_CODES.find((s) => s.code === code)?.text ?? '';

const stripStatusPrefix = (code: number, text?: string) => (text ?? '').trim().replace(/^\d{3}\s*/, '') || STATUS_TEXT(code);

const statusLabel = (code: number, text?: string) => `${code} ${stripStatusPrefix(code, text)}`;

function headersToText(headers: HeaderEntry[] | undefined): string {
  return (headers ?? []).filter((h) => !h.internal).map((h) => `${h.key}: ${h.value}`).join('\n');
}

function textToHeaders(text: string): HeaderEntry[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line.includes(':'))
    .map((line) => {
      const idx = line.indexOf(':');
      return { key: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() };
    });
}

function modifySummary(item: RewriteModifyItem): string {
  const m = item.modify;
  if (item.type === 1 || item.type === 4) return `${m.name || '(空)'} = ${m.value || ''}`;
  if (item.type === 3 || item.type === 6) {
    const a = m.pattern1 ? `名称匹配 ${m.pattern1}` : '名称匹配 全部';
    const b = m.pattern2 ? `值匹配 ${m.pattern2}` : '值匹配 全部';
    return `${a}，${b}`;
  }
  return `${m.pattern || '(空)'} → ${m.replacement || '(空)'}`;
}

type Section = 'line' | 'headers' | 'body';

/** Default 38px bordered row wrapping a method select / input / wildcard tip. */
const FieldRow = styled(Box)({
  display: 'flex',
  height: '38px',
  alignItems: 'stretch',
  borderRadius: '2px',
  border: '1px solid var(--border-subtle)',
  borderColor: 'var(--border-strong)',
  backgroundColor: 'transparent',
  transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms',
});

const URL_COLORS = { scheme: '#a4c27c', host: '#d62a70', path: '#7caceb' };

type UrlSpan = { text: string; color: string };

/** Split a URL pattern into scheme / host / path spans for syntax coloring. */
function splitUrl(value: string): UrlSpan[] {
  if (!value) return [];
  const spans: UrlSpan[] = [];
  const scheme = value.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)/);
  let rest = value;
  if (scheme) {
    spans.push({ text: scheme[1], color: URL_COLORS.scheme });
    rest = value.slice(scheme[1].length);
  }
  const cut = rest.search(/[\/?#]/);
  const host = cut === -1 ? rest : rest.slice(0, cut);
  const tail = cut === -1 ? '' : rest.slice(cut);
  if (host) spans.push({ text: host, color: URL_COLORS.host });
  if (tail) spans.push({ text: tail, color: URL_COLORS.path });
  return spans;
}

const URL_FONT = {
  fontFamily: 'var(--font-mono)',
  fontVariantNumeric: 'tabular-nums',
  fontSize: 'var(--fs-lg)',
  lineHeight: '18px',
} as const;

const URL_EDIT_SX = {
  ...URL_FONT,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
} as const;

/**
 * Single DOM node that grows in place on focus: collapsed = one line,
 * expanded = multi-line editor overlaid on the fields below. No DOM swap,
 * so the top-left corner never shifts between the two states.
 */
const HighlightedUrlInput: React.FC<{
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  placeholder?: string;
  trailing?: React.ReactNode;
}> = ({ value, onChange, placeholder, trailing }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [scrollLeft, setScrollLeft] = useState(0);
  const spans = useMemo(() => splitUrl(value), [value]);

  const coloredSpans = spans.length
    ? spans.map((s, i) => <Box component="span" key={i} sx={{ color: s.color }}>{s.text}</Box>)
    : <Box component="span" sx={{ color: 'var(--text-muted)' }}>{placeholder}</Box>;
  const rightPad = trailing ? '40px' : '0.5rem';
  const textWidth = trailing ? 'calc(100% - 40px)' : '100%';

  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setEditing(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setEditing(false); textRef.current?.blur(); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing) {
      if (layerRef.current) layerRef.current.style.height = '';
      if (textRef.current) {
        textRef.current.style.height = '';
        textRef.current.scrollTop = 0;
      }
      return;
    }
    if (!textRef.current) return;
    const el = textRef.current;
    el.style.height = '0px';
    const h = Math.max(36, el.scrollHeight);
    el.style.height = `${h}px`;
    if (layerRef.current) layerRef.current.style.height = `${h}px`;
  }, [editing, value]);

  const startEditing = () => {
    setEditing(true);
    requestAnimationFrame(() => textRef.current?.focus());
  };

  return (
    <Box
      ref={rootRef}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-url-trailing]')) return;
        if (!editing) { e.preventDefault(); startEditing(); }
      }}
      sx={{
        position: 'relative',
        display: 'flex',
        minWidth: 0,
        flex: '1 1 0%',
        alignItems: 'stretch',
        cursor: 'text',
        zIndex: editing ? 1500 : undefined,
        ...(editing ? {} : {
          '&:focus-within::after': {
            content: '""',
            position: 'absolute',
            inset: 0,
            border: '1px solid var(--accent)',
            borderRadius: '1px',
            pointerEvents: 'none',
            zIndex: 3,
          },
        }),
      }}
    >
      {/* Colored text layer: same node, switches from one line to wrapping. */}
      <Box
        ref={layerRef}
        aria-hidden
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: editing ? '100%' : textWidth,
          height: editing ? 'auto' : '100%',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'flex-start',
          overflow: 'hidden',
          pointerEvents: 'none',
          px: '0.5rem',
          pr: editing ? rightPad : '0.5rem',
          py: '8px',
          zIndex: 1,
          border: '1px solid',
          borderColor: editing ? 'var(--accent)' : 'transparent',
          borderRadius: '2px',
          ...(editing ? {
            backgroundColor: 'var(--bg-elevated)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
          } : {}),
          ...URL_FONT,
          whiteSpace: editing ? 'pre-wrap' : 'nowrap',
          ...(editing ? { wordBreak: 'break-all' } : {}),
        }}
      >
        <Box component="span" sx={{ display: 'block', minWidth: 0, transform: editing ? undefined : `translateX(${-scrollLeft}px)` }}>{coloredSpans}</Box>
      </Box>

      {/* Transparent editor over the colored layer; one node in both states. */}
      <Box
        component="textarea"
        ref={textRef}
        rows={1}
        value={value}
        onChange={onChange}
        onScroll={(e) => { if (!editing) setScrollLeft(e.currentTarget.scrollLeft); }}
        onFocus={() => { if (!editing) setEditing(true); }}
        spellCheck={false}
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: editing ? '100%' : textWidth,
          height: editing ? 'auto' : '100%',
          minHeight: 0,
          boxSizing: 'border-box',
          m: 0,
          p: 0,
          border: '1px solid transparent',
          outline: 'none',
          resize: 'none',
          backgroundColor: 'transparent',
          color: 'transparent',
          caretColor: 'var(--text-primary)',
          px: '0.5rem',
          pr: editing ? rightPad : '0.5rem',
          py: '8px',
          zIndex: 2,
          ...URL_FONT,
          whiteSpace: editing ? 'pre-wrap' : 'nowrap',
          ...(editing ? { wordBreak: 'break-all' } : { overflowX: 'hidden', overflowY: 'hidden' }),
          '&::placeholder': { color: 'transparent' },
          '&::selection': { backgroundColor: 'rgba(124, 172, 235, 0.3)' },
        }}
      />

      {trailing && (
        <Box
          data-url-trailing
          sx={{
            position: 'absolute',
            right: '5px',
            top: '5px',
            zIndex: 3,
            display: 'flex',
            flexShrink: 0,
            alignItems: 'center',
          }}
        >
          {trailing}
        </Box>
      )}
    </Box>
  );
};

export const RewriteRuleModal: React.FC = () => {
  const open = useAppStore((s) => s.rewriteRuleModalOpen);
  const close = useAppStore((s) => s.closeRewriteRuleModal);
  const draft = useAppStore((s) => s.rewriteRuleDraft);
  const prefs = useAppStore((s) => s.prefs);
  const showToast = useAppStore((s) => s.showToast);

  const [rule, setRule] = useState<RewriteRule | null>(null);
  const [section, setSection] = useState<Section>('line');
  const [headersText, setHeadersText] = useState('');
  const [statusQuery, setStatusQuery] = useState('');
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RewriteModifyItem | null>(null);
  const [statusDraft, setStatusDraft] = useState('');

  useEffect(() => {
    if (!open || !draft) return;
    const cloned = structuredClone(draft);
    if (cloned.url.includes('*')) cloned.wildcard = true;
    if ((cloned.action.excludeUrl ?? '').includes('*')) cloned.action.excludeWildcard = true;
    setRule(cloned);
    setSection('line');
    setHeadersText(headersToText(draft.action.headers));
    setStatusQuery('');
    setStatusDraft(statusLabel(draft.action.code ?? 200, draft.action.statusText));
    setItemDialogOpen(false);
    setEditingItem(null);
  }, [open, draft]);

  const filteredStatuses = useMemo(
    () => STATUS_CODES.filter((s) => !statusQuery || String(s.code).includes(statusQuery) || s.text.toLowerCase().includes(statusQuery.toLowerCase())),
    [statusQuery]
  );

  if (!open || !rule) return null;

  const actionType = rule.action.type;
  const title = ACTION_TITLES[actionType] ?? '重写规则';
  const isReplaceRequest = actionType === 1;
  const isReplaceResponse = actionType === 2;
  const isReplace = isReplaceRequest || isReplaceResponse;
  const isModify = actionType === 3 || actionType === 4;

  const lineEnabled = isReplaceRequest ? Boolean(rule.action.requestLineEnabled) : Boolean(rule.action.statusLineEnabled);
  const headersEnabled = Boolean(rule.action.headersEnabled);
  const bodyEnabled = Boolean(rule.action.bodyEnabled);
  const bodyText = rule.action.body?.payload ?? '';
  const urlHasWildcard = Boolean(rule.wildcard);
  const excludeHasWildcard = Boolean(rule.action.excludeWildcard);

  const patch = (fn: (r: RewriteRule) => void) => {
    setRule((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  };

  const setSectionEnabled = (value: boolean) =>
    patch((r) => {
      if (isReplaceRequest) r.action.requestLineEnabled = value;
      else r.action.statusLineEnabled = value;
    });

  const save = async () => {
    // 官方：URL 为必填；未填时关闭弹窗不落库
    if (!rule.url.trim()) return;
    const finalRule: RewriteRule = {
      ...rule,
      name: rule.name.trim() || '未命名',
      wildcard: urlHasWildcard,
      action: {
        ...rule.action,
        type: actionType,
        excludeWildcard: excludeHasWildcard,
        headers: textToHeaders(headersText),
        body: { type: 1, payload: bodyText },
      },
    };
    const cfg = await api.saveRewriteRule(finalRule);
    useAppStore.getState().setRewriteConfig(cfg);
    showToast(`${title}规则已保存并生效`);
  };

  const SectionTab: React.FC<{ id: Section; label: string; enabled: boolean }> = ({ id, label, enabled }) => (
    <ButtonBase
      type="button"
      onClick={() => setSection(id)}
      sx={[{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.375rem', px: '0.75rem', py: '0.375rem', fontSize: 'var(--fs-base)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, section === id ? { borderBottomWidth: '2px', borderBottomStyle: 'solid', borderColor: 'var(--warn-yellow)', fontWeight: 600, color: 'var(--text-primary)' } : { borderBottomWidth: '2px', borderBottomStyle: 'solid', borderColor: 'transparent', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }]}
    >
      {label}
      <Box component="span" sx={[{ height: '6px', width: '6px', borderRadius: '9999px' }, enabled ? { backgroundColor: '#4ade80' } : { backgroundColor: 'var(--text-muted)' }]} />
    </ButtonBase>
  );

  const EmptyActionPlaceholder: React.FC<{
    message: string;
    actionLabel: string;
    onAction: () => void;
    fullHeight?: boolean;
  }> = ({ message, actionLabel, onAction, fullHeight }) => (
    <Box sx={{ display: 'flex', ...(fullHeight ? { height: '100%' } : { flex: '1 1 0%' }), flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-muted)' }}>
      <SleepingClipboardIcon size={72} />
      <Box component="span" sx={{ fontSize: 'var(--fs-base)' }}>{message}</Box>
      <ButtonBase
        type="button"
        onClick={onAction}
        sx={{
          display: 'inline-flex',
          height: '30px',
          px: '15px',
          cursor: 'pointer',
          userSelect: 'none',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '9999px',
          backgroundColor: 'transparent',
          fontSize: 'var(--fs-base)',
          fontWeight: 500,
          lineHeight: 1,
          color: 'var(--accent)',
          transition: 'background-color 150ms',
          '&:hover': { backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)' },
          '&:active': { backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent)' },
        }}
      >
        {actionLabel}
      </ButtonBase>
    </Box>
  );

  const EnablePlaceholder: React.FC<{ onEnable: () => void }> = ({ onEnable }) => (
    <EmptyActionPlaceholder message="此项重写未启用" actionLabel="启用" onAction={onEnable} />
  );

  const addModifyItem = () => {
    setEditingItem(null);
    setItemDialogOpen(true);
  };

  const commitModifyItem = (item: RewriteModifyItem) => {
    patch((r) => {
      const list = r.action.modifies ?? [];
      const idx = list.findIndex((m) => m.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
      r.action.modifies = list;
    });
    setItemDialogOpen(false);
    setEditingItem(null);
  };

  const removeModifyItem = (id: string) =>
    patch((r) => {
      r.action.modifies = (r.action.modifies ?? []).filter((m) => m.id !== id);
    });

  const toggleModifyItem = (id: string, enabled: boolean) =>
    patch((r) => {
      const item = (r.action.modifies ?? []).find((m) => m.id === id);
      if (item) item.isEnabled = enabled;
    });

  const methodSelect = (
    <Select
      value={rule.method || '__any__'}
      onValueChange={(v) => {
        patch((r) => {
          r.method = v === '__any__' ? '' : v;
        });
      }}
    >
      <SelectTrigger solidCaret sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '100%', width: '85px', color: selectMethodColor(rule.method || 'ANY'), flexShrink: 0, borderRadius: 0, borderWidth: '0px', borderStyle: 'solid', backgroundColor: 'transparent', px: '0.5rem', fontSize: 'var(--fs-base)', '&:hover': { backgroundColor: 'var(--bg-hover)', borderColor: 'transparent' }, '&.Mui-focused': { borderColor: 'transparent' } }}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__any__" sx={{ color: 'var(--text-primary)' }}>ANY</SelectItem>
        {METHODS.filter((m) => m !== 'ANY').map((m) => (
          <SelectItem key={m} value={m} sx={{ color: selectMethodColor(m) }}>
            {m}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const wildcardHint = (enabled: boolean, onToggle: () => void) => (
    <ButtonBase
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        onToggle();
      }}
      sx={[
        {
          display: 'flex',
          height: 18,
          cursor: 'pointer',
          userSelect: 'none',
          alignItems: 'center',
          borderRadius: '9999px',
          padding: '0 7px',
          fontSize: 'var(--fs-sm)',
          lineHeight: 1,
          transition: 'background-color 150ms, color 150ms',
          '&:active': { filter: 'brightness(90%)' },
        },
        enabled
          ? {
              color: 'var(--warn-yellow)',
              '&:hover': { backgroundColor: 'color-mix(in srgb, var(--warn-yellow) 14%, transparent)' },
            }
          : { color: 'var(--text-muted)', '&:hover': { backgroundColor: 'var(--bg-hover)' } },
      ]}
    >
      通配符{enabled ? '已启用' : '已禁用'}
    </ButtonBase>
  );

  const wildcardTip = (enabled: boolean, onToggle?: () => void) => {
    const glyph = (
      <Box component="span" sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-lg)', lineHeight: 'on', letterSpacing: '-1px' }, enabled ? { color: 'var(--warn-yellow)' } : { color: 'var(--text-muted)' }]}>
        *?
      </Box>
    );
    if (!onToggle) {
      return <Box component="span" sx={{ pointerEvents: 'none', display: 'flex', height: '24px', width: '24px', flexShrink: 0, alignSelf: 'center', userSelect: 'none', alignItems: 'center', justifyContent: 'center' }}>{glyph}</Box>;
    }
    return (
      <ButtonBase
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onToggle();
        }}
        title={enabled ? '通配符已启用，点击禁用' : '通配符已禁用，点击启用'}
        sx={[
          {
            marginRight: '4px',
            display: 'flex',
            height: 24,
            width: 24,
            flexShrink: 0,
            alignSelf: 'center',
            cursor: 'pointer',
            userSelect: 'none',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '50%',
            transition: 'background-color 150ms',
            '&:active': { filter: 'brightness(90%)' },
          },
          enabled
            ? { '&:hover': { backgroundColor: 'color-mix(in srgb, var(--warn-yellow) 14%, transparent)' } }
            : { '&:hover': { backgroundColor: 'var(--bg-hover)' } },
        ]}
      >
        {glyph}
      </ButtonBase>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { void save(); close(); } }}>
      <DialogContent sx={[{ width: 'min(992px,94vw)' }, isModify ? { height: 'min(640px,88vh)' } : { height: 'min(662px,88vh)' }]}>
        <DialogHeader sx={{ justifyContent: 'center', borderBottom: 'none' }}>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '15px', px: '15px', pt: '13px' }}>
          <Box>
            <Box sx={{ mb: '4px', display: 'block', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>名称</Box>
            <Input value={rule.name} onChange={(e) => patch((r) => { r.name = e.target.value; })} placeholder="未命名" />
          </Box>

          <Box>
            <Box sx={{ mb: '4px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                URL <Box component="span" sx={{ color: '#f87171' }}>*</Box>
              </Box>
              {wildcardHint(urlHasWildcard, () => patch((r) => { r.wildcard = !r.wildcard; }))}
            </Box>
            <FieldRow>
              {methodSelect}
              <Box sx={{ width: '1px', flexShrink: 0, backgroundColor: 'var(--border-subtle)' }} />
              <HighlightedUrlInput
                value={rule.url}
                onChange={(e) => patch((r) => { r.url = e.target.value; if (r.url.includes('*')) r.wildcard = true; })}
                placeholder="https://example.com/*"
                trailing={wildcardTip(urlHasWildcard, () => patch((r) => { r.wildcard = !r.wildcard; }))}
              />
            </FieldRow>
          </Box>

          {actionType === 0 && (
            <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '15px', mx: '-15px', px: '15px' }}>
              <Box>
                <Box sx={{ mb: '4px', display: 'block', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                  重定向到 <Box component="span" sx={{ color: '#f87171' }}>*</Box>
                </Box>
                <FieldRow>
                  <HighlightedUrlInput
                    value={rule.action.redirectUrl ?? ''}
                    onChange={(e) => patch((r) => { r.action.redirectUrl = e.target.value; })}
                    placeholder="http://localhost:8080/*"
                  />
                </FieldRow>
              </Box>

              <Box>
                <Box sx={{ mb: '4px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>排除URL（可选）</Box>
                  {wildcardHint(excludeHasWildcard, () => patch((r) => { r.action.excludeWildcard = !r.action.excludeWildcard; }))}
                </Box>
                <FieldRow>
                  <HighlightedUrlInput
                    value={rule.action.excludeUrl ?? ''}
                    onChange={(e) => patch((r) => { r.action.excludeUrl = e.target.value; if (r.action.excludeUrl?.includes('*')) r.action.excludeWildcard = true; })}
                    placeholder="https://example.com/api/*"
                    trailing={wildcardTip(excludeHasWildcard, () => patch((r) => { r.action.excludeWildcard = !r.action.excludeWildcard; }))}
                  />
                </FieldRow>
              </Box>

              <Box>
                <Box sx={{ display: 'flex', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', ml: '-7.375px' }}>
                  <Checkbox
                    checked={Boolean(rule.action.preserveHost)}
                    onCheckedChange={(v) => patch((r) => { r.action.preserveHost = v === true; })}
                  />
                  <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }}>保留 Host 头部</Box>
                </Box>
                <Box component="p" sx={{ mt: '6px', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>HTTP请求头中的 `Host` 值将不会变化。</Box>
              </Box>
            </Scrollbar>
          )}

          {isReplace && (
            <>
              <Box sx={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                <SectionTab id="line" label={isReplaceRequest ? '请求行' : '响应行'} enabled={lineEnabled} />
                <SectionTab id="headers" label={isReplaceRequest ? '请求头' : '响应头'} enabled={headersEnabled} />
                <SectionTab id="body" label={isReplaceRequest ? '请求体' : '响应体'} enabled={bodyEnabled} />
              </Box>

              <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', overflow: 'hidden' }}>
                {section === 'line' &&
                  (lineEnabled ? (
                    <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.5rem' }}>
                      {isReplaceRequest ? (
                        <>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>方法</Box>
                            <Select
                              value={rule.action.method || 'GET'}
                              onValueChange={(v) => patch((r) => { r.action.method = v; })}
                            >
                              <SelectTrigger sx={{ height: '1.5rem', width: 'auto', gap: '0.25rem', borderWidth: '0px', borderStyle: 'solid', backgroundColor: 'transparent', px: '0px', fontSize: 'var(--fs-base)', '&:hover': { borderColor: 'transparent' }, '&.Mui-focused': { borderColor: 'transparent' } }}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {METHODS.filter((m) => m !== 'ANY').map((m) => (
                                  <SelectItem key={m} value={m}>
                                    {m}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Box sx={{ flex: '1 1 0%' }} />
                            <Button variant="ghost" size="icon-sm" title="移除请求行替换" onClick={() => setSectionEnabled(false)}>
                              <Trash2 size={ICON_SM} style={{ color: '#f87171' }} />
                            </Button>
                          </Box>
                          <Box sx={{ minHeight: 0, flex: '1 1 0%', overflow: 'hidden', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                            <CodeViewer
                              value={(rule.action.path ?? '') || '/'}
                              language="text"
                              readOnly={false}
                              themeMode={prefs.themeMode}
                              onChange={(next) => patch((r) => { r.action.path = next; })}
                            />
                          </Box>
                        </>
                      ) : (
                        <>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Box component="span" sx={{ width: '26px', flexShrink: 0, fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>状态</Box>
                            <TextInput
                              value={statusDraft}
                              onChange={(e) => {
                                const v = e.target.value;
                                setStatusDraft(v);
                                const m = v.match(/^\s*(\d{1,3})\b\s*(.*)$/);
                                patch((r) => {
                                  if (m) {
                                    const code = Number(m[1]);
                                    r.action.code = code;
                                    r.action.statusText = stripStatusPrefix(code, m[2]);
                                  } else {
                                    r.action.statusText = v.trim();
                                  }
                                });
                              }}
                              onBlur={() => setStatusDraft(statusLabel(rule.action.code ?? 200, rule.action.statusText))}
                              placeholder="200 OK"
                              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', minWidth: 0, flex: '1 1 0%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none', '&::placeholder': { color: 'var(--text-muted)' }, '&:focus': { borderColor: 'var(--accent)' } }}
                            />
                            <ButtonBase
                              type="button"
                              title="移除状态行替换"
                              onClick={() => setSectionEnabled(false)}
                              sx={{ display: 'flex', flexShrink: 0, cursor: 'pointer', alignItems: 'center', justifyContent: 'center', color: '#f87171', transition: 'opacity 150ms', '&:hover': { opacity: 0.7 } }}
                            >
                              <Trash2 size={ICON_SM} />
                            </ButtonBase>
                          </Box>
                          <Input
                            value={statusQuery}
                            onChange={(e) => setStatusQuery(e.target.value)}
                            placeholder="筛选状态码..."
                            sx={{ height: '1.75rem' }}
                          />
                          <Scrollbar scrollX={false} defer={false} sx={{ minHeight: 0, flex: '1 1 0%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                            {filteredStatuses.map((s) => (
                              <ButtonBase
                                key={s.code}
                                type="button"
                                onClick={() => {
                                  setStatusDraft(`${s.code} ${s.text}`);
                                  patch((r) => { r.action.code = s.code; r.action.statusText = s.text; });
                                }}
                                sx={[{ position: 'relative', display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', gap: '0.625rem', px: '0.625rem', py: '5px', textAlign: 'left', fontSize: 'var(--fs-base)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, (rule.action.code ?? 200) === s.code ? { backgroundColor: 'var(--bg-hover)', color: 'var(--warn-yellow)' } : { color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
                              >
                                <Box component="span"
                                  sx={[{ height: '11px', width: '11px', flexShrink: 0, borderRadius: '9999px', border: '1px solid var(--border-subtle)' }, (rule.action.code ?? 200) === s.code ? { borderWidth: '3.5px', borderStyle: 'solid', borderColor: 'var(--warn-yellow)' } : { borderColor: 'var(--text-muted)' }]}
                                />
                                <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '30px' }}>{s.code}</Box>
                                <Box component="span">{s.text}</Box>
                                {(rule.action.code ?? 200) === s.code && (
                                  <Box component="span" sx={{ position: 'absolute', right: '0px', top: '50%', height: '0.75rem', width: '2px', backgroundColor: 'var(--warn-yellow)', transform: 'translate(0px, -50%)' }} />
                                )}
                              </ButtonBase>
                            ))}
                          </Scrollbar>
                        </>
                      )}
                    </Box>
                  ) : (
                    <EnablePlaceholder onEnable={() => setSectionEnabled(true)} />
                  ))}

                {section === 'headers' &&
                  (headersEnabled ? (
                    <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.375rem' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Box component="span" sx={{ fontSize: 'var(--fs-base)', fontWeight: 600, color: 'var(--text-secondary)' }}>
                          {isReplaceRequest ? '请求头列表' : '响应头列表'}
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Button variant="ghost" size="icon-sm" title="排序" onClick={() => setHeadersText((t) => t.split('\n').sort().join('\n'))}>
                            <ArrowDownUp size={ICON_SM} style={{ color: 'var(--warn-yellow)' }} />
                          </Button>
                          <Button variant="ghost" size="icon-sm" title="清空" onClick={() => setHeadersText('')}>
                            <Trash2 size={ICON_SM} style={{ color: '#f87171' }} />
                          </Button>
                        </Box>
                      </Box>
                      <Box sx={{ minHeight: 0, flex: '1 1 0%', overflow: 'hidden', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                        <CodeViewer value={headersText} language="http" readOnly={false} themeMode={prefs.themeMode} onChange={setHeadersText} />
                      </Box>
                    </Box>
                  ) : (
                    <EnablePlaceholder onEnable={() => patch((r) => { r.action.headersEnabled = true; })} />
                  ))}

                {section === 'body' &&
                  (bodyEnabled ? (
                    <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.375rem' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                          <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>类型</Box>
                          <Select value="1" onValueChange={() => {}}>
                            <SelectTrigger sx={{ height: '1.5rem', width: 'auto', gap: '0.25rem', borderWidth: '0px', borderStyle: 'solid', backgroundColor: 'transparent', px: '0px', fontSize: 'var(--fs-base)', '&:hover': { borderColor: 'transparent' }, '&.Mui-focused': { borderColor: 'transparent' } }}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">文本</SelectItem>
                            </SelectContent>
                          </Select>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Button variant="ghost" size="icon-sm" title="格式化">
                            <Sparkles size={ICON_SM} style={{ color: 'var(--warn-yellow)' }} />
                          </Button>
                          <Button variant="ghost" size="icon-sm" title="排序">
                            <ArrowDownUp size={ICON_SM} />
                          </Button>
                          <Button variant="ghost" size="icon-sm" title="插入示例">
                            <Sparkles size={ICON_SM} />
                          </Button>
                          <Button variant="ghost" size="icon-sm" title="清空" onClick={() => patch((r) => { r.action.body = { type: 1, payload: '' }; })}>
                            <Trash2 size={ICON_SM} style={{ color: '#f87171' }} />
                          </Button>
                        </Box>
                      </Box>
                      <Box sx={{ minHeight: 0, flex: '1 1 0%', overflow: 'hidden', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                        <CodeViewer
                          value={bodyText}
                          language="text"
                          readOnly={false}
                          themeMode={prefs.themeMode}
                          onChange={(next) => patch((r) => { r.action.body = { type: 1, payload: next }; })}
                        />
                      </Box>
                    </Box>
                  ) : (
                    <EnablePlaceholder onEnable={() => patch((r) => { r.action.bodyEnabled = true; })} />
                  ))}
              </Box>
            </>
          )}

          {isModify && (
            <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column' }}>
              <Box sx={{ mb: '4px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Box component="span" sx={{ fontSize: 'var(--fs-base)', fontWeight: 600, color: 'var(--text-secondary)' }}>修改规则列表</Box>
                <Button variant="ghost" size="icon-sm" title="添加规则" onClick={addModifyItem}>
                  <Plus size={ICON_SM} />
                </Button>
              </Box>
              <Scrollbar scrollX={false} defer={false} sx={{ minHeight: 0, flex: '1 1 0%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                {(rule.action.modifies ?? []).length === 0 ? (
                  <EmptyActionPlaceholder message="未配置修改规则" actionLabel="新建" onAction={addModifyItem} fullHeight />
                ) : (
                  (rule.action.modifies ?? []).map((item) => (
                    <Box
                      key={item.id}
                      sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.625rem', py: '6px', ml: '-5px', '&:last-of-type': { borderBottomWidth: '0px', borderBottomStyle: 'solid' }, '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                    >
                      <Checkbox checked={item.isEnabled} onCheckedChange={(v) => toggleModifyItem(item.id, v === true)} />
                      <Box component="span" sx={{ flexShrink: 0, borderRadius: '3px', backgroundColor: 'var(--accent-soft)', px: '0.375rem', py: '1px', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}>
                        {modifyTypeLabel(item.type)}
                      </Box>
                      <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', minWidth: 0, flex: '1 1 0%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{modifySummary(item)}</Box>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="编辑"
                        sx={{ opacity: 0.0, '.group:hover &': { opacity: 1.0 } }}
                        onClick={() => {
                          setEditingItem(item);
                          setItemDialogOpen(true);
                        }}
                      >
                        <Pencil size={ICON_SM} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="删除"
                        sx={{ opacity: 0.0, '.group:hover &': { opacity: 1.0 } }}
                        onClick={() => removeModifyItem(item.id)}
                      >
                        <Trash2 size={ICON_SM} style={{ color: '#f87171' }} />
                      </Button>
                    </Box>
                  ))
                )}
              </Scrollbar>
            </Box>
          )}
        </Box>

      </DialogContent>

      <ModifyItemDialog
        open={itemDialogOpen}
        initial={editingItem}
        onClose={() => {
          setItemDialogOpen(false);
          setEditingItem(null);
        }}
        onDone={commitModifyItem}
      />
    </Dialog>
  );
};
