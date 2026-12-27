import { ICON_MD, ICON_SM } from '../../designsystem/iconSizes';
import type { SxProps, Theme } from '@mui/material/styles';
import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Folder, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AskableGlyph, GLYPH, SleepingClipboardIcon } from '../atoms/AskableIcons';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  HttpMethodSelect,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Scrollbar,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UrlMatchField,
} from '../ui';
import { CodeViewer, type CodeViewerLanguage } from './CodeViewer';
import { ModifyItemDialog, modifyTypeLabel } from './ModifyItemDialog';
import type { HeaderEntry, RewriteBodyType, RewriteModifyItem, RewriteRule } from '../../types/models';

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

const HTML_VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function formatMarkup(markup: string, indentStr = '  '): string {
  const clean = markup.replace(/>\s+</g, '><').trim();
  const tokens = clean.replace(/(>)(<)(\/*)/g, '$1\n$2$3').split('\n');
  let pad = 0;
  return tokens
    .map((node) => {
      let delta = 0;
      if (/^<\/[\w:-]+/.test(node)) {
        pad = Math.max(0, pad - 1);
      } else {
        const openMatch = node.match(/^<([\w:-]+)(?:\s[^>]*)?>/);
        if (
          openMatch &&
          !/^<[\w:-]+[^>]*\/>/.test(node) &&
          !HTML_VOID_TAGS.has(openMatch[1].toLowerCase()) &&
          !/<\/[\w:-]+>$/.test(node)
        ) {
          delta = 1;
        }
      }
      const line = indentStr.repeat(pad) + node;
      pad += delta;
      return line;
    })
    .join('\n');
}

function transformBodyText(
  raw: string,
  mode: 'compress' | 'beautify'
): { ok: true; value: string } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: raw };
  try {
    const parsed = JSON.parse(raw);
    return {
      ok: true,
      value: mode === 'compress' ? JSON.stringify(parsed) : JSON.stringify(parsed, null, 2),
    };
  } catch {
    // Fall through to XML/HTML check
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return {
      ok: true,
      value: mode === 'compress' ? trimmed.replace(/>\s+</g, '><') : formatMarkup(trimmed),
    };
  }
  return {
    ok: false,
    error: mode === 'compress' ? '仅支持压缩 JSON 或 XML/HTML 内容' : '仅支持美化 JSON 或 XML/HTML 内容',
  };
}

function detectBodyLanguage(body: string, headersText: string): CodeViewerLanguage {
  const trimmed = body.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return 'json';
  }
  if (trimmed.startsWith('<')) {
    if (/^<(?:!doctype\s+html|html|head|body|div|span|p|a|ul|li|table|script|style)\b/i.test(trimmed)) {
      return 'html';
    }
    return 'xml';
  }
  const ctMatch = headersText.match(/^\s*content-type\s*:\s*([^\r\n;]+)/im);
  const ct = ctMatch?.[1]?.trim().toLowerCase() ?? '';
  if (ct.includes('json')) return 'json';
  if (ct.includes('html')) return 'html';
  if (ct.includes('xml')) return 'xml';
  if (ct.includes('javascript') || ct.includes('ecmascript')) return 'js';
  return 'text';
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const BODY_TOOL_BTN_SX: SxProps<Theme> = {
  display: 'inline-flex',
  width: 26,
  height: 26,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '9999px',
  color: 'var(--text-secondary)',
  transition: 'background-color 150ms, color 150ms',
  '&:hover': { backgroundColor: 'var(--bg-hover)' },
};

type Section = 'line' | 'headers' | 'body';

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
  const [bodyWrap, setBodyWrap] = useState(true);
  const [bodyTypeDraft, setBodyTypeDraft] = useState<RewriteBodyType>(1);
  const [textPayloadDraft, setTextPayloadDraft] = useState('');
  const [filePathDraft, setFilePathDraft] = useState('');
  const [fileDragging, setFileDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !draft) return;
    const cloned = structuredClone(draft);
    if (cloned.url.includes('*')) cloned.wildcard = true;
    if ((cloned.action.excludeUrl ?? '').includes('*')) cloned.action.excludeWildcard = true;
    const initialBodyType = (cloned.action.body?.type ?? 1) as RewriteBodyType;
    const initialPayload = cloned.action.body?.payload ?? '';
    setRule(cloned);
    setSection('line');
    setHeadersText(headersToText(draft.action.headers));
    setStatusQuery('');
    setStatusDraft(statusLabel(draft.action.code ?? 200, draft.action.statusText));
    setItemDialogOpen(false);
    setEditingItem(null);
    setBodyWrap(true);
    setBodyTypeDraft(initialBodyType);
    setTextPayloadDraft(initialBodyType === 2 ? '' : initialPayload);
    setFilePathDraft(initialBodyType === 2 ? initialPayload : '');
    setFileDragging(false);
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

  const payloadForBodyType = (t: RewriteBodyType) => (t === 0 ? '' : t === 2 ? filePathDraft : textPayloadDraft);

  const selectBodyType = (nextType: RewriteBodyType) => {
    setBodyTypeDraft(nextType);
    patch((r) => {
      r.action.body = { type: nextType, payload: payloadForBodyType(nextType) };
    });
  };

  const updateBodyText = (next: string) => {
    setTextPayloadDraft(next);
    patch((r) => {
      r.action.body = { type: 1, payload: next };
    });
  };

  const updateBodyFilePath = (nextPath: string) => {
    setFilePathDraft(nextPath);
    patch((r) => {
      r.action.body = { type: 2, payload: nextPath };
    });
  };

  const handlePickedBrowserFile = async (file: File) => {
    const nativePath = (file as File & { path?: string }).path;
    if (nativePath) {
      updateBodyFilePath(nativePath);
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const stagedPath = await api.stageRewriteBodyFile(file.name, arrayBufferToBase64(buf));
      if (stagedPath) updateBodyFilePath(stagedPath);
    } catch {
      showToast('读取文件失败', { variant: 'error' });
    }
  };

  const chooseBodyFile = async () => {
    const dir = filePathDraft ? filePathDraft.replace(/[\\/][^\\/]+$/, '') : '';
    const picked = await api.pickFile(dir);
    if (picked === null) {
      fileInputRef.current?.click();
      return;
    }
    if (picked) updateBodyFilePath(picked);
  };

  const applyBodyTransform = (mode: 'compress' | 'beautify') => {
    const res = transformBodyText(textPayloadDraft, mode);
    if (!res.ok) {
      showToast(res.error, { variant: 'error' });
      return;
    }
    if (res.value !== textPayloadDraft) {
      updateBodyText(res.value);
    }
  };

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
        body: { type: bodyTypeDraft, payload: payloadForBodyType(bodyTypeDraft) },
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

          <UrlMatchField
            value={rule.url}
            onChange={(url) =>
              patch((r) => {
                r.url = url;
              })
            }
            required
            showMethod
            method={rule.method || ''}
            onMethodChange={(method) =>
              patch((r) => {
                r.method = method;
              })
            }
            showWildcard
            wildcard={urlHasWildcard}
            onWildcardChange={(enabled) =>
              patch((r) => {
                r.wildcard = enabled;
              })
            }
            placeholder="https://example.com/*"
          />

          {actionType === 0 && (
            <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', flexDirection: 'column', gap: '15px', mx: '-15px', px: '15px' }}>
              <UrlMatchField
                value={rule.action.redirectUrl ?? ''}
                onChange={(url) =>
                  patch((r) => {
                    r.action.redirectUrl = url;
                  })
                }
                required
                label="重定向到"
                showWildcard={false}
                placeholder="http://localhost:8080/*"
              />

              <UrlMatchField
                value={rule.action.excludeUrl ?? ''}
                onChange={(url) =>
                  patch((r) => {
                    r.action.excludeUrl = url;
                  })
                }
                label="排除URL（可选）"
                showWildcard
                wildcard={excludeHasWildcard}
                onWildcardChange={(enabled) =>
                  patch((r) => {
                    r.action.excludeWildcard = enabled;
                  })
                }
                placeholder="https://example.com/api/*"
              />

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
                            <HttpMethodSelect
                              value={rule.action.method || 'GET'}
                              onValueChange={(v) => patch((r) => { r.action.method = v; })}
                              methods={METHODS.filter((m) => m !== 'ANY')}
                              triggerSx={{
                                height: '1.5rem',
                                width: 'auto',
                                gap: '0.25rem',
                                borderWidth: '0px',
                                borderStyle: 'solid',
                                backgroundColor: 'transparent',
                                px: '0px',
                                fontSize: 'var(--fs-base)',
                                '&:hover': { borderColor: 'transparent' },
                                '&.Mui-focused': { borderColor: 'transparent' },
                              }}
                            />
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
                                sx={[{ position: 'relative', display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', justifyContent: 'flex-start', gap: '0.625rem', px: '0.625rem', py: '5px', textAlign: 'left', fontSize: 'var(--fs-base)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, (rule.action.code ?? 200) === s.code ? { backgroundColor: 'var(--bg-hover)', color: 'var(--warn-yellow)' } : { color: 'var(--text-primary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }]}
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
                          <Select
                            value={String(bodyTypeDraft)}
                            onValueChange={(v) => selectBodyType(Number(v) as RewriteBodyType)}
                          >
                            <SelectTrigger sx={{ height: '1.5rem', width: 'auto', gap: '0.25rem', borderWidth: '0px', borderStyle: 'solid', backgroundColor: 'transparent', px: '0px', fontSize: 'var(--fs-base)', '&:hover': { borderColor: 'transparent' }, '&.Mui-focused': { borderColor: 'transparent' } }}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">文本</SelectItem>
                              <SelectItem value="2">文件</SelectItem>
                              <SelectItem value="0">无</SelectItem>
                            </SelectContent>
                          </Select>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          {bodyTypeDraft === 1 && (
                            <>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <ButtonBase
                                    type="button"
                                    aria-label="自动换行"
                                    onClick={() => setBodyWrap((v) => !v)}
                                    sx={[BODY_TOOL_BTN_SX, bodyWrap ? { color: 'var(--accent)' } : null]}
                                  >
                                    <AskableGlyph code={GLYPH.WORD_WRAP} size={ICON_MD} />
                                  </ButtonBase>
                                </TooltipTrigger>
                                <TooltipContent>自动换行</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <ButtonBase
                                    type="button"
                                    aria-label="压缩"
                                    onClick={() => applyBodyTransform('compress')}
                                    sx={BODY_TOOL_BTN_SX}
                                  >
                                    <AskableGlyph code={GLYPH.COMPRESS} size={ICON_MD} />
                                  </ButtonBase>
                                </TooltipTrigger>
                                <TooltipContent>压缩</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <ButtonBase
                                    type="button"
                                    aria-label="美化"
                                    onClick={() => applyBodyTransform('beautify')}
                                    sx={BODY_TOOL_BTN_SX}
                                  >
                                    <AskableGlyph code={GLYPH.REWRITE_MAGIC} size={ICON_MD} />
                                  </ButtonBase>
                                </TooltipTrigger>
                                <TooltipContent>美化</TooltipContent>
                              </Tooltip>
                            </>
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <ButtonBase
                                type="button"
                                aria-label="删除"
                                onClick={() => patch((r) => { r.action.bodyEnabled = false; })}
                                sx={[BODY_TOOL_BTN_SX, { color: '#f87171' }]}
                              >
                                <AskableGlyph code={GLYPH.TRASH} size={ICON_MD} />
                              </ButtonBase>
                            </TooltipTrigger>
                            <TooltipContent>删除</TooltipContent>
                          </Tooltip>
                        </Box>
                      </Box>

                      {bodyTypeDraft === 1 && (
                        <Box sx={{ minHeight: 0, flex: '1 1 0%', overflow: 'hidden', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }}>
                          <CodeViewer
                            value={textPayloadDraft}
                            language={detectBodyLanguage(textPayloadDraft, headersText)}
                            readOnly={false}
                            wrap={bodyWrap}
                            themeMode={prefs.themeMode}
                            onChange={updateBodyText}
                          />
                        </Box>
                      )}

                      {bodyTypeDraft === 2 && (
                        <Box
                          onClick={() => void chooseBodyFile()}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setFileDragging(true);
                          }}
                          onDragLeave={() => setFileDragging(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setFileDragging(false);
                            const file = e.dataTransfer.files?.[0];
                            if (file) void handlePickedBrowserFile(file);
                          }}
                          sx={{
                            position: 'relative',
                            minHeight: 0,
                            flex: '1 1 0%',
                            borderRadius: '6px',
                            border: `1.5px dashed ${fileDragging ? 'var(--accent)' : 'var(--border-strong)'}`,
                            backgroundColor: fileDragging ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.625rem',
                            px: '1rem',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            transition: 'border-color 150ms, background-color 150ms',
                            '&:hover': { borderColor: fileDragging ? 'var(--accent)' : 'var(--text-muted)' },
                          }}
                        >
                          <input
                            ref={fileInputRef}
                            type="file"
                            hidden
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handlePickedBrowserFile(file);
                              e.target.value = '';
                            }}
                          />
                          {filePathDraft.trim() ? (
                            <>
                              <Folder size={28} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
                              <Box sx={{ fontSize: 'var(--fs-base)', fontWeight: 500, color: 'var(--text-primary)', wordBreak: 'break-all', textAlign: 'center' }}>
                                {filePathDraft.split(/[\\/]/).pop() || filePathDraft}
                              </Box>
                              <Box sx={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)', wordBreak: 'break-all', textAlign: 'center' }}>
                                {filePathDraft}
                              </Box>
                              <Box sx={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
                                点击或拖拽文件以替换
                              </Box>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <ButtonBase
                                    type="button"
                                    aria-label="清空文件"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateBodyFilePath('');
                                    }}
                                    sx={[BODY_TOOL_BTN_SX, { position: 'absolute', top: '8px', right: '8px' }]}
                                  >
                                    <X size={ICON_SM} />
                                  </ButtonBase>
                                </TooltipTrigger>
                                <TooltipContent>清空</TooltipContent>
                              </Tooltip>
                            </>
                          ) : (
                            <>
                              <Folder size={28} strokeWidth={1.5} />
                              <Box sx={{ fontSize: 'var(--fs-lg)' }}>拖拽文件到此处</Box>
                            </>
                          )}
                        </Box>
                      )}

                      {bodyTypeDraft === 0 && (
                        <Box sx={{ display: 'flex', minHeight: 0, flex: '1 1 0%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 'var(--fs-base)' }}>
                          无任何数据
                        </Box>
                      )}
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
                      className="group"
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
