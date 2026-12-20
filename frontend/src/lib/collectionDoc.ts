import type { CollectionMeta, HeaderEntry, SavedRequest } from '../types/models';

export type CollectionDocInput = {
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
  requests: SavedRequest[];
};

function escapeCell(v: string): string {
  return String(v ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>');
}

function kvTable(rows: HeaderEntry[] | undefined, empty = '_无_'): string {
  const list = (rows || []).filter((r) => String(r.key || '').trim());
  if (!list.length) return empty;
  const lines = [
    '| 键 | 值 | 启用 |',
    '| --- | --- | --- |',
    ...list.map((r) => {
      const on = r.disabled ? '否' : '是';
      return `| ${escapeCell(r.key)} | ${escapeCell(r.value || '')} | ${on} |`;
    }),
  ];
  return lines.join('\n');
}

function authLabel(type?: string): string {
  switch (String(type || '').toLowerCase()) {
    case 'basic':
      return 'Basic Auth';
    case 'bearer':
      return 'Bearer Token';
    case 'apikey':
      return 'API Key';
    case 'digest':
      return 'Digest Auth';
    case 'inherit':
      return '继承集合';
    case 'none':
    case '':
      return '无';
    default:
      return String(type);
  }
}

function authSection(src: {
  authType?: string;
  authUser?: string;
  authPass?: string;
  authToken?: string;
  authKey?: string;
  authValue?: string;
  authApiKeyIn?: string;
}): string {
  const type = String(src.authType || 'none').toLowerCase();
  const lines = [`- **类型**: ${authLabel(type)}`];
  if (type === 'basic' || type === 'digest') {
    lines.push(`- **用户名**: \`${src.authUser || ''}\``);
    lines.push(`- **密码**: \`${src.authPass ? '******' : ''}\``);
  } else if (type === 'bearer') {
    lines.push(`- **Token**: \`${src.authToken || ''}\``);
  } else if (type === 'apikey') {
    lines.push(`- **Key**: \`${src.authKey || ''}\``);
    lines.push(`- **Value**: \`${src.authValue || ''}\``);
    lines.push(`- **添加到**: ${src.authApiKeyIn === 'query' ? '请求参数' : '请求头'}`);
  }
  return lines.join('\n');
}

function apiKindLabel(r: SavedRequest): string {
  if (r.apiKind === 'raw') return 'HTTP (Raw)';
  if (r.apiKind === 'websocket') return 'WebSocket';
  const m = (r.method || '').toUpperCase();
  if (m === 'WS' || (r.url || '').toLowerCase().startsWith('ws')) return 'WebSocket';
  return 'HTTP';
}

function fenceLang(bodyType?: string, body?: string): string {
  const t = String(bodyType || '').toLowerCase();
  if (t === 'json' || t.includes('json')) return 'json';
  if (t === 'xml' || t.includes('xml')) return 'xml';
  if (t === 'html') return 'html';
  if (t === 'raw') return 'http';
  const b = (body || '').trimStart();
  if (b.startsWith('{') || b.startsWith('[')) return 'json';
  if (b.startsWith('<')) return 'xml';
  return '';
}

function slugify(name: string, idx: number): string {
  const base = String(name || `api-${idx + 1}`)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'api'}-${idx + 1}`;
}

function renderApi(r: SavedRequest, idx: number): string {
  const kind = apiKindLabel(r);
  const method = (r.method || (kind === 'WebSocket' ? 'GET' : 'GET')).toUpperCase();
  const title = r.name || r.url || `API ${idx + 1}`;
  const anchor = slugify(title, idx);
  const parts: string[] = [];
  parts.push(`## ${title} {#${anchor}}`);
  parts.push('');
  parts.push(`- **类型**: ${kind}`);
  if (kind !== 'WebSocket') {
    parts.push(`- **方法**: \`${method}\``);
  }
  parts.push(`- **URL**: \`${r.url || ''}\``);
  parts.push('');

  if (r.docs?.trim()) {
    parts.push('### 文档');
    parts.push('');
    parts.push(r.docs.trim());
    parts.push('');
  }

  if (kind !== 'HTTP (Raw)') {
    parts.push('### 查询参数');
    parts.push('');
    parts.push(kvTable(r.params));
    parts.push('');
    parts.push('### 请求头');
    parts.push('');
    parts.push(kvTable(r.headers));
    parts.push('');
  }

  if (kind === 'HTTP (Raw)') {
    parts.push('### 报文');
    parts.push('');
    parts.push('```http');
    parts.push((r.body || '').replace(/\n+$/, ''));
    parts.push('```');
    parts.push('');
  } else if (kind === 'WebSocket') {
    if (r.body?.trim()) {
      parts.push('### 消息');
      parts.push('');
      parts.push('```');
      parts.push(r.body.replace(/\n+$/, ''));
      parts.push('```');
      parts.push('');
    }
    if (r.wsPingIntervalSec != null) {
      parts.push('### 设置');
      parts.push('');
      parts.push(`- **Ping 间隔**: ${r.wsPingIntervalSec}s`);
      parts.push('');
    }
  } else {
    const bt = r.bodyType || 'none';
    parts.push('### 请求体');
    parts.push('');
    parts.push(`- **类型**: \`${bt}\``);
    if (bt !== 'none' && (r.body || '').trim()) {
      const lang = fenceLang(bt, r.body);
      parts.push('');
      parts.push('```' + lang);
      parts.push(String(r.body || '').replace(/\n+$/, ''));
      parts.push('```');
    } else if (bt === 'file' && r.bodyFileName) {
      parts.push('');
      parts.push(`- **文件**: \`${r.bodyFileName}\`${r.bodyFileSize ? ` (${r.bodyFileSize} bytes)` : ''}`);
    }
    parts.push('');
  }

  if (r.authType && r.authType !== 'none') {
    parts.push('### 授权');
    parts.push('');
    parts.push(authSection(r));
    parts.push('');
  }

  if (r.scriptEnabled && r.script?.trim()) {
    parts.push('### 脚本');
    parts.push('');
    parts.push('```python');
    parts.push(r.script.replace(/\n+$/, ''));
    parts.push('```');
    parts.push('');
  }

  return parts.join('\n');
}

