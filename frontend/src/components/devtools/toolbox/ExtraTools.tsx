import Box from '@mui/material/Box';
import React, { useMemo, useState } from 'react';
import { api } from '../../../services/api';
import { parseEntitlementError, useAppStore } from '../../../store/appStore';
import { Download, KeyRound, Lock, RefreshCw, Unlock } from 'lucide-react';
import { TextInput } from '../../ui/input';
import { Scrollbar } from '../../ui/scrollbar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import {
  byteLengthMeta,
  ClearButton,
  CopyButton,
  ErrorBanner,
  IconBtn,
  MonoEditor,
  PaneHeader,
  SampleButton,
  SegmentControl,
  SwapButton,
  ToggleChip,
  ToolBtn,
  ToolToolbar,
} from './ToolUI';

/* ============================ YAML ↔ JSON ============================ */

function jsonToYaml(val: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (val === null) return 'null';
  if (val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    if (val === '' || /[:#\n\r\t{}[\],&*!|>'"%@`]|^\s|\s$/.test(val) || /^(true|false|null|\d+(\.\d+)?)$/i.test(val)) {
      return JSON.stringify(val);
    }
    return val;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    return val
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const inner = jsonToYaml(item, indent + 1);
          const lines = inner.split('\n');
          return `${pad}- ${lines[0].trimStart()}\n${lines.slice(1).join('\n')}`.trimEnd();
        }
        return `${pad}- ${jsonToYaml(item, indent + 1)}`;
      })
      .join('\n');
  }
  const entries = Object.entries(val as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return entries
    .map(([k, v]) => {
      const safeKey = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(k) ? k : JSON.stringify(k);
      if (v !== null && typeof v === 'object' && (!Array.isArray(v) || v.length > 0) && (Array.isArray(v) || Object.keys(v as object).length > 0)) {
        return `${pad}${safeKey}:\n${jsonToYaml(v, indent + 1)}`;
      }
      return `${pad}${safeKey}: ${jsonToYaml(v, indent + 1)}`;
    })
    .join('\n');
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s);
      } catch {
        return s.slice(1, -1);
      }
    }
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }
  return s;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || line[i - 1] === ' ')) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
}

