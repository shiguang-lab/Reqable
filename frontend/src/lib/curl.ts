import type { HeaderEntry } from '../types/models';
import { parseFormParts, serializeFormParts, type FormDataPart } from './restHeaders';

export type ParsedCurl = {
  method: string;
  url: string;
  headers: HeaderEntry[];
  body: string;
  bodyType?: 'json' | 'text' | 'urlencoded' | 'raw' | 'xml' | 'yaml' | 'form-data' | 'none';
};

/** Build a multi-line curl command from REST fields. */
export function buildCurlFromParts(
  method: string,
  url: string,
  headers: HeaderEntry[] | undefined,
  body?: string,
  bodyType?: string
): string {
  const m = (method || 'GET').toUpperCase();
  const lines = [`curl -X ${m} '${shellSingle(url || '')}'`];
  for (const h of headers || []) {
    if (!h.key?.trim() || h.disabled) continue;
    if (h.internal && !String(h.value || '').trim()) continue;
    lines.push(`  -H '${shellSingle(`${h.key}: ${h.value ?? ''}`)}'`);
  }
  if (bodyType === 'form-data' && body) {
    for (const part of parseFormParts(body)) {
      if (!part.key.trim() || part.disabled) continue;
      const value = part.type === 'file' ? `@${part.fileName || part.value || 'file'}` : part.value || '';
      lines.push(`  -F '${shellSingle(`${part.key}=${value}`)}'`);
    }
    return lines.join(' \\\n');
  }
  const skipBody = !body || bodyType === 'none' || bodyType === 'file';
  if (!skipBody) {
    lines.push(`  --data-raw '${shellSingle(body)}'`);
  }
  return lines.join(' \\\n');
}

const VALUE_ONLY_FLAGS = new Set([
  '-o', '--output',
  '-x', '--proxy',
  '--proxy-user', '-U',
  '-m', '--max-time',
  '--connect-timeout',
  '--resolve',
  '--connect-to',
  '--cacert', '--capath',
  '--cert', '--cert-type',
  '--key', '--key-type',
  '--interface',
  '--retry', '--retry-delay', '--retry-max-time',
  '-w', '--write-out',
  '-D', '--dump-header',
  '-c', '--cookie-jar',
  '--proto', '--proto-redir',
  '--max-redirs',
  '--limit-rate',
  '-T', '--upload-file',
]);

/**
 * Parse a curl command into REST editor fields.
 * Supports common -X/-H/-d/--data/--data-raw/--json/-b/-A/-e/-u/--url/-G forms,
 * line continuations, and single/double/ANSI-C ($'...') quoted tokens.
 */
