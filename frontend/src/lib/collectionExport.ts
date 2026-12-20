import type { CollectionMeta, HeaderEntry, SavedRequest } from '../types/models';

export type CollectionExportSource = {
  name: string;
  overview?: string;
  params?: HeaderEntry[];
  headers?: HeaderEntry[];
  scriptEnabled?: boolean;
  script?: string;
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: string;
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
  requests: SavedRequest[];
};

/** Askable native collection export (JSON). Round-trippable with workspace shape. */
export type AskableCollectionFile = {
  format: 'askable-collection';
  version: 1;
  exportedAt: number;
  collection: {
    name: string;
    overview?: string;
    params?: HeaderEntry[];
    headers?: HeaderEntry[];
    scriptEnabled?: boolean;
    script?: string;
    authType?: string;
    authUser?: string;
    authPass?: string;
    authToken?: string;
    authKey?: string;
    authValue?: string;
    authApiKeyIn?: string;
    authDigestRealm?: string;
    authDigestAlgorithm?: string;
    authDigestQop?: string;
    authDigestNonce?: string;
    authDigestOpaque?: string;
  };
  requests: SavedRequest[];
};

function cleanHeaders(rows?: HeaderEntry[]): Array<{ key: string; value: string; disabled?: boolean }> {
  return (rows || [])
    .filter((h) => String(h.key || '').trim() && !h.internal)
    .map((h) => ({
      key: h.key,
      value: h.value || '',
      ...(h.disabled ? { disabled: true } : {}),
    }));
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildAskableCollectionJSON(src: CollectionExportSource): AskableCollectionFile {
  const name = String(src.name || 'collection').trim() || 'collection';
  return {
    format: 'askable-collection',
    version: 1,
    exportedAt: Date.now(),
    collection: {
      name,
      overview: src.overview,
      params: src.params,
      headers: src.headers,
      scriptEnabled: src.scriptEnabled,
      script: src.script,
      authType: src.authType,
      authUser: src.authUser,
      authPass: src.authPass,
      authToken: src.authToken,
      authKey: src.authKey,
      authValue: src.authValue,
      authApiKeyIn: src.authApiKeyIn,
      authDigestRealm: src.authDigestRealm,
      authDigestAlgorithm: src.authDigestAlgorithm,
      authDigestQop: src.authDigestQop,
      authDigestNonce: src.authDigestNonce,
      authDigestOpaque: src.authDigestOpaque,
    },
    requests: (src.requests || []).map((r) => ({
      ...r,
      folder: (r.folder || '').trim() || name,
    })),
  };
}

function parseUrlParts(raw: string): {
  raw: string;
  protocol?: string;
  host?: string[];
  port?: string;
  path?: string[];
  query?: Array<{ key: string; value: string; disabled?: boolean }>;
} {
  const url = String(raw || '').trim();
  if (!url) return { raw: '' };
  try {
    const u = new URL(url.includes('://') ? url : `https://${url}`);
    const path = u.pathname === '/' ? [''] : u.pathname.replace(/^\//, '').split('/');
    const query: Array<{ key: string; value: string }> = [];
    u.searchParams.forEach((value, key) => query.push({ key, value }));
    return {
      raw: url.includes('://') ? url : u.toString(),
      protocol: u.protocol.replace(':', ''),
      host: u.hostname.split('.'),
      port: u.port || undefined,
      path,
      query: query.length ? query : undefined,
    };
  } catch {
    return { raw: url };
  }
}

function postmanAuth(src: {
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: string;
  authDigestRealm?: string;
  authDigestAlgorithm?: string;
  authDigestQop?: string;
  authDigestNonce?: string;
  authDigestOpaque?: string;
}): Record<string, unknown> | undefined {
  const type = String(src.authType || 'none').toLowerCase();
  if (!type || type === 'none' || type === 'inherit') return undefined;
  if (type === 'bearer') {
    return {
      type: 'bearer',
      bearer: [{ key: 'token', value: src.authToken || '', type: 'string' }],
    };
  }
  if (type === 'basic') {
    return {
      type: 'basic',
      basic: [
        { key: 'username', value: src.authUser || '', type: 'string' },
        { key: 'password', value: src.authPass || '', type: 'string' },
      ],
    };
  }
  if (type === 'apikey') {
    return {
      type: 'apikey',
      apikey: [
        { key: 'key', value: src.authKey || '', type: 'string' },
        { key: 'value', value: src.authValue || '', type: 'string' },
        { key: 'in', value: src.authApiKeyIn === 'query' ? 'query' : 'header', type: 'string' },
      ],
    };
  }
  if (type === 'digest') {
    return {
      type: 'digest',
      digest: [
        { key: 'username', value: src.authUser || '', type: 'string' },
        { key: 'password', value: src.authPass || '', type: 'string' },
        { key: 'realm', value: src.authDigestRealm || '', type: 'string' },
        { key: 'algorithm', value: src.authDigestAlgorithm || '', type: 'string' },
        { key: 'qop', value: src.authDigestQop || '', type: 'string' },
        { key: 'nonce', value: src.authDigestNonce || '', type: 'string' },
        { key: 'opaque', value: src.authDigestOpaque || '', type: 'string' },
      ],
    };
  }
  return undefined;
}

function postmanBody(r: SavedRequest): Record<string, unknown> | undefined {
  const kind = r.apiKind || 'http';
  if (kind === 'websocket') return undefined;
  if (kind === 'raw') {
    const raw = r.body || '';
    if (!raw.trim()) return undefined;
    return { mode: 'raw', raw, options: { raw: { language: 'text' } } };
  }
  const bt = String(r.bodyType || 'none').toLowerCase();
  if (bt === 'none' || !(r.body || '').trim()) return undefined;
  if (bt === 'json' || bt.includes('json')) {
    return { mode: 'raw', raw: r.body || '', options: { raw: { language: 'json' } } };
  }
  if (bt === 'xml' || bt.includes('xml')) {
    return { mode: 'raw', raw: r.body || '', options: { raw: { language: 'xml' } } };
  }
  if (bt === 'form-urlencoded' || bt === 'urlencoded') {
    // Best-effort: keep as raw urlencoded text
    return {
      mode: 'urlencoded',
      urlencoded: String(r.body || '')
        .split('&')
        .filter(Boolean)
        .map((pair) => {
          const i = pair.indexOf('=');
          if (i < 0) return { key: decodeURIComponent(pair), value: '' };
          return {
            key: decodeURIComponent(pair.slice(0, i)),
            value: decodeURIComponent(pair.slice(i + 1)),
          };
        }),
    };
  }
  if (bt === 'form-data') {
    try {
      const parts = JSON.parse(r.body || '[]') as Array<Record<string, unknown>>;
      if (Array.isArray(parts)) {
        return {
          mode: 'formdata',
          formdata: parts
            .filter((p) => String(p.key || '').trim())
            .map((p) => ({
              key: String(p.key || ''),
              ...(p.type === 'file'
                ? { type: 'file', src: String(p.fileName || p.value || '') }
                : { type: 'text', value: String(p.value || '') }),
              ...(p.disabled ? { disabled: true } : {}),
            })),
        };
      }
    } catch {
      /* fall through */
    }
    return { mode: 'raw', raw: r.body || '', options: { raw: { language: 'text' } } };
  }
  return { mode: 'raw', raw: r.body || '', options: { raw: { language: 'text' } } };
}

function requestToPostmanItem(r: SavedRequest): Record<string, unknown> {
  const kind = r.apiKind || 'http';
  const name = r.name || r.url || 'Untitled';
  const method = (r.method || 'GET').toUpperCase();
  const urlParts = parseUrlParts(r.url || '');
  // Merge explicit params into URL query when raw URL has none / as extra entries
  const paramQuery = cleanHeaders(r.params).map((p) => ({
    key: p.key,
    value: p.value,
    ...(p.disabled ? { disabled: true } : {}),
  }));
  const query = [...(urlParts.query || []), ...paramQuery];
  const url =
    urlParts.raw || r.url
      ? {
          raw: urlParts.raw || r.url,
          ...(urlParts.protocol ? { protocol: urlParts.protocol } : {}),
          ...(urlParts.host ? { host: urlParts.host } : {}),
          ...(urlParts.port ? { port: urlParts.port } : {}),
          ...(urlParts.path ? { path: urlParts.path } : {}),
          ...(query.length ? { query } : {}),
        }
      : '';

  const descriptionParts: string[] = [];
  if (kind === 'websocket') descriptionParts.push('Askable API kind: WebSocket');
  if (kind === 'raw') descriptionParts.push('Askable API kind: HTTP (Raw)');
  if (r.docs?.trim()) descriptionParts.push(r.docs.trim());

  const request: Record<string, unknown> = {
    method: kind === 'websocket' ? 'GET' : method,
    header: cleanHeaders(r.headers),
    url,
  };
  const body = postmanBody(r);
  if (body) request.body = body;
  const auth = postmanAuth(r);
  if (auth) request.auth = auth;
  if (descriptionParts.length) request.description = descriptionParts.join('\n\n');

  return {
    name,
    id: r.id || newId(),
    request,
  };
}

/** Postman Collection v2.1 JSON (official Reqable also targets this schema). */
export function buildPostmanCollectionJSON(src: CollectionExportSource): Record<string, unknown> {
  const name = String(src.name || 'collection').trim() || 'collection';
  const info: Record<string, unknown> = {
    _postman_id: newId(),
    name,
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  };
  if (src.overview?.trim()) info.description = src.overview.trim();

  const root = String(src.name || 'collection').trim() || 'collection';
  const top: Record<string, unknown>[] = [];
  const folders = new Map<string, Record<string, unknown>[]>();
  for (const req of src.requests || []) {
    const item = requestToPostmanItem(req);
    const folder = String(req.folder || '').trim();
    const rel = folder.startsWith(`${root}/`) ? folder.slice(root.length + 1) : '';
    if (!rel) {
      top.push(item);
      continue;
    }
    const list = folders.get(rel) || [];
    list.push(item);
    folders.set(rel, list);
  }
  const nested = nestPostmanFolders(folders);
  const out: Record<string, unknown> = {
    info,
    item: [...nested, ...top],
  };

  const collAuth = postmanAuth(src);
  if (collAuth) out.auth = collAuth;

  const variables = cleanHeaders(src.params).map((p) => ({
    key: p.key,
    value: p.value,
    ...(p.disabled ? { disabled: true } : {}),
  }));
  if (variables.length) out.variable = variables;

  // Collection-level headers aren't first-class in Postman; put a note folder event if needed.
  // Keep headers on each request only; collection headers remain Askable-native.

  return out;
}

function nestPostmanFolders(folders: Map<string, Record<string, unknown>[]>): Record<string, unknown>[] {
  type Node = { name: string; item: Record<string, unknown>[]; children: Map<string, Node> };
  const root: Node = { name: '', item: [], children: new Map() };
  for (const [rel, items] of folders) {
    const parts = rel.split('/').filter(Boolean);
    let node = root;
    for (const part of parts) {
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, item: [], children: new Map() };
        node.children.set(part, child);
      }
      node = child;
    }
    node.item.push(...items);
  }
  const toItems = (node: Node): Record<string, unknown>[] => {
    const out: Record<string, unknown>[] = [];
    for (const child of node.children.values()) {
      out.push({ name: child.name, item: [...toItems(child), ...child.item] });
    }
    return out;
  };
  return toItems(root);
}

