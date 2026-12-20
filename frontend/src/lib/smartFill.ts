import type { HeaderEntry } from '../types/models';

/** Common HTTP request header keys for autocomplete / 智能填充. */
export const COMMON_HEADER_KEYS = [
  'Accept',
  'Accept-Charset',
  'Accept-Encoding',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Connection',
  'Content-Length',
  'Content-Type',
  'Cookie',
  'Host',
  'If-Match',
  'If-Modified-Since',
  'If-None-Match',
  'Origin',
  'Pragma',
  'Referer',
  'User-Agent',
  'X-Requested-With',
  'X-Request-Id',
  'X-Forwarded-For',
  'X-Api-Key',
] as const;

export const COMMON_HEADER_DEFAULTS: Record<string, string> = {
  Accept: '*/*',
  'Accept-Encoding': 'gzip, deflate, br',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
  'User-Agent': 'Askable',
  'Content-Type': 'application/json',
  Pragma: 'no-cache',
};

export const COMMON_PARAM_KEYS = [
  'id',
  'page',
  'pageSize',
  'limit',
  'offset',
  'q',
  'query',
  'keyword',
  'sort',
  'order',
  'token',
  'api_key',
  'lang',
  'format',
] as const;

function hasKey(rows: HeaderEntry[], key: string): boolean {
  const lower = key.toLowerCase();
  return rows.some((r) => r.key.trim().toLowerCase() === lower);
}

/** Fill missing common headers (skips builtins that already exist). */
export function smartFillHeaders(rows: HeaderEntry[]): { next: HeaderEntry[]; added: number } {
  const fillKeys = ['Accept', 'Accept-Language', 'Accept-Encoding', 'Cache-Control', 'User-Agent'] as const;
  const next = [...rows];
  let added = 0;
  // Insert before trailing blank / builtins cluster: append before first internal or trailing empty.
  let insertAt = next.findIndex((r) => r.internal || (!r.key && !r.value));
  if (insertAt < 0) insertAt = next.length;

  for (const key of fillKeys) {
    if (hasKey(next, key)) continue;
    const row: HeaderEntry = { key, value: COMMON_HEADER_DEFAULTS[key] || '' };
    next.splice(insertAt, 0, row);
    insertAt += 1;
    added += 1;
  }
  return { next, added };
}

/** Fill common query param keys that are not present. */
export function smartFillParams(rows: HeaderEntry[]): { next: HeaderEntry[]; added: number } {
  const fillKeys = ['page', 'pageSize', 'q'] as const;
  const defaults: Record<string, string> = { page: '1', pageSize: '20', q: '' };
  const next = [...rows];
  let added = 0;
  let insertAt = next.findIndex((r) => !r.key && !r.value);
  if (insertAt < 0) insertAt = next.length;

  for (const key of fillKeys) {
    if (hasKey(next, key)) continue;
    next.splice(insertAt, 0, { key, value: defaults[key] ?? '' });
    insertAt += 1;
    added += 1;
  }
  return { next, added };
}

export function suggestKeys(kind: 'headers' | 'params', prefix: string): string[] {
  const pool = kind === 'headers' ? COMMON_HEADER_KEYS : COMMON_PARAM_KEYS;
  const p = prefix.trim().toLowerCase();
  if (!p) return [...pool].slice(0, 12);
  return pool.filter((k) => k.toLowerCase().includes(p)).slice(0, 12);
}