export function parseCurl(input: string): ParsedCurl | null {
  const raw = String(input || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  if (!/^curl(?:\.exe)?\b/i.test(raw)) return null;

  const tokens = tokenize(raw);
  if (tokens.length === 0 || !/^curl(?:\.exe)?$/i.test(tokens[0])) return null;

  let method = '';
  let url = '';
  const headers: HeaderEntry[] = [];
  const dataParts: string[] = [];
  let userPass = '';
  let useGet = false;
  let usedUrlencode = false;
  let usedJsonFlag = false;
  const formParts: FormDataPart[] = [];
  let nextIs:
    | 'method'
    | 'header'
    | 'data'
    | 'data-urlencode'
    | 'json'
    | 'url'
    | 'user'
    | 'cookie'
    | 'user-agent'
    | 'referer'
    | 'form'
    | 'skip'
    | null = null;

  const pushHeaderLine = (hv: string) => {
    const idx = hv.indexOf(':');
    const key = (idx >= 0 ? hv.slice(0, idx) : hv).trim();
    const value = idx >= 0 ? hv.slice(idx + 1).trim() : '';
    if (key) headers.push({ key, value });
  };

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];

    if (nextIs) {
      if (nextIs === 'method') method = tok.toUpperCase();
      else if (nextIs === 'header') pushHeaderLine(tok);
      else if (nextIs === 'data') dataParts.push(tok);
      else if (nextIs === 'data-urlencode') {
        usedUrlencode = true;
        dataParts.push(tok);
      } else if (nextIs === 'json') {
        usedJsonFlag = true;
        dataParts.push(tok);
      } else if (nextIs === 'url') url = stripUrl(tok);
      else if (nextIs === 'user') userPass = tok;
      else if (nextIs === 'cookie') headers.push({ key: 'Cookie', value: tok });
      else if (nextIs === 'user-agent') headers.push({ key: 'User-Agent', value: tok });
      else if (nextIs === 'referer') headers.push({ key: 'Referer', value: tok });
      else if (nextIs === 'form') formParts.push(parseCurlFormPart(tok));
      nextIs = null;
      continue;
    }

    if (tok === '-X' || tok === '--request') {
      nextIs = 'method';
      continue;
    }
    if (tok.startsWith('--request=')) {
      method = tok.slice('--request='.length).toUpperCase();
      continue;
    }
    if (tok.startsWith('-X') && tok.length > 2) {
      method = tok.slice(2).toUpperCase();
      continue;
    }
    if (tok === '-H' || tok === '--header') {
      nextIs = 'header';
      continue;
    }
    if (tok.startsWith('--header=')) {
      pushHeaderLine(tok.slice('--header='.length));
      continue;
    }
    if (tok.startsWith('-H') && tok.length > 2) {
      pushHeaderLine(tok.slice(2));
      continue;
    }
    if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary' ||
      tok === '--data-ascii'
    ) {
      nextIs = 'data';
      continue;
    }
    if (tok === '--data-urlencode') {
      nextIs = 'data-urlencode';
      continue;
    }
    if (tok === '--json') {
      nextIs = 'json';
      continue;
    }
    if (
      tok.startsWith('--data=') ||
      tok.startsWith('--data-raw=') ||
      tok.startsWith('--data-binary=') ||
      tok.startsWith('--data-ascii=')
    ) {
      dataParts.push(tok.slice(tok.indexOf('=') + 1));
      continue;
    }
    if (tok.startsWith('--data-urlencode=')) {
      usedUrlencode = true;
      dataParts.push(tok.slice('--data-urlencode='.length));
      continue;
    }
    if (tok.startsWith('--json=')) {
      usedJsonFlag = true;
      dataParts.push(tok.slice('--json='.length));
      continue;
    }
    if (tok === '-F' || tok === '--form' || tok === '--form-string') {
      nextIs = 'form';
      continue;
    }
    if (tok.startsWith('--form=')) {
      formParts.push(parseCurlFormPart(tok.slice('--form='.length)));
      continue;
    }
    if (tok.startsWith('-F') && tok.length > 2) {
      formParts.push(parseCurlFormPart(tok.slice(2)));
      continue;
    }
    if (tok === '--url') {
      nextIs = 'url';
      continue;
    }
    if (tok.startsWith('--url=')) {
      url = stripUrl(tok.slice('--url='.length));
      continue;
    }
    if (tok === '-u' || tok === '--user') {
      nextIs = 'user';
      continue;
    }
    if (tok.startsWith('--user=')) {
      userPass = tok.slice('--user='.length);
      continue;
    }
    if (tok === '-b' || tok === '--cookie') {
      nextIs = 'cookie';
      continue;
    }
    if (tok.startsWith('--cookie=')) {
      headers.push({ key: 'Cookie', value: tok.slice('--cookie='.length) });
      continue;
    }
    if (tok === '-A' || tok === '--user-agent') {
      nextIs = 'user-agent';
      continue;
    }
    if (tok.startsWith('--user-agent=')) {
      headers.push({ key: 'User-Agent', value: tok.slice('--user-agent='.length) });
      continue;
    }
    if (tok === '-e' || tok === '--referer') {
      nextIs = 'referer';
      continue;
    }
    if (tok.startsWith('--referer=')) {
      headers.push({ key: 'Referer', value: tok.slice('--referer='.length) });
      continue;
    }
    if (tok === '-G' || tok === '--get') {
      useGet = true;
      continue;
    }
    if (tok === '-I' || tok === '--head') {
      method = 'HEAD';
      continue;
    }
    if (VALUE_ONLY_FLAGS.has(tok)) {
      nextIs = 'skip';
      continue;
    }
    if (tok.startsWith('-') && tok !== '-') continue;

    if (!url && looksLikeURL(tok)) {
      url = stripUrl(tok);
    }
  }

  if (userPass) {
    const hasAuth = headers.some((h) => /^authorization$/i.test(h.key));
    if (!hasAuth) {
      try {
        const encoded =
          typeof btoa === 'function'
            ? btoa(userPass)
            : Buffer.from(userPass, 'utf8').toString('base64');
        headers.push({ key: 'Authorization', value: `Basic ${encoded}` });
      } catch {
        /* ignore */
      }
    }
  }

  if (usedJsonFlag) {
    if (!headers.some((h) => /^content-type$/i.test(h.key))) {
      headers.push({ key: 'Content-Type', value: 'application/json' });
    }
    if (!headers.some((h) => /^accept$/i.test(h.key))) {
      headers.push({ key: 'Accept', value: 'application/json' });
    }
  }

  if (!url) return null;

  if (formParts.length > 0) {
    if (!url) return null;
    return {
      method: method || 'POST',
      url,
      headers,
      body: serializeFormParts(formParts),
      bodyType: 'form-data',
    };
  }

  let body = dataParts.join('&');
  if (useGet) {
    method = method || 'GET';
    if (body && method === 'GET') {
      const hashIdx = url.indexOf('#');
      const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
      const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
      const sep = base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?';
      url = `${base}${sep}${body}${hash}`;
      body = '';
    }
  }
  if (!method) method = body ? 'POST' : 'GET';

  let bodyType: ParsedCurl['bodyType'] = body ? 'text' : 'none';
  const ct = headers.find((h) => /^content-type$/i.test(h.key))?.value?.toLowerCase() || '';
  if (body) {
    if (usedJsonFlag || ct.includes('json') || looksLikeJSON(body)) bodyType = 'json';
    else if (ct.includes('application/x-www-form-urlencoded') || usedUrlencode) bodyType = 'urlencoded';
    else if (ct.includes('xml')) bodyType = 'xml';
    else if (ct.includes('yaml')) bodyType = 'yaml';
    else if (ct.includes('text/plain')) bodyType = 'text';
    else bodyType = 'raw';
  }

  return { method, url, headers, body, bodyType };
}

