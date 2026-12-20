import type { HeaderEntry } from '../types/models';

/** Merge collection rows under request rows; request wins on same key (case-insensitive). */
export function mergeHeaderRows(
  collectionRows: HeaderEntry[] | undefined,
  requestRows: HeaderEntry[] | undefined
): HeaderEntry[] {
  const req = (requestRows || []).filter((r) => String(r.key || '').trim());
  const reqKeys = new Set(req.map((r) => r.key.trim().toLowerCase()));
  const fromCollection = (collectionRows || []).filter((r) => {
    const key = String(r.key || '').trim();
    if (!key || r.disabled) return false;
    return !reqKeys.has(key.toLowerCase());
  });
  return [...fromCollection, ...req];
}

/** Concatenate collection then request scripts when both enabled. */
export function mergeScripts(
  collectionEnabled: boolean | undefined,
  collectionScript: string | undefined,
  requestEnabled: boolean | undefined,
  requestScript: string | undefined
): { enabled: boolean; script: string } {
  const parts: string[] = [];
  if (collectionEnabled && String(collectionScript || '').trim()) {
    parts.push(String(collectionScript).trim());
  }
  if (requestEnabled && String(requestScript || '').trim()) {
    parts.push(String(requestScript).trim());
  }
  if (parts.length === 0) return { enabled: false, script: '' };
  return { enabled: true, script: parts.join('\n\n') };
}