export function collectionExportSourceFromTab(
  meta: Pick<
    CollectionMeta,
    | 'name'
    | 'overview'
    | 'params'
    | 'headers'
    | 'scriptEnabled'
    | 'script'
    | 'authType'
    | 'authUser'
    | 'authPass'
    | 'authToken'
    | 'authKey'
    | 'authValue'
    | 'authApiKeyIn'
    | 'authDigestRealm'
    | 'authDigestAlgorithm'
    | 'authDigestQop'
    | 'authDigestNonce'
    | 'authDigestOpaque'
  > & { name: string },
  requests: SavedRequest[],
): CollectionExportSource {
  return {
    name: meta.name,
    overview: meta.overview,
    params: meta.params,
    headers: meta.headers,
    scriptEnabled: meta.scriptEnabled,
    script: meta.script,
    authType: meta.authType,
    authUser: meta.authUser,
    authPass: meta.authPass,
    authToken: meta.authToken,
    authKey: meta.authKey,
    authValue: meta.authValue,
    authApiKeyIn: meta.authApiKeyIn,
    authDigestRealm: meta.authDigestRealm,
    authDigestAlgorithm: meta.authDigestAlgorithm,
    authDigestQop: meta.authDigestQop,
    authDigestNonce: meta.authDigestNonce,
    authDigestOpaque: meta.authDigestOpaque,
    requests,
  };
}