function simpleYamlToJson(yaml: string): unknown {
  const rawLines = yaml
    .split(/\r?\n/)
    .map((l) => stripYamlComment(l))
    .filter((l) => l.trim() !== '' && l.trim() !== '---' && l.trim() !== '...');

  if (rawLines.length === 0) return {};

  interface Frame {
    indent: number;
    container: Record<string, unknown> | unknown[];
  }
  const firstTrim = rawLines[0].trim();
  const root: Record<string, unknown> | unknown[] = firstTrim.startsWith('- ') || firstTrim === '-' ? [] : {};
  const stack: Frame[] = [{ indent: -1, container: root }];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const indent = line.search(/\S/);
    const trimmed = line.trim();

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].container;

    if (trimmed.startsWith('- ') || trimmed === '-') {
      if (!Array.isArray(parent)) throw new Error(`第 ${i + 1} 行: 列表项缩进不匹配`);
      const after = trimmed === '-' ? '' : trimmed.slice(2).trim();
      if (!after) {
        const nextLine = rawLines[i + 1];
        const nextTrim = nextLine?.trim() || '';
        const child: Record<string, unknown> | unknown[] = nextTrim.startsWith('- ') ? [] : {};
        parent.push(child);
        stack.push({ indent, container: child });
      } else {
        const colonIdx = after.indexOf(':');
        if (colonIdx > 0 && (after[colonIdx + 1] === ' ' || colonIdx === after.length - 1)) {
          const obj: Record<string, unknown> = {};
          const k = after.slice(0, colonIdx).trim().replace(/^['"]|['"]$/g, '');
          const v = after.slice(colonIdx + 1).trim();
          if (v === '') {
            const nextLine = rawLines[i + 1];
            const nextTrim = nextLine?.trim() || '';
            const child: Record<string, unknown> | unknown[] = nextTrim.startsWith('- ') ? [] : {};
            obj[k] = child;
            parent.push(obj);
            stack.push({ indent, container: obj });
            stack.push({ indent: indent + 2, container: child });
          } else {
            obj[k] = parseYamlScalar(v);
            parent.push(obj);
            stack.push({ indent, container: obj });
          }
        } else {
          parent.push(parseYamlScalar(after));
        }
      }
    } else {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) throw new Error(`第 ${i + 1} 行: 无法解析键值对 "${trimmed}"`);
      const k = trimmed.slice(0, colonIdx).trim().replace(/^['"]|['"]$/g, '');
      const v = trimmed.slice(colonIdx + 1).trim();
      if (Array.isArray(parent)) throw new Error(`第 ${i + 1} 行: 数组内意外的键值对`);
      if (v === '') {
        const nextLine = rawLines[i + 1];
        const nextIndent = nextLine ? nextLine.search(/\S/) : -1;
        if (nextIndent > indent) {
          const nextTrim = nextLine.trim();
          const child: Record<string, unknown> | unknown[] = nextTrim.startsWith('- ') || nextTrim === '-' ? [] : {};
          parent[k] = child;
          stack.push({ indent, container: child });
        } else {
          parent[k] = null;
        }
      } else {
        parent[k] = parseYamlScalar(v);
      }
    }
  }
  return root;
}

export const YamlJsonTool: React.FC = () => {
  const [mode, setMode] = useState<'yaml2json' | 'json2yaml'>('yaml2json');
  const [indent, setIndent] = useState<'2' | '4'>('2');
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input.trim()) return { output: '', error: '' };
    try {
      if (mode === 'yaml2json') {
        const obj = simpleYamlToJson(input);
        return { output: JSON.stringify(obj, null, Number(indent)), error: '' };
      }
      const obj = JSON.parse(input);
      return { output: jsonToYaml(obj, 0), error: '' };
    } catch (e: unknown) {
      return { output: '', error: e instanceof Error ? e.message : String(e) };
    }
  }, [input, mode, indent]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'yaml2json' | 'json2yaml')}
          options={[
            { value: 'yaml2json', label: 'YAML → JSON' },
            { value: 'json2yaml', label: 'JSON → YAML' },
          ]}
        />
        {mode === 'yaml2json' && (
          <Select value={indent} onValueChange={(v) => setIndent(v as '2' | '4')}>
            <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '120px', fontSize: 'var(--fs-lg)' }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2">2 空格缩进</SelectItem>
              <SelectItem value="4">4 空格缩进</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() =>
            setInput(
              mode === 'yaml2json'
                ? 'server:\n  host: 127.0.0.1\n  port: 9000\n  tls: true\nroutes:\n  - path: /api/v1\n    methods:\n      - GET\n      - POST'
                : '{\n  "server": {\n    "host": "127.0.0.1",\n    "port": 9000,\n    "tls": true\n  },\n  "routes": [\n    {\n      "path": "/api/v1",\n      "methods": ["GET", "POST"]\n    }\n  ]\n}'
            )
          }
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'yaml2json' ? 'json2yaml' : 'yaml2json'));
          }}
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title={mode === 'yaml2json' ? 'YAML 输入' : 'JSON 输入'} meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入内容..." />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.45rem' }}>
          <PaneHeader title={mode === 'yaml2json' ? 'JSON 输出' : 'YAML 输出'} meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制" />} />
          {error && <ErrorBanner error={error} />}
          <MonoEditor value={output} readOnly placeholder="转换结果..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 密码生成 ============================ */