function parseCurlFormPart(raw: string): FormDataPart {
  const idx = raw.indexOf('=');
  const key = (idx >= 0 ? raw.slice(0, idx) : raw).trim();
  const value = idx >= 0 ? raw.slice(idx + 1) : '';
  if (value.startsWith('@')) {
    const fileName = value.slice(1);
    return { key, value: fileName, type: 'file', fileName };
  }
  return { key, value, type: 'text' };
}

function shellSingle(value: string): string {
  return String(value ?? '').replace(/'/g, `'\\''`);
}

function looksLikeURL(tok: string): boolean {
  const t = stripUrl(tok);
  return (
    /^https?:\/\//i.test(t) ||
    /^localhost(?::\d+)?(?:[/?#]|$)/i.test(t) ||
    /^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(t)
  );
}

function stripUrl(tok: string): string {
  let t = String(tok || '').trim();
  if (
    (t.startsWith("'") && t.endsWith("'")) ||
    (t.startsWith('"') && t.endsWith('"'))
  ) {
    t = t.slice(1, -1);
  }
  return t;
}

function looksLikeJSON(body: string): boolean {
  const t = body.trim();
  return (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'));
}

function decodeAnsiCChar(cmd: string, index: number): { ch: string; next: number } {
  const esc = cmd[index];
  switch (esc) {
    case 'n': return { ch: '\n', next: index };
    case 'r': return { ch: '\r', next: index };
    case 't': return { ch: '\t', next: index };
    case 'b': return { ch: '\b', next: index };
    case 'f': return { ch: '\f', next: index };
    case 'v': return { ch: '\v', next: index };
    case '\\': return { ch: '\\', next: index };
    case "'": return { ch: "'", next: index };
    case '"': return { ch: '"', next: index };
    case 'x': {
      const hex = cmd.slice(index + 1, index + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        return { ch: String.fromCharCode(parseInt(hex, 16)), next: index + 2 };
      }
      return { ch: 'x', next: index };
    }
    case 'u': {
      const hex = cmd.slice(index + 1, index + 5);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        return { ch: String.fromCharCode(parseInt(hex, 16)), next: index + 4 };
      }
      return { ch: 'u', next: index };
    }
    default:
      return { ch: esc, next: index };
  }
}

/** Tokenize a curl command respecting single, double, and ANSI-C ($'...') quotes. */
function tokenize(cmd: string): string[] {
  const out: string[] = [];
  let cur = '';
  let hasToken = false;
  let quote: "'" | '"' | 'ansi' | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (quote === 'ansi') {
        if (ch === '\\' && i + 1 < cmd.length) {
          const decoded = decodeAnsiCChar(cmd, i + 1);
          cur += decoded.ch;
          i = decoded.next;
          continue;
        }
        if (ch === "'") {
          quote = null;
          continue;
        }
        cur += ch;
        continue;
      }
      if (quote === '"' && ch === '\\' && i + 1 < cmd.length) {
        if (cmd[i + 1] === '\n') {
          i += 1;
          continue;
        }
        if (cmd[i + 1] === '\r' && cmd[i + 2] === '\n') {
          i += 2;
          continue;
        }
        cur += cmd[++i];
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      cur += ch;
      continue;
    }
    if ((ch === '\\' || ch === '^') && i + 1 < cmd.length) {
      if (cmd[i + 1] === '\n') {
        i += 1;
        continue;
      }
      if (cmd[i + 1] === '\r' && cmd[i + 2] === '\n') {
        i += 2;
        continue;
      }
    }
    if (ch === '$' && cmd[i + 1] === "'") {
      quote = 'ansi';
      hasToken = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken || cur) {
        out.push(cur);
        cur = '';
        hasToken = false;
      }
      continue;
    }
    if (ch === '\\' && i + 1 < cmd.length) {
      cur += cmd[++i];
      hasToken = true;
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (hasToken || cur) out.push(cur);
  return out;
}
