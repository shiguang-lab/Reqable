import type { HeaderEntry } from '../types/models';

/** Official builtin header keys (Askable-Id mirrors Reqable-Id). */
export const BUILTIN_HEADER_KEYS = [
  'Askable-Id',
  'Host',
  'User-Agent',
  'Connection',
  'Content-Length',
  'Content-Type',
  'Cookie',
  'Authorization',
] as const;

const BUILTIN_SET = new Set(BUILTIN_HEADER_KEYS.map((k) => k.toLowerCase()));

export function isBuiltinHeaderKey(key: string): boolean {
  return BUILTIN_SET.has(String(key || '').trim().toLowerCase());
}

/** Headers that stay checked / cannot be toggled off while body is present. */
export function isForceEnabledBuiltin(key: string): boolean {
  const k = key.toLowerCase();
  return k === 'content-length' || k === 'content-type';
}

export function defaultBuiltinHeaders(userAgent = 'Askable'): HeaderEntry[] {
  return [
    { key: 'Askable-Id', value: '', internal: true },
    { key: 'Host', value: '', internal: true },
    { key: 'User-Agent', value: userAgent, internal: true },
    { key: 'Connection', value: 'keep-alive', internal: true },
    { key: 'Content-Length', value: '', internal: true },
    { key: 'Content-Type', value: '', internal: true },
    { key: 'Cookie', value: '', internal: true },
    { key: 'Authorization', value: '', internal: true },
  ];
}

/** Ensure builtin rows exist (internal), keep user rows, trailing blank. */
export function ensureBuiltinHeaders(headers: HeaderEntry[] | undefined | null): HeaderEntry[] {
  const src = Array.isArray(headers) ? headers : [];
  const byKey = new Map<string, HeaderEntry>();
  const user: HeaderEntry[] = [];

  for (const h of src) {
    const key = String(h.key || '').trim();
    if (!key) continue;
    const lower = key.toLowerCase();
    if (BUILTIN_SET.has(lower) || h.internal) {
      const canon =
        BUILTIN_HEADER_KEYS.find((k) => k.toLowerCase() === lower) || key;
      byKey.set(lower, { ...h, key: canon, internal: true });
    } else {
      user.push({ ...h, internal: false });
    }
  }

  const builtins = defaultBuiltinHeaders().map((b) => {
    const existing = byKey.get(b.key.toLowerCase());
    return existing ? { ...b, ...existing, key: b.key, internal: true } : b;
  });

  const out = [...user, ...builtins];
  const needsTrailing =
    out.length === 0 || Boolean(out[out.length - 1]?.key) || Boolean(out[out.length - 1]?.value);
  if (needsTrailing) out.push({ key: '', value: '' });
  return out;
}

export function countRestHeaders(headers: HeaderEntry[]): number {
  return headers.filter((h) => String(h.key || '').trim()).length;
}

export function countHiddenBuiltins(headers: HeaderEntry[]): number {
  return headers.filter((h) => h.internal && String(h.key || '').trim()).length;
}

/** Table ↔ text mode for headers / params (`//` disables a line). */
export function headersToText(rows: HeaderEntry[]): string {
  return rows
    .filter((r) => String(r.key || '').trim())
    .map((r) => {
      const line = `${r.key}: ${r.value ?? ''}`;
      return r.disabled ? `// ${line}` : line;
    })
    .join('\n');
}

export function textToHeaders(text: string, opts?: { markBuiltin?: boolean }): HeaderEntry[] {
  const markBuiltin = opts?.markBuiltin !== false;
  const rows: HeaderEntry[] = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw;
    let disabled = false;
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('//')) {
      disabled = true;
      line = trimmed.slice(2).trim();
    }
    const idx = line.indexOf(':');
    const key = (idx >= 0 ? line.slice(0, idx) : line).trim();
    const value = idx >= 0 ? line.slice(idx + 1).trim() : '';
    if (!key) continue;
    rows.push({
      key,
      value,
      disabled,
      internal: markBuiltin && isBuiltinHeaderKey(key),
    });
  }
  return ensureBuiltinHeaders(rows);
}

export type FormDataPartType = 'text' | 'multiline' | 'file';

export interface FormDataPart {
  key: string;
  value: string;
  type: FormDataPartType;
  fileName?: string;
  disabled?: boolean;
}

export function emptyFormPart(): FormDataPart {
  return { key: '', value: '', type: 'text' };
}

export function parseFormParts(body: string): FormDataPart[] {
  const raw = String(body || '').trim();
  if (!raw) return [emptyFormPart()];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const parts = parsed.map((p) => ({
        key: String(p?.key ?? ''),
        value: String(p?.value ?? ''),
        type: (p?.type === 'file' || p?.type === 'multiline' ? p.type : 'text') as FormDataPartType,
        fileName: p?.fileName ? String(p.fileName) : undefined,
        disabled: Boolean(p?.disabled),
      }));
      return parts.length ? parts : [emptyFormPart()];
    }
  } catch {
    /* plain text fallback */
  }
  return [{ key: 'text', value: raw, type: 'multiline' }];
}

export function serializeFormParts(parts: FormDataPart[]): string {
  return JSON.stringify(
    parts.filter((p) => p.key.trim() || p.value || p.fileName),
    null,
    0,
  );
}

/** Build multipart body (binary as base64) + Content-Type with boundary. */
export async function buildMultipartBody(
  parts: FormDataPart[],
): Promise<{ bodyBase64: string; contentType: string }> {
  const boundary = `----AskableFormBoundary${Date.now().toString(36)}`;
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();
  const push = (s: string) => chunks.push(enc.encode(s));

  for (const p of parts) {
    if (p.disabled || !p.key.trim()) continue;
    push(`--${boundary}\r\n`);
    if (p.type === 'file' && p.fileName) {
      push(
        `Content-Disposition: form-data; name="${p.key}"; filename="${p.fileName}"\r\n` +
          `Content-Type: application/octet-stream\r\n\r\n`,
      );
      try {
        const bin = atob(p.value || '');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        chunks.push(bytes);
      } catch {
        push(p.value || '');
      }
      push('\r\n');
    } else {
      push(`Content-Disposition: form-data; name="${p.key}"\r\n\r\n`);
      push(p.value || '');
      push('\r\n');
    }
  }
  push(`--${boundary}--\r\n`);

  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.length;
  }
  let binary = '';
  for (let i = 0; i < merged.length; i++) binary += String.fromCharCode(merged[i]);
  return {
    bodyBase64: btoa(binary),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export function urlencodeRowsToBody(rows: HeaderEntry[]): string {
  return rows
    .filter((r) => !r.disabled && r.key.trim())
    .map((r) => {
      const k = encodeURIComponent(r.key);
      const v = r.value ?? '';
      return `${k}=${encodeURIComponent(v)}`;
    })
    .join('&');
}

export function bodyToUrlencodeRows(body: string): HeaderEntry[] {
  const raw = String(body || '').trim();
  if (!raw) return [{ key: '', value: '' }];
  if (raw.includes('=') && !raw.includes('\n')) {
    try {
      const params = new URLSearchParams(raw);
      const rows: HeaderEntry[] = [];
      params.forEach((value, key) => rows.push({ key, value }));
      if (rows.length) {
        rows.push({ key: '', value: '' });
        return rows;
      }
    } catch {
      /* fall through */
    }
  }
  return textToHeaders(raw.replace(/&/g, '\n').replace(/=/g, ': '), { markBuiltin: false });
}