export const PasswordTool: React.FC = () => {
  const [length, setLength] = useState('16');
  const [count, setCount] = useState('5');
  const [upper, setUpper] = useState(true);
  const [lower, setLower] = useState(true);
  const [digits, setDigits] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [noAmbiguous, setNoAmbiguous] = useState(false);
  const [seed, setSeed] = useState(0);

  const { list, strengthLabel, strengthColor } = useMemo(() => {
    void seed;
    let pool = '';
    if (upper) pool += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    if (lower) pool += 'abcdefghijklmnopqrstuvwxyz';
    if (digits) pool += '0123456789';
    if (symbols) pool += '!@#$%^&*()-_=+[]{}|;:,.<>?';
    if (noAmbiguous) pool = pool.replace(/[0O1lI]/g, '');
    if (!pool) pool = 'abcdefghijklmnopqrstuvwxyz';

    const len = Math.max(4, Math.min(128, Number(length) || 16));
    const n = Math.max(1, Math.min(30, Number(count) || 5));
    const items: string[] = [];
    for (let i = 0; i < n; i++) {
      const buf = new Uint32Array(len);
      crypto.getRandomValues(buf);
      items.push(Array.from(buf, (x) => pool[x % pool.length]).join(''));
    }
    const entropy = Math.round(len * Math.log2(pool.length));
    const label = entropy >= 80 ? `极强 (${entropy} bits)` : entropy >= 56 ? `强 (${entropy} bits)` : `一般 (${entropy} bits)`;
    const color = entropy >= 80 ? '#4ade80' : entropy >= 56 ? 'var(--accent)' : '#f87171';
    return { list: items, strengthLabel: label, strengthColor: color };
  }, [length, count, upper, lower, digits, symbols, noAmbiguous, seed]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={length} onValueChange={setLength}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '110px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['8', '12', '16', '24', '32', '64'].map((l) => (
              <SelectItem key={l} value={l}>{l} 位</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={count} onValueChange={setCount}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '100px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['1', '5', '10', '20'].map((c) => (
              <SelectItem key={c} value={c}>{c} 条</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToggleChip checked={upper} onChange={setUpper} label="A-Z" />
        <ToggleChip checked={lower} onChange={setLower} label="a-z" />
        <ToggleChip checked={digits} onChange={setDigits} label="0-9" />
        <ToggleChip checked={symbols} onChange={setSymbols} label="!@#$" />
        <ToggleChip checked={noAmbiguous} onChange={setNoAmbiguous} label="排除 0O1lI" />
        <Box sx={{ flex: '1 1 0%' }} />
        <IconBtn onClick={() => setSeed((s) => s + 1)} title="重新生成">
          <RefreshCw size={16} />
        </IconBtn>
        <CopyButton text={list.join('\n')} label="复制全部" />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, p: '0.875rem', gap: '0.5rem' }}>
        <PaneHeader title="生成结果" meta={strengthLabel} right={<Box component="span" sx={{ fontSize: 'var(--fs-sm)', color: strengthColor }}>{strengthLabel}</Box>} />
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {list.map((pwd, idx) => (
              <Box
                key={idx}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  px: '0.75rem',
                  py: '0.55rem',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-panel-alt)',
                }}
              >
                <Box sx={{ flex: '1 1 0%', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                  {pwd}
                </Box>
                <CopyButton text={pwd} label="复制" />
              </Box>
            ))}
          </Box>
        </Scrollbar>
      </Box>
    </Box>
  );
};

/* ============================ RSA 密钥对 ============================ */