/** Build official-style full collection Markdown (overview + every API). */
export function buildCollectionMarkdown(input: CollectionDocInput): string {
  const name = String(input.name || 'collection').trim() || 'collection';
  const requests = input.requests || [];
  const lines: string[] = [];

  lines.push(`# ${name}`);
  lines.push('');
  if (input.overview?.trim()) {
    lines.push(input.overview.trim());
    lines.push('');
  }

  // Collection shared config
  const hasShared =
    (input.params || []).some((p) => p.key?.trim()) ||
    (input.headers || []).some((h) => h.key?.trim()) ||
    (input.scriptEnabled && input.script?.trim()) ||
    (input.authType && input.authType !== 'none' && input.authType !== 'inherit');

  if (hasShared) {
    lines.push('## 集合配置');
    lines.push('');
    if ((input.params || []).some((p) => p.key?.trim())) {
      lines.push('### 公共参数');
      lines.push('');
      lines.push(kvTable(input.params));
      lines.push('');
    }
    if ((input.headers || []).some((h) => h.key?.trim())) {
      lines.push('### 公共请求头');
      lines.push('');
      lines.push(kvTable(input.headers));
      lines.push('');
    }
    if (input.authType && input.authType !== 'none') {
      lines.push('### 公共授权');
      lines.push('');
      lines.push(authSection(input));
      lines.push('');
    }
    if (input.scriptEnabled && input.script?.trim()) {
      lines.push('### 公共脚本');
      lines.push('');
      lines.push('```python');
      lines.push(input.script.replace(/\n+$/, ''));
      lines.push('```');
      lines.push('');
    }
  }

  if (requests.length) {
    lines.push('## 目录');
    lines.push('');
    requests.forEach((r, i) => {
      const title = r.name || r.url || `API ${i + 1}`;
      const kind = apiKindLabel(r);
      const method = (r.method || 'GET').toUpperCase();
      const label = kind === 'WebSocket' ? title : `${method} ${title}`;
      lines.push(`${i + 1}. [${label}](#${slugify(title, i)})`);
    });
    lines.push('');
    requests.forEach((r, i) => {
      lines.push(renderApi(r, i));
      lines.push('');
    });
  } else {
    lines.push('_集合中暂无 API_');
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push(`*Generated by Askable*`);
  lines.push('');
  return lines.join('\n');
}

export function collectionMetaToDocInput(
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
  >,
  requests: SavedRequest[],
): CollectionDocInput {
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
    requests,
  };
}

