import { diffArrays, diffWordsWithSpace } from 'diff';
import type { HeaderEntry, TrafficRecord } from '../types/models';

export type CompareSide = 'request' | 'response';
export type ComparePart = 'all' | 'headers' | 'body';

export type DiffSpan = {
  type: 'equal' | 'remove' | 'add';
  text: string;
};

/**
 * Official-style row:
 * - equal: unchanged line
 * - remove / add: line only on one side
 * - modify: one row with interleaved word spans (red+green inline), like Reqable
 */
export type DiffLine = {
  type: 'equal' | 'remove' | 'add' | 'modify';
  text: string;
  spans?: DiffSpan[];
};

function normalizeHeaderKey(key: string, lowercase: boolean): string {
  return lowercase ? key.toLowerCase() : key;
}

function requestStartLine(rec: TrafficRecord): string {
  const path = rec.path || '/';
  const q = rec.rawQuery ? `?${rec.rawQuery}` : '';
  const proto = rec.protocol || 'HTTP/1.1';
  return `${(rec.method || 'GET').toUpperCase()} ${path}${q} ${proto}`;
}

function responseStartLine(rec: TrafficRecord): string {
  const proto = rec.protocol || 'HTTP/1.1';
  const code = rec.statusCode || 0;
  const text = rec.statusText || '';
  return `${proto} ${code}${text ? ` ${text}` : ''}`.trim();
}

function headerMap(
  headers: HeaderEntry[] | undefined,
  lowercase: boolean
): Map<string, string> {
  const map = new Map<string, string>();
  for (const h of headers ?? []) {
    if (h.disabled || !h.key) continue;
    map.set(normalizeHeaderKey(h.key, lowercase), h.value ?? '');
  }
  return map;
}

function orderedHeaderKeys(
  left: Map<string, string>,
  right: Map<string, string>,
  sort: boolean
): string[] {
  if (sort) {
    return Array.from(new Set([...left.keys(), ...right.keys()])).sort((a, b) =>
      a.localeCompare(b)
    );
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of left.keys()) {
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  for (const key of right.keys()) {
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

/** Interleaved word-level spans (remove + add + equal in diff order). */
export function inlineSpans(left: string, right: string): DiffSpan[] {
  return diffWordsWithSpace(left, right).map((part) => {
    if (part.added) return { type: 'add' as const, text: part.value };
    if (part.removed) return { type: 'remove' as const, text: part.value };
    return { type: 'equal' as const, text: part.value };
  });
}

function pushChangePair(out: DiffLine[], left: string, right: string) {
  if (left === right) {
    if (left) out.push({ type: 'equal', text: left });
    return;
  }
  if (!left && right) {
    out.push({ type: 'add', text: right });
    return;
  }
  if (left && !right) {
    out.push({ type: 'remove', text: left });
    return;
  }
  // Official: one row, inline red/green highlights on changed fragments only.
  out.push({
    type: 'modify',
    text: left,
    spans: inlineSpans(left, right),
  });
}

/** Line diff via `diff.diffArrays`; replacements become inline modify rows. */
export function diffLines(leftText: string, rightText: string): DiffLine[] {
  const a = leftText.length ? leftText.split('\n') : [];
  const b = rightText.length ? rightText.split('\n') : [];
  if (a.length === 0 && b.length === 0) return [];

  const changes = diffArrays(a, b);
  const out: DiffLine[] = [];

  for (let ci = 0; ci < changes.length; ci++) {
    const ch = changes[ci];
    if (!ch.added && !ch.removed) {
      for (const line of ch.value) out.push({ type: 'equal', text: line });
      continue;
    }
    if (ch.removed) {
      const next = changes[ci + 1];
      if (next?.added) {
        const removed = ch.value;
        const added = next.value;
        const n = Math.max(removed.length, added.length);
        for (let k = 0; k < n; k++) {
          pushChangePair(out, removed[k] ?? '', added[k] ?? '');
        }
        ci += 1;
      } else {
        for (const line of ch.value) out.push({ type: 'remove', text: line });
      }
      continue;
    }
    if (ch.added) {
      for (const line of ch.value) out.push({ type: 'add', text: line });
    }
  }
  return out;
}

function diffHeaders(
  leftHeaders: HeaderEntry[] | undefined,
  rightHeaders: HeaderEntry[] | undefined,
  opts: { sort: boolean; lowercase: boolean }
): DiffLine[] {
  const left = headerMap(leftHeaders, opts.lowercase);
  const right = headerMap(rightHeaders, opts.lowercase);
  const keys = orderedHeaderKeys(left, right, opts.sort);
  const out: DiffLine[] = [];
  for (const key of keys) {
    const lv = left.get(key);
    const rv = right.get(key);
    const leftLine = lv !== undefined ? `${key}: ${lv}` : '';
    const rightLine = rv !== undefined ? `${key}: ${rv}` : '';
    if (lv !== undefined && rv !== undefined) {
      pushChangePair(out, leftLine, rightLine);
    } else if (lv !== undefined) {
      out.push({ type: 'remove', text: leftLine });
    } else if (rv !== undefined) {
      out.push({ type: 'add', text: rightLine });
    }
  }
  return out;
}

/** Official-style HTTP compare (inline modify + line add/remove). */
export function diffHttpRecords(
  left: TrafficRecord | null | undefined,
  right: TrafficRecord | null | undefined,
  side: CompareSide,
  part: ComparePart,
  opts: { sortHeaders: boolean; lowercaseHeaders: boolean }
): DiffLine[] {
  const headerOpts = { sort: opts.sortHeaders, lowercase: opts.lowercaseHeaders };

  const bodyOf = (rec: TrafficRecord | null | undefined): string => {
    if (!rec) return '';
    if (side === 'request') return rec.reqIsBinary ? rec.reqBodyHex || rec.reqBodyText || '' : rec.reqBodyText || '';
    return rec.respIsBinary ? rec.respBodyHex || rec.respBodyText || '' : rec.respBodyText || '';
  };
  const leftBody = bodyOf(left);
  const rightBody = bodyOf(right);

  if (part === 'body') {
    return diffLines(leftBody, rightBody);
  }

  const leftStart = left
    ? side === 'request'
      ? requestStartLine(left)
      : responseStartLine(left)
    : '';
  const rightStart = right
    ? side === 'request'
      ? requestStartLine(right)
      : responseStartLine(right)
    : '';
  const leftHeaders = side === 'request' ? left?.reqHeaders : left?.respHeaders;
  const rightHeaders = side === 'request' ? right?.reqHeaders : right?.respHeaders;

  const out: DiffLine[] = [];
  pushChangePair(out, leftStart, rightStart);
  out.push(...diffHeaders(leftHeaders, rightHeaders, headerOpts));

  if (part === 'headers') return out;

  if (leftBody || rightBody) {
    out.push({ type: 'equal', text: '' });
    out.push(...diffLines(leftBody, rightBody));
  }
  return out;
}