function arrayBufferToPem(buf: ArrayBuffer, label: string): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = btoa(bin).replace(/(.{64})/g, '$1\n');
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----`;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export const RsaPemTool: React.FC = () => {
  const [bits, setBits] = useState<'2048' | '4096'>('2048');
  const [publicPem, setPublicPem] = useState('');
  const [privatePem, setPrivatePem] = useState('');
  const [plain, setPlain] = useState('Hello Askable RSA-OAEP');
  const [cipher, setCipher] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const generateKeys = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.toolboxGenerateRSA(Number(bits));
      if (res.error) {
        if (parseEntitlementError(res.error)) {
          useAppStore.getState().showToast(res.error);
          return;
        }
        setError(res.error);
        return;
      }
      const marker = '-----BEGIN PRIVATE KEY-----';
      const idx = res.output.indexOf(marker);
      if (idx < 0) {
        setError('密钥生成结果无效');
        return;
      }
      setPublicPem(res.output.slice(0, idx).trim());
      setPrivatePem(res.output.slice(idx).trim());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const encrypt = async () => {
    setError('');
    try {
      const res = await api.toolboxRSACrypt('encrypt', publicPem, plain);
      if (res.error) {
        if (parseEntitlementError(res.error)) {
          useAppStore.getState().showToast(res.error);
          return;
        }
        setError(`加密失败: ${res.error}`);
        return;
      }
      setCipher(res.output);
    } catch (e: unknown) {
      setError(`加密失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const decrypt = async () => {
    setError('');
    try {
      const res = await api.toolboxRSACrypt('decrypt', privatePem, cipher);
      if (res.error) {
        if (parseEntitlementError(res.error)) {
          useAppStore.getState().showToast(res.error);
          return;
        }
        setError(`解密失败: ${res.error}`);
        return;
      }
      setPlain(res.output);
    } catch (e: unknown) {
      setError(`解密失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={bits} onValueChange={(v) => setBits(v as '2048' | '4096')}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '120px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2048">2048 bits</SelectItem>
            <SelectItem value="4096">4096 bits</SelectItem>
          </SelectContent>
        </Select>
        <ToolBtn primary onClick={() => void generateKeys()} disabled={busy}>
          <KeyRound size={15} />
          <span>{busy ? '生成中...' : '生成 RSA 密钥对'}</span>
        </ToolBtn>
        <ToolBtn onClick={() => void encrypt()} disabled={!publicPem || !plain}>
          <Lock size={15} />
          <span>公钥加密</span>
        </ToolBtn>
        <ToolBtn onClick={() => void decrypt()} disabled={!privatePem || !cipher}>
          <Unlock size={15} />
          <span>私钥解密</span>
        </ToolBtn>
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.625rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="公钥 (SPKI PEM)" right={<CopyButton text={publicPem} label="复制公钥" />} />
            <MonoEditor value={publicPem} onChange={setPublicPem} placeholder="点击上方「生成 RSA 密钥对」或粘贴公钥..." minHeight="100px" />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="私钥 (PKCS8 PEM)" right={<CopyButton text={privatePem} label="复制私钥" />} />
            <MonoEditor value={privatePem} onChange={setPrivatePem} placeholder="点击上方「生成 RSA 密钥对」或粘贴私钥..." minHeight="100px" />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', flex: '0 0 34%', minHeight: '90px', gap: '0.625rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="明文" right={<CopyButton text={plain} label="复制明文" />} />
            <MonoEditor value={plain} onChange={setPlain} minHeight="70px" />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="RSA-OAEP 密文 (Base64)" right={<CopyButton text={cipher} label="复制密文" />} />
            <MonoEditor value={cipher} onChange={setCipher} minHeight="70px" />
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ SQL 格式化 ============================ */

const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'JOIN',
  'ON', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION ALL', 'UNION',
  'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'ALTER TABLE', 'AND', 'OR',
];

function formatSql(sql: string, upperCase: boolean, minify: boolean): string {
  const collapsed = sql.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  let out = collapsed;
  for (const kw of SQL_KEYWORDS) {
    const re = new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'gi');
    out = out.replace(re, upperCase ? kw : kw.toLowerCase());
  }
  if (minify) return out;

  const breakKeywords = [
    'SELECT', 'FROM', 'WHERE', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'JOIN',
    'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION ALL', 'UNION',
    'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM',
  ];
  for (const kw of breakKeywords) {
    const re = new RegExp(`\\s+(${kw})\\b`, 'gi');
    out = out.replace(re, (_, m) => `\n${upperCase ? m.toUpperCase() : m.toLowerCase()}`);
  }
  out = out.replace(/\b(AND|OR)\b/gi, (_, m) => `\n  ${upperCase ? m.toUpperCase() : m.toLowerCase()}`);
  out = out.replace(/,\s*/g, ',\n  ');
  return out.trim();
}

export const SqlFormatTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [upper, setUpper] = useState(true);
  const [minify, setMinify] = useState(false);

  const output = useMemo(() => formatSql(input, upper, minify), [input, upper, minify]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <ToggleChip checked={upper} onChange={setUpper} label="关键字大写" />
        <ToggleChip checked={minify} onChange={setMinify} label="压缩 Minify" />
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() =>
            setInput(
              'select u.id, u.name, u.email, count(o.id) as order_count from users u left join orders o on u.id = o.user_id where u.status = 1 and o.created_at >= "2026-01-01" group by u.id, u.name, u.email order by order_count desc limit 20'
            )
          }
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="SQL 输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="粘贴 SQL 语句..." />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="格式化结果" meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制 SQL" />} />
          <MonoEditor value={output} readOnly placeholder="格式化后的 SQL..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ Markdown 预览 ============================ */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeMarkdownHref(raw: string): string {
  const unescaped = raw
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
  if (/^(https?:|mailto:|#|\/(?!\/))/i.test(unescaped)) {
    return escapeHtml(unescaped);
  }
  return '#';
}

function renderMarkdownHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];

  const inline = (txt: string) =>
    escapeHtml(txt)
      .replace(/`([^`]+)`/g, '<code style="background:rgba(255,255,255,0.08);padding:1px 5px;border-radius:3px;font-family:var(--font-mono)">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, href) => {
        const safe = safeMarkdownHref(String(href));
        return `<a href="${safe}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:underline">${label}</a>`;
      });

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        out.push(`<pre style="background:var(--bg-input);padding:10px 12px;border-radius:6px;overflow:auto;font-family:var(--font-mono)"><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      const sz = ['1.4rem', '1.2rem', '1.05rem', '0.95rem'][h[1].length - 1];
      out.push(`<h${h[1].length} style="font-size:${sz};font-weight:600;margin:10px 0 6px">${inline(h[2])}</h${h[1].length}>`);
    } else if (line.startsWith('> ')) {
      out.push(`<blockquote style="border-left:3px solid var(--accent);padding-left:10px;color:var(--text-secondary);margin:6px 0">${inline(line.slice(2))}</blockquote>`);
    } else if (/^[-*]\s+/.test(line)) {
      out.push(`<div style="padding-left:14px;margin:3px 0">• ${inline(line.replace(/^[-*]\s+/, ''))}</div>`);
    } else if (line.trim() === '---') {
      out.push('<hr style="border-top:1px solid var(--border-subtle);margin:10px 0" />');
    } else if (line.trim() === '') {
      out.push('<div style="height:8px"></div>');
    } else {
      out.push(`<p style="margin:4px 0;line-height:1.6">${inline(line)}</p>`);
    }
  }
  return out.join('\n');
}

export const MarkdownTool: React.FC = () => {
  const [input, setInput] = useState('# Askable API 调试文档\n\n支持 **粗体**、*斜体*、`行内代码` 与代码块：\n\n```json\n{\n  "status": "ok"\n}\n```\n\n- 抓包分析\n- REST 请求\n- 独立工具窗口');
  const html = useMemo(() => renderMarkdownHtml(input), [input]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>{byteLengthMeta(input)}</Box>
        <Box sx={{ flex: '1 1 0%' }} />
        <CopyButton text={html} label="复制 HTML" />
        <ToolBtn
          onClick={() => {
            const doc = `<!doctype html><html><head><meta charset="utf-8"><title>Markdown</title></head><body>${html}</body></html>`;
            const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'markdown.html';
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          <Download size={12} />
          <span>导出 HTML</span>
        </ToolBtn>
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="Markdown 源码" />
          <MonoEditor value={input} onChange={setInput} placeholder="输入 Markdown..." />
        </Box>
        <Box
          sx={{
            flex: '1 1 0%',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-panel-alt)',
            overflow: 'hidden',
          }}
        >
          <Box sx={{ px: '0.75rem', py: '0.45rem', borderBottom: '1px solid var(--border-subtle)', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            实时预览
          </Box>
          <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.875rem' }}>
            <Box
              sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </Scrollbar>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 文本转换与统计 ============================ */

function splitWords(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export const TextCaseTool: React.FC = () => {
  const [input, setInput] = useState('askable_toolbox_demo');
  const [mode, setMode] = useState<'camel' | 'pascal' | 'snake' | 'kebab' | 'const' | 'dedup' | 'sort'>('camel');

  const output = useMemo(() => {
    if (!input) return '';
    if (mode === 'dedup') {
      return Array.from(new Set(input.split(/\r?\n/))).join('\n');
    }
    if (mode === 'sort') {
      return input.split(/\r?\n/).sort((a, b) => a.localeCompare(b)).join('\n');
    }
    return input
      .split(/\r?\n/)
      .map((line) => {
        const words = splitWords(line);
        if (words.length === 0) return '';
        switch (mode) {
          case 'camel':
            return words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
          case 'pascal':
            return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
          case 'snake':
            return words.map((w) => w.toLowerCase()).join('_');
          case 'kebab':
            return words.map((w) => w.toLowerCase()).join('-');
          case 'const':
            return words.map((w) => w.toUpperCase()).join('_');
        }
      })
      .join('\n');
  }, [input, mode]);

  const lines = input ? input.split(/\r?\n/).length : 0;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '170px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="camel">camelCase (小驼峰)</SelectItem>
            <SelectItem value="pascal">PascalCase (大驼峰)</SelectItem>
            <SelectItem value="snake">snake_case (下划线)</SelectItem>
            <SelectItem value="kebab">kebab-case (短横线)</SelectItem>
            <SelectItem value="const">CONSTANT_CASE</SelectItem>
            <SelectItem value="dedup">按行去重</SelectItem>
            <SelectItem value="sort">按行排序 A-Z</SelectItem>
          </SelectContent>
        </Select>
        <TextInput
          value={`${lines} 行 · ${byteLengthMeta(input)}`}
          readOnly
          sx={{
            height: '38px',
            width: '220px',
            px: '0.625rem',
            borderRadius: '0.375rem',
            backgroundColor: 'transparent',
            fontFamily: 'var(--font-mono)',
            fontSize: 'var(--fs-base)',
            color: 'var(--text-muted)',
          }}
        />
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => setInput('user_first_name\nApiResponseCode\nhttp-proxy-port\nuser_first_name')} />
        <SwapButton disabled={!output} onClick={() => setInput(output)} />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="输入文本" />
          <MonoEditor value={input} onChange={setInput} placeholder="输入变量名或多行文本..." />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="转换结果" right={<CopyButton text={output} label="复制结果" />} />
          <MonoEditor value={output} readOnly placeholder="转换结果..." />
        </Box>
      </Box>
    </Box>
  );
};