/** Convert markdown to HTML for PDF (mirrors official Reqable html2pdf shell). */
export function collectionMarkdownToHtml(md: string): string {
  const fences: string[] = [];
  const inlines: string[] = [];
  let text = escapeHtml(md || '');
  text = text.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_m, lang: string, code: string) => {
    const token = `\u0000F${fences.length}\u0000`;
    const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
    fences.push(`<pre><code${cls}>${code}</code></pre>`);
    return token;
  });
  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const token = `\u0000C${inlines.length}\u0000`;
    inlines.push(`<code>${code}</code>`);
    return token;
  });
  text = text.replace(/^###### (.+)$/gm, '<h6>$1</h6>');
  text = text.replace(/^##### (.+)$/gm, '<h5>$1</h5>');
  text = text.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^## (.+?)(?:\s*\{#[^}]+\})?\s*$/gm, '<h2>$1</h2>');
  text = text.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  text = text.replace(/^\|(.+)\|$/gm, (row) => {
    const cells = row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) return '';
    return `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  });
  text = text.replace(/(?:<tr>[\s\S]*?<\/tr>\s*)+/g, (block) => {
    const rows = block.trim();
    if (!rows) return '';
    return `<table>${rows}</table>`;
  });
  text = text.replace(/^- (.+)$/gm, '<li>$1</li>');
  text = text.replace(/(?:<li>[\s\S]*?<\/li>\s*)+/g, (block) => `<ul>${block}</ul>`);
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const href = url.trim();
    if (!/^(https?:|mailto:|\/|#)/i.test(href)) return label;
    return `<a href="${href}">${label}</a>`;
  });
  text = text.replace(/^---$/gm, '<hr/>');
  text = text.replace(/\n{2,}/g, '</p><p>');
  text = `<p>${text}</p>`;
  text = text.replace(/\u0000C(\d+)\u0000/g, (_m, i: string) => inlines[Number(i)] || '');
  text = text.replace(/\u0000F(\d+)\u0000/g, (_m, i: string) => fences[Number(i)] || '');
  text = text.replace(/<p>\s*(<h[1-6]>)/g, '$1');
  text = text.replace(/(<\/h[1-6]>)\s*<\/p>/g, '$1');
  text = text.replace(/<p>\s*(<table>)/g, '$1');
  text = text.replace(/(<\/table>)\s*<\/p>/g, '$1');
  text = text.replace(/<p>\s*(<ul>)/g, '$1');
  text = text.replace(/(<\/ul>)\s*<\/p>/g, '$1');
  text = text.replace(/<p>\s*(<pre>)/g, '$1');
  text = text.replace(/(<\/pre>)\s*<\/p>/g, '$1');
  text = text.replace(/<p>\s*(<hr\/>)\s*<\/p>/g, '$1');
  text = text.replace(/<p>\s*<\/p>/g, '');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: #1f1f1f;
      padding: 24px;
      max-width: 900px;
      margin: 0 auto;
    }
    h1, h2, h3, h4 { margin-top: 1.4em; margin-bottom: 0.6em; }
    h1 { font-size: 1.8em; border-bottom: 1px solid #e5e5e5; padding-bottom: 0.3em; }
    h2 { font-size: 1.4em; border-bottom: 1px solid #eee; padding-bottom: 0.2em; }
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 0.8em 0;
    }
    th, td {
      border: 1px solid #d9d9d9;
      padding: 8px;
      text-align: left;
      vertical-align: top;
    }
    th { background-color: #f2f2f2; }
    code {
      background-color: #f4f4f4;
      padding: 2px 6px;
      border-radius: 4px;
      font-family: "SF Mono", Menlo, Consolas, monospace;
      font-size: 0.9em;
    }
    pre {
      background-color: #f4f4f4;
      padding: 12px;
      border-radius: 6px;
      overflow-x: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    pre code {
      background-color: transparent;
      padding: 0;
      font-size: 0.85em;
      white-space: inherit;
    }
    ul { padding-left: 1.4em; }
    hr { border: none; border-top: 1px solid #e5e5e5; margin: 2em 0; }
    a { color: #0b57d0; }
  </style>
</head>
<body>
${text}
</body>
</html>`;
}

function escapeHtml(src: string): string {
  return src
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
