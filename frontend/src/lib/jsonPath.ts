/** JSONPath subset: $, .key, ['key'], [index], [*], ..key, and [?(@.key==value)]. */
export function queryJsonPath(input: unknown, path: string): unknown {
  const expr = path.trim();
  if (!expr || expr === '$') return input;
  const tokens = tokenize(expr);
  let current: unknown[] = [input];
  for (const token of tokens) {
    const next: unknown[] = [];
    for (const node of current) next.push(...applyToken(node, token));
    current = next;
  }
  if (current.length === 0) return undefined;
  if (current.length === 1 && !tokens.some((t) => t.kind === 'wildcard' || t.kind === 'descend' || t.kind === 'filter')) {
    return current[0];
  }
  return current;
}

type Token =
  | { kind: 'key'; key: string }
  | { kind: 'index'; index: number }
  | { kind: 'wildcard' }
  | { kind: 'descend'; key: string }
  | { kind: 'filter'; key: string; value: string };

function tokenize(path: string): Token[] {
  let src = path.trim();
  if (src.startsWith('$')) src = src.slice(1);
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('..', i)) {
      i += 2;
      const key = readIdent(src, i);
      if (!key) throw new Error('JSONPath 递归下降后缺少字段名');
      tokens.push({ kind: 'descend', key });
      i += key.length;
      continue;
    }
    if (src[i] === '.') {
      i += 1;
      const key = readIdent(src, i);
      if (!key) throw new Error('JSONPath 字段名为空');
      tokens.push({ kind: 'key', key });
      i += key.length;
      continue;
    }
    if (src[i] === '[') {
      const end = src.indexOf(']', i);
      if (end < 0) throw new Error('JSONPath 缺少 ]');
      const inner = src.slice(i + 1, end).trim();
      i = end + 1;
      if (inner === '*') {
        tokens.push({ kind: 'wildcard' });
        continue;
      }
      if (/^-?\d+$/.test(inner)) {
        tokens.push({ kind: 'index', index: Number(inner) });
        continue;
      }
      const quoted = inner.match(/^['"](.*)['"]$/);
      if (quoted) {
        tokens.push({ kind: 'key', key: quoted[1] });
        continue;
      }
      const filter = inner.match(/^\?\(@\.([A-Za-z0-9_]+)\s*==\s*(.+)\)$/);
      if (filter) {
        tokens.push({ kind: 'filter', key: filter[1], value: stripQuotes(filter[2].trim()) });
        continue;
      }
      throw new Error(`无法解析 JSONPath 片段 [${inner}]`);
    }
    throw new Error(`无法解析 JSONPath：${src.slice(i)}`);
  }
  return tokens;
}

function readIdent(src: string, start: number): string {
  const m = src.slice(start).match(/^[A-Za-z0-9_$-]+/);
  return m ? m[0] : '';
}

function stripQuotes(value: string): string {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function applyToken(node: unknown, token: Token): unknown[] {
  if (token.kind === 'descend') return descend(node, token.key);
  if (node == null || typeof node !== 'object') return [];
  if (token.kind === 'wildcard') {
    return Array.isArray(node) ? node : Object.values(node as Record<string, unknown>);
  }
  if (token.kind === 'index') {
    return Array.isArray(node) && token.index >= 0 && token.index < node.length ? [node[token.index]] : [];
  }
  if (token.kind === 'filter') {
    const rows = Array.isArray(node) ? node : [];
    return rows.filter((row) => row && typeof row === 'object' && String((row as Record<string, unknown>)[token.key]) === token.value);
  }
  if (Array.isArray(node)) return [];
  const value = (node as Record<string, unknown>)[token.key];
  return value === undefined ? [] : [value];
}

function descend(node: unknown, key: string): unknown[] {
  const out: unknown[] = [];
  const walk = (cur: unknown) => {
    if (!cur || typeof cur !== 'object') return;
    if (!Array.isArray(cur) && Object.prototype.hasOwnProperty.call(cur, key)) {
      out.push((cur as Record<string, unknown>)[key]);
    }
    const children = Array.isArray(cur) ? cur : Object.values(cur as Record<string, unknown>);
    for (const child of children) walk(child);
  };
  walk(node);
  return out;
}
