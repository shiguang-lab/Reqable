import type { HeaderEntry } from '../types/models';

export type ParsedRawHttp = {
  method: string;
  path: string;
  version: string;
  headers: HeaderEntry[];
  body: string;
};

/** Parse a raw HTTP request message (start-line + headers + optional body). */
export function parseRawHttpMessage(raw: string): ParsedRawHttp {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const normalized = text.replace(/\r\n/g, '\n');
  const parts = normalized.split(/\n\n/);
  const head = parts[0] || '';
  const body = parts.slice(1).join('\n\n');
  const lines = head.split('\n');
  const start = (lines[0] || '').trim();
  const m = start.match(/^([A-Z]+)\s+(\S+)\s+(HTTP\/[\d.]+)?$/i);
  const method = (m?.[1] || 'GET').toUpperCase();
  const path = m?.[2] || '/';
  const version = m?.[3] || 'HTTP/1.1';
  const headers: HeaderEntry[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) headers.push({ key, value });
  }
  return { method, path, version, headers, body };
}

/** Build absolute URL from address-bar URL + raw request path. */
export function resolveRawRequestUrl(addressUrl: string, rawPath: string): string {
  const addr = String(addressUrl || '').trim();
  const path = String(rawPath || '/').trim() || '/';
  if (!addr) {
    return path.startsWith('http') ? path : `https://httpbin.org${path.startsWith('/') ? path : `/${path}`}`;
  }
  try {
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    const base = new URL(addr.includes('://') ? addr : `https://${addr}`);
    if (path.startsWith('/')) {
      base.pathname = path.split('?')[0] || '/';
      const q = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
      base.search = q ? `?${q}` : '';
      return base.toString();
    }
    return new URL(path, base).toString();
  } catch {
    return addr;
  }
}

export function buildDefaultRawMessage(method = 'GET', path = '/'): string {
  return `${method.toUpperCase()} ${path || '/'} HTTP/1.1\nUser-Agent: Askable/1.0\n`;
}

/** Serialize method/path/headers/body back into a raw HTTP request message. */
export function formatRawHttpMessage(input: {
  method: string;
  path: string;
  version?: string;
  headers?: HeaderEntry[];
  body?: string;
}): string {
  const method = (input.method || 'GET').toUpperCase();
  const path = input.path || '/';
  const version = input.version || 'HTTP/1.1';
  const lines = [`${method} ${path} ${version}`];
  for (const h of input.headers || []) {
    if (!String(h.key || '').trim() || h.disabled) continue;
    lines.push(`${h.key}: ${h.value || ''}`);
  }
  const body = input.body || '';
  return body ? `${lines.join('\n')}\n\n${body}` : `${lines.join('\n')}\n`;
}
