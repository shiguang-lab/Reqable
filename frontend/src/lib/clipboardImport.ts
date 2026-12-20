import { parseCurl } from './curl';
import { parseRawHttpMessage } from './rawHttp';
import type { HeaderEntry } from '../types/models';

export type ClipboardHttpImport = {
  kind: 'http';
  method: string;
  url: string;
  title: string;
  headers?: HeaderEntry[];
  body?: string;
  bodyType?: 'json' | 'text' | 'urlencoded' | 'raw' | 'xml' | 'yaml' | 'form-data' | 'none';
  /** Official cURL import lands on 请求体 when a body was parsed. */
  reqSubTab?: 'params' | 'body';
};

export type ClipboardRawImport = {
  kind: 'raw';
  method: string;
  url: string;
  title: string;
  body: string;
};

export type ClipboardWebSocketImport = {
  kind: 'websocket';
  url: string;
  title: string;
};

export type ClipboardImport =
  | { kind: 'empty' }
  | { kind: 'unrecognized' }
  | ClipboardHttpImport
  | ClipboardRawImport
  | ClipboardWebSocketImport;

const RAW_REQUEST_LINE = /^[A-Z][A-Z0-9-]*\s+\S+\s+HTTP\/\d(?:\.\d+)?$/i;

function titleFromUrl(url: string, fallback = '未命名'): string {
  const raw = String(url || '').trim();
  if (!raw) return fallback;
  const candidate = raw.includes('://') ? raw : `https://${raw}`;
  try {
    return new URL(candidate).host || fallback;
  } catch {
    const m = candidate.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
    return m?.[1]?.trim() || fallback;
  }
}

function hasValidAuthority(url: string): boolean {
  const m = url.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
  return Boolean(m?.[1]?.trim());
}

function isRawHttpRequest(text: string): boolean {
  const first = text.split(/\r?\n/, 1)[0]?.trim() || '';
  return RAW_REQUEST_LINE.test(first);
}

/** Official raw import: address bar is `http://{Host}{request-target}`. */
function rawRequestUrl(path: string, host: string): string {
  const target = path.trim();
  if (/^https?:\/\//i.test(target)) return target;
  if (!host) return '';
  const suffix = target.startsWith('/') ? target : `/${target}`;
  return `http://${host}${suffix}`;
}

/**
 * Decide which composer 「从剪贴板导入」 should open.
 * Empty clipboard still opens a blank HTTP tab. Anything that is not a
 * URL, cURL command, raw HTTP request, or WebSocket URL is ignored.
 */
export function classifyClipboardImport(input: string): ClipboardImport {
  const text = String(input || '').replace(/^\uFEFF/, '').trim();
  if (!text) return { kind: 'empty' };

  if (/^curl(?:\.exe)?\b/i.test(text)) {
    const parsed = parseCurl(text);
    if (!parsed) return { kind: 'unrecognized' };
    const body = parsed.body || '';
    return {
      kind: 'http',
      method: parsed.method || 'GET',
      url: parsed.url,
      title: titleFromUrl(parsed.url),
      headers: parsed.headers,
      body,
      bodyType: parsed.bodyType || (body ? 'text' : 'none'),
      reqSubTab: body ? 'body' : 'params',
    };
  }

  if (isRawHttpRequest(text)) {
    const parsed = parseRawHttpMessage(text);
    const host =
      parsed.headers.find((h) => h.key.toLowerCase() === 'host')?.value?.trim() || '';
    const url = rawRequestUrl(parsed.path, host);
    return {
      kind: 'raw',
      method: parsed.method || 'GET',
      url,
      title: titleFromUrl(url, host.split(':')[0] || '未命名'),
      body: text.replace(/\r\n/g, '\n'),
    };
  }

  if (/^wss?:\/\/\S+$/i.test(text) && hasValidAuthority(text)) {
    return { kind: 'websocket', url: text, title: titleFromUrl(text) };
  }

  if (/^https?:\/\/\S+$/i.test(text) && hasValidAuthority(text)) {
    return {
      kind: 'http',
      method: 'GET',
      url: text,
      title: titleFromUrl(text),
      reqSubTab: 'params',
    };
  }

  return { kind: 'unrecognized' };
}
