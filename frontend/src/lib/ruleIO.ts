/**
 * Askable-native import/export helpers (single item, array, or `{ rules: [...] }`).
 * Does not map official Reqable file schemas.
 */
import type {
  BreakpointRule,
  GatewayRule,
  MirrorRule,
  RewriteRule,
} from '../types/models';

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function collectRules(raw: unknown, itemHint: (obj: Record<string, unknown>) => boolean): unknown[] {
  if (Array.isArray(raw)) return raw;
  const obj = asRecord(raw);
  if (!obj) return [];
  if (Array.isArray(obj.rules)) return obj.rules;
  if (itemHint(obj)) return [obj];
  return [];
}

function stampIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const stamp = Date.now();
  return items.map((item, i) => ({ ...item, id: `${prefix}_${stamp}_${i}` }));
}

export function exportMirrorRule(rule: MirrorRule): MirrorRule {
  return {
    id: rule.id,
    name: rule.name || '未命名',
    folder: rule.folder || '',
    enabled: rule.enabled !== false,
    domain: rule.domain || '',
    target: rule.target || '',
    hostHeader: rule.hostHeader || 'preserve',
    sni: rule.sni || 'preserve',
    certCN: rule.certCN || 'preserve',
  };
}

export function parseMirrorImportPayload(raw: unknown): MirrorRule[] {
  const list = collectRules(
    raw,
    (o) => typeof o.domain === 'string' || typeof o.target === 'string' || typeof o.name === 'string'
  );
  const out: MirrorRule[] = [];
  for (const item of list) {
    const o = asRecord(item);
    if (!o) continue;
    const domain = String(o.domain || '').trim();
    const target = String(o.target || '').trim();
    if (!domain && !target && !o.name) continue;
    out.push({
      id: '',
      name: String(o.name || '').trim() || '未命名',
      folder: String(o.folder || ''),
      enabled: o.enabled !== false,
      domain,
      target,
      hostHeader:
        o.hostHeader === 'connect' || o.hostHeader === 'mirror' ? o.hostHeader : 'preserve',
      sni: o.sni === 'connect' || o.sni === 'mirror' ? o.sni : 'preserve',
      certCN: o.certCN === 'connect' || o.certCN === 'mirror' ? o.certCN : 'preserve',
    });
  }
  return stampIds(out, 'mr');
}

export function exportGatewayRule(rule: GatewayRule): GatewayRule {
  return {
    id: rule.id,
    name: rule.name || '未命名',
    folder: rule.folder || '',
    enabled: rule.enabled !== false,
    layer: rule.layer === 'L7' ? 'L7' : 'L4',
    action: rule.action,
    matchType: rule.matchType === 'ip' ? 'ip' : 'domain',
    entries: (rule.entries || []).map((e) => ({
      enabled: e.enabled !== false,
      host: e.host || '',
      port: e.port || '',
    })),
  };
}

export function parseGatewayImportPayload(raw: unknown): GatewayRule[] {
  const list = collectRules(
    raw,
    (o) => typeof o.action === 'string' || Array.isArray(o.entries) || typeof o.name === 'string'
  );
  const out: GatewayRule[] = [];
  for (const item of list) {
    const o = asRecord(item);
    if (!o) continue;
    const action = String(o.action || '');
    if (
      !['allow', 'bypass', 'block', 'block_in', 'suspend', 'suspend_in'].includes(action) &&
      !Array.isArray(o.entries)
    ) {
      continue;
    }
    const entries = Array.isArray(o.entries)
      ? o.entries
          .map((e) => asRecord(e))
          .filter(Boolean)
          .map((e) => ({
            enabled: e!.enabled !== false,
            host: String(e!.host || '').trim(),
            port: String(e!.port || '').trim(),
          }))
          .filter((e) => e.host)
      : [];
    out.push({
      id: '',
      name: String(o.name || '').trim() || '未命名',
      folder: String(o.folder || ''),
      enabled: o.enabled !== false,
      layer: o.layer === 'L7' ? 'L7' : 'L4',
      action: (['allow', 'bypass', 'block', 'block_in', 'suspend', 'suspend_in'].includes(action)
        ? action
        : 'block') as GatewayRule['action'],
      matchType: o.matchType === 'ip' ? 'ip' : 'domain',
      entries,
    });
  }
  return stampIds(out, 'gw');
}

export function exportBreakpointRule(rule: BreakpointRule): BreakpointRule {
  return {
    id: rule.id,
    name: rule.name || '未命名',
    folder: rule.folder || '',
    enabled: rule.enabled !== false,
    method: rule.method || '',
    url: rule.url || '',
    wildcard: Boolean(rule.wildcard),
    onRequest: rule.onRequest !== false,
    onResponse: rule.onResponse !== false,
  };
}

export function parseBreakpointImportPayload(raw: unknown): BreakpointRule[] {
  const list = collectRules(raw, (o) => typeof o.url === 'string' || typeof o.name === 'string');
  const out: BreakpointRule[] = [];
  for (const item of list) {
    const o = asRecord(item);
    if (!o) continue;
    const url = String(o.url || '').trim();
    if (!url && !o.name) continue;
    out.push({
      id: '',
      name: String(o.name || '').trim() || '未命名',
      folder: String(o.folder || ''),
      enabled: o.enabled !== false,
      method: String(o.method || ''),
      url,
      wildcard: Boolean(o.wildcard),
      onRequest: o.onRequest !== false,
      onResponse: o.onResponse !== false,
    });
  }
  return stampIds(out, 'bp');
}

export function exportRewriteRule(rule: RewriteRule): RewriteRule {
  return {
    id: rule.id,
    folderId: rule.folderId,
    name: rule.name || '未命名',
    isEnabled: rule.isEnabled !== false,
    order: rule.order ?? 0,
    method: rule.method || '',
    url: rule.url || '',
    wildcard: Boolean(rule.wildcard),
    action: rule.action,
  };
}

export function parseRewriteImportPayload(raw: unknown): RewriteRule[] {
  const list = collectRules(
    raw,
    (o) => typeof o.url === 'string' || o.action != null || typeof o.name === 'string'
  );
  const out: RewriteRule[] = [];
  const stamp = Date.now();
  let i = 0;
  for (const item of list) {
    const o = asRecord(item);
    if (!o) continue;
    if (o.url == null && o.action == null) continue;
    out.push({
      id: '',
      folderId: typeof o.folderId === 'string' ? o.folderId : undefined,
      name: String(o.name || '').trim() || '未命名',
      isEnabled: o.isEnabled !== false && o.enabled !== false,
      order: stamp + i,
      method: String(o.method || ''),
      url: String(o.url || ''),
      wildcard: Boolean(o.wildcard),
      action: (o.action || { type: 0 }) as unknown as RewriteRule['action'],
    });
    i += 1;
  }
  return stampIds(out, 'rw');
}
