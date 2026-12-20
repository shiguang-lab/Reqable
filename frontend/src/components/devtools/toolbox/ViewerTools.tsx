import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useMemo, useRef, useState } from 'react';
import { Download, Upload, CheckCircle2, XCircle } from 'lucide-react';
import { queryJsonPath } from '../../../lib/jsonPath';
import { diffLines, diffWords } from 'diff';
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
  ToolSearchInput,
  ToolToolbar,
} from './ToolUI';

/* ============================ JSON ============================ */

function sortJsonKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortJsonKeys);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortJsonKeys((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

export const JsonTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState<'2' | '4' | 'tab'>('2');
  const [sortKeys, setSortKeys] = useState(false);
  const [minify, setMinify] = useState(false);
  const [pathQuery, setPathQuery] = useState('');

  const { output, error, valid, stats } = useMemo(() => {
    if (!input.trim()) return { output: '', error: '', valid: null as boolean | null, stats: '' };
    try {
      let parsed = JSON.parse(input);
      if (sortKeys) parsed = sortJsonKeys(parsed);
      const target = pathQuery.trim() ? queryJsonPath(parsed, pathQuery) : parsed;
      const space = minify ? undefined : indent === 'tab' ? '\t' : Number(indent);
      const formatted = target === undefined ? 'undefined' : JSON.stringify(target, null, space);
      const typeLabel = Array.isArray(parsed) ? `Array(${parsed.length})` : typeof parsed === 'object' && parsed !== null ? `Object(${Object.keys(parsed).length} keys)` : typeof parsed;
      return {
        output: formatted,
        error: '',
        valid: true,
        stats: `${typeLabel} · ${byteLengthMeta(formatted)}`,
      };
    } catch (e: unknown) {
      return {
        output: '',
        error: e instanceof Error ? e.message : String(e),
        valid: false,
        stats: '',
      };
    }
  }, [input, indent, sortKeys, minify, pathQuery]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={indent} onValueChange={(v) => { setMinify(false); setIndent(v as '2' | '4' | 'tab'); }}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '110px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2">2 空格缩进</SelectItem>
            <SelectItem value="4">4 空格缩进</SelectItem>
            <SelectItem value="tab">Tab 缩进</SelectItem>
          </SelectContent>
        </Select>
        <ToggleChip checked={minify} onChange={setMinify} label="压缩 Minify" />
        <ToggleChip checked={sortKeys} onChange={setSortKeys} label="Key 排序" />
        <ToolSearchInput
          value={pathQuery}
          onChange={setPathQuery}
          width="230px"
          placeholder="JSONPath 如 $.data.items[*].id"
        />
        {valid === true && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#4ade80', fontSize: 'var(--fs-lg)' }}>
            <CheckCircle2 size={13} /> 合法 JSON
          </Box>
        )}
        {valid === false && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#f87171', fontSize: 'var(--fs-lg)' }}>
            <XCircle size={13} /> 语法错误
          </Box>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() =>
            setInput('{"code":200,"message":"ok","data":{"user":{"name":"Askable","roles":["proxy","rest"]},"items":[{"id":1,"active":true}]}}')
          }
        />
        <ToolBtn onClick={() => output && setInput(output)} disabled={!output}>
          <span>回填格式化</span>
        </ToolBtn>
        <ClearButton onClick={() => { setInput(''); setPathQuery(''); }} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="JSON 输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="粘贴 JSON 字符串..." />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.45rem' }}>
          <PaneHeader title="格式化 / 提取结果" meta={stats} right={<CopyButton text={output} label="复制结果" />} />
          {error && <ErrorBanner error={error} />}
          <MonoEditor value={output} readOnly placeholder="格式化后的 JSON..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ XML ============================ */

function formatXml(xml: string, indentStr: string): string {
  const clean = xml.replace(/>\s+</g, '><').trim();
  const tokens = clean.replace(/(>)(<)(\/*)/g, '$1\n$2$3').split('\n');
  let pad = 0;
  return tokens
    .map((node) => {
      let indent = 0;
      if (node.match(/^<\/\w/)) {
        pad = Math.max(0, pad - 1);
      } else if (node.match(/^<\w[^>]*[^/]>.*$/) && !node.match(/<\/\w+>$/)) {
        indent = 1;
      }
      const line = indentStr.repeat(pad) + node;
      pad += indent;
      return line;
    })
    .join('\n');
}

export const XmlTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState<'2' | '4'>('2');
  const [minify, setMinify] = useState(false);

  const { output, error } = useMemo(() => {
    if (!input.trim()) return { output: '', error: '' };
    const parser = new DOMParser();
    const doc = parser.parseFromString(input, 'application/xml');
    const parseErr = doc.querySelector('parsererror');
    const errText = parseErr ? parseErr.textContent?.trim() || 'XML 语法有误' : '';
    const out = minify ? input.replace(/>\s+</g, '><').trim() : formatXml(input, ' '.repeat(Number(indent)));
    return { output: out, error: errText };
  }, [input, indent, minify]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={indent}
          onChange={(v) => { setMinify(false); setIndent(v as '2' | '4'); }}
          options={[
            { value: '2', label: '2 空格' },
            { value: '4', label: '4 空格' },
          ]}
        />
        <ToggleChip checked={minify} onChange={setMinify} label="压缩 Minify" />
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => setInput('<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><GetUser id="42"><Name>Askable</Name></GetUser></soap:Body></soap:Envelope>')} />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
          <PaneHeader title="XML / HTML 输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="粘贴 XML 或 HTML..." />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.45rem' }}>
          <PaneHeader title="格式化结果" meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制" />} />
          {error && <ErrorBanner error={error} />}
          <MonoEditor value={output} readOnly placeholder="格式化后的 XML..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ Hex ============================ */

export const HexTool: React.FC = () => {
  const [mode, setMode] = useState<'dump' | 'encode' | 'decode'>('dump');
  const [uppercase, setUppercase] = useState(true);
  const [sep, setSep] = useState<'space' | 'none' | 'colon' | '0x'>('space');
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      if (mode === 'dump') {
        const bytes = new TextEncoder().encode(input);
        const lines: string[] = [];
        for (let offset = 0; offset < bytes.length; offset += 16) {
          const slice = bytes.subarray(offset, offset + 16);
          const hexParts = Array.from(slice).map((b) => {
            const h = b.toString(16).padStart(2, '0');
            return uppercase ? h.toUpperCase() : h;
          });
          const paddedHex = hexParts.join(' ').padEnd(16 * 3 - 1, ' ');
          const ascii = Array.from(slice)
            .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
            .join('');
          lines.push(`${offset.toString(16).padStart(8, '0')}  ${paddedHex}  |${ascii}|`);
        }
        return { output: lines.join('\n'), error: '' };
      }
      if (mode === 'encode') {
        const bytes = new TextEncoder().encode(input);
        const joiner = sep === 'space' ? ' ' : sep === 'colon' ? ':' : sep === '0x' ? ' ' : '';
        const list = Array.from(bytes).map((b) => {
          const h = b.toString(16).padStart(2, '0');
          const c = uppercase ? h.toUpperCase() : h;
          return sep === '0x' ? `0x${c}` : c;
        });
        return { output: list.join(joiner), error: '' };
      }
      const clean = input.replace(/0x/gi, '').replace(/[\s:,-]+/g, '');
      if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
        return { output: '', error: '无效的 Hex 字符串（长度需为偶数且仅包含 0-9A-F）' };
      }
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      return { output: new TextDecoder('utf-8', { fatal: false }).decode(bytes), error: '' };
    } catch (e: unknown) {
      return { output: '', error: e instanceof Error ? e.message : String(e) };
    }
  }, [input, mode, uppercase, sep]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'dump' | 'encode' | 'decode')}
          options={[
            { value: 'dump', label: 'Hex Dump 视图' },
            { value: 'encode', label: '文本 → Hex' },
            { value: 'decode', label: 'Hex → 文本' },
          ]}
        />
        {mode !== 'decode' && <ToggleChip checked={uppercase} onChange={setUppercase} label="大写 A-F" />}
        {mode === 'encode' && (
          <Select value={sep} onValueChange={(v) => setSep(v as 'space' | 'none' | 'colon' | '0x')}>
            <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '110px', fontSize: 'var(--fs-lg)' }}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="space">空格分隔</SelectItem>
              <SelectItem value="none">无分隔</SelectItem>
              <SelectItem value="colon">冒号分隔</SelectItem>
              <SelectItem value="0x">0x 前缀</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => setInput(mode === 'decode' ? '41 73 6B 61 62 6C 65 20 E4 B8 AD E6 96 87' : 'Askable HTTP/2 & TLS 1.3 中文调试')} />
        <SwapButton
          disabled={!output || mode === 'dump'}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'encode' ? 'decode' : 'encode'));
          }}
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '0 0 38%', minHeight: '100px' }}>
          <PaneHeader title="输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入文本或 Hex..." minHeight="90px" />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="输出" right={<CopyButton text={output} label="复制" />} />
          <MonoEditor value={output} readOnly placeholder="输出..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ Diff ============================ */

export const DiffTool: React.FC = () => {
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [granularity, setGranularity] = useState<'lines' | 'words'>('lines');
  const [ignoreWs, setIgnoreWs] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);

  const { parts, addedCount, removedCount } = useMemo(() => {
    const normalize = (s: string) => {
      let res = s;
      if (ignoreCase) res = res.toLowerCase();
      return res;
    };
    const l = normalize(left);
    const r = normalize(right);
    const res =
      granularity === 'lines'
        ? diffLines(l, r, { ignoreWhitespace: ignoreWs })
        : diffWords(l, r, { ignoreCase });
    let add = 0;
    let rem = 0;
    for (const p of res) {
      if (p.added) add += p.count ?? 1;
      if (p.removed) rem += p.count ?? 1;
    }
    return { parts: res, addedCount: add, removedCount: rem };
  }, [left, right, granularity, ignoreWs, ignoreCase]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={granularity}
          onChange={(v) => setGranularity(v as 'lines' | 'words')}
          options={[
            { value: 'lines', label: '按行对比' },
            { value: 'words', label: '按词对比' },
          ]}
        />
        <ToggleChip checked={ignoreWs} onChange={setIgnoreWs} label="忽略空白" />
        <ToggleChip checked={ignoreCase} onChange={setIgnoreCase} label="忽略大小写" />
        <Box sx={{ fontSize: 'var(--fs-lg)', fontFamily: 'var(--font-mono)', ml: '0.25rem' }}>
          <Box component="span" sx={{ color: '#4ade80', mr: '0.5rem' }}>+{addedCount}</Box>
          <Box component="span" sx={{ color: '#f87171' }}>-{removedCount}</Box>
        </Box>
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() => {
            setLeft('{\n  "version": "1.0.0",\n  "port": 9000,\n  "tls": false\n}');
            setRight('{\n  "version": "1.1.0",\n  "port": 9000,\n  "tls": true,\n  "http2": true\n}');
          }}
        />
        <ClearButton onClick={() => { setLeft(''); setRight(''); }} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flex: '0 0 42%', minHeight: '120px', gap: '0.625rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="原始文本 (Original)" />
            <MonoEditor value={left} onChange={setLeft} placeholder="粘贴旧文本..." minHeight="100px" />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0 }}>
            <PaneHeader title="目标文本 (Modified)" />
            <MonoEditor value={right} onChange={setRight} placeholder="粘贴新文本..." minHeight="100px" />
          </Box>
        </Box>
        <Box
          sx={{
            flex: '1 1 0%',
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-panel-alt)',
            overflow: 'hidden',
          }}
        >
          <Box sx={{ px: '0.625rem', py: '0.35rem', borderBottom: '1px solid var(--border-subtle)', fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
            差异结果
          </Box>
          <Scrollbar scrollX defer={false} sx={{ flex: '1 1 0%', p: '0.625rem' }}>
            <Box
              component="pre"
              sx={{
                m: 0,
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-lg)',
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {!left && !right ? (
                <Box component="span" sx={{ color: 'var(--text-muted)' }}>在上方输入两段文本以查看差异...</Box>
              ) : (
                parts.map((part, idx) => (
                  <Box
                    key={idx}
                    component="span"
                    sx={{
                      backgroundColor: part.added
                        ? 'color-mix(in srgb, #22c55e 22%, transparent)'
                        : part.removed
                        ? 'color-mix(in srgb, #ef4444 22%, transparent)'
                        : 'transparent',
                      color: part.added ? '#86efac' : part.removed ? '#fca5a5' : 'var(--text-primary)',
                      textDecoration: part.removed ? 'line-through' : 'none',
                    }}
                  >
                    {part.value}
                  </Box>
                ))
              )}
            </Box>
          </Scrollbar>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 图片 ============================ */

export const ImageTool: React.FC = () => {
  const [dataUri, setDataUri] = useState('');
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [checker, setChecker] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const normalizedSrc = useMemo(() => {
    const s = dataUri.trim();
    if (!s) return '';
    if (s.startsWith('data:image/')) return s;
    return `data:image/png;base64,${s.replace(/\s+/g, '')}`;
  }, [dataUri]);

  const rawBase64 = useMemo(() => {
    const idx = normalizedSrc.indexOf(',');
    return idx >= 0 ? normalizedSrc.slice(idx + 1) : '';
  }, [normalizedSrc]);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDims(null);
        setDataUri(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const downloadImg = () => {
    if (!normalizedSrc) return;
    const a = document.createElement('a');
    a.href = normalizedSrc;
    a.download = 'image.png';
    a.click();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = '';
          }}
        />
        <IconBtn onClick={() => fileRef.current?.click()} title="选择图片">
          <Upload size={14} />
        </IconBtn>
        <ToggleChip checked={checker} onChange={setChecker} label="透明棋盘格" />
        {dims && (
          <Box sx={{ fontSize: 'var(--fs-lg)', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
            {dims.w} × {dims.h} px
          </Box>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <CopyButton text={rawBase64} label="复制 Base64" />
        <CopyButton text={normalizedSrc} label="复制 Data URI" />
        <IconBtn onClick={downloadImg} disabled={!normalizedSrc} title="下载图片">
          <Download size={14} />
        </IconBtn>
        <ClearButton onClick={() => { setDataUri(''); setDims(null); }} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', width: '44%', minWidth: '220px' }}>
          <PaneHeader title="Base64 / Data URI" meta={byteLengthMeta(dataUri)} />
          <MonoEditor
            value={dataUri}
            onChange={(v) => { setDims(null); setDataUri(v); }}
            placeholder="粘贴 Base64 或 data:image/png;base64,...，或点击「选择图片」"
          />
        </Box>
        <Box
          sx={{
            flex: '1 1 0%',
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            overflow: 'hidden',
            p: '1rem',
            backgroundColor: checker ? '#2a2a2c' : 'var(--bg-panel-alt)',
            backgroundImage: checker
              ? 'linear-gradient(45deg, #343437 25%, transparent 25%), linear-gradient(-45deg, #343437 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #343437 75%), linear-gradient(-45deg, transparent 75%, #343437 75%)'
              : 'none',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
          }}
        >
          {normalizedSrc ? (
            <Box
              component="img"
              src={normalizedSrc}
              alt="Preview"
              onLoad={(e: React.SyntheticEvent<HTMLImageElement>) => {
                setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
              }}
              sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: '0.25rem' }}
            />
          ) : (
            <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-lg)' }}>图片预览区</Box>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 色彩 ============================ */

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(...rgb1);
  const l2 = relativeLuminance(...rgb2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const ColorTool: React.FC = () => {
  const [hexInput, setHexInput] = useState('#EAB242');
  const validHex = /^#[0-9a-fA-F]{6}$/.test(hexInput.trim()) ? hexInput.trim().toUpperCase() : '#EAB242';
  const [r, g, b] = hexToRgb(validHex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const whiteContrast = contrastRatio([r, g, b], [255, 255, 255]);
  const blackContrast = contrastRatio([r, g, b], [0, 0, 0]);

  const formats = [
    { label: 'HEX', val: validHex },
    { label: 'RGB', val: `rgb(${r}, ${g}, ${b})` },
    { label: 'RGBA', val: `rgba(${r}, ${g}, ${b}, 1)` },
    { label: 'HSL', val: `hsl(${h}, ${s}%, ${l}%)` },
  ];

  const shades = [-40, -25, -12, 0, 12, 25, 40].map((delta) => {
    const nl = Math.max(5, Math.min(95, l + delta));
    return `hsl(${h}, ${s}%, ${nl}%)`;
  });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, p: '1rem', gap: '0.875rem' }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: '1rem',
          p: '0.875rem',
          borderRadius: '0.5rem',
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-panel-alt)',
        }}
      >
        <Box
          component="input"
          type="color"
          value={validHex}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHexInput(e.target.value.toUpperCase())}
          sx={{ width: '68px', height: '68px', cursor: 'pointer', borderRadius: '0.375rem', background: 'transparent' }}
        />
        <Box sx={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>输入 HEX 颜色值</Box>
          <TextInput
            value={hexInput}
            onChange={(e) => setHexInput(e.target.value)}
            placeholder="#EAB242"
            sx={{
              width: '180px',
              height: '38px',
              px: '0.625rem',
              borderRadius: '0.25rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
            }}
          />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: 'var(--fs-lg)', fontFamily: 'var(--font-mono)' }}>
          <Box sx={{ px: '0.6rem', py: '0.25rem', borderRadius: '0.25rem', backgroundColor: validHex, color: '#FFFFFF' }}>
            白字对比度 {whiteContrast.toFixed(2)}:1 {whiteContrast >= 4.5 ? 'AA ✓' : 'AA ✗'}
          </Box>
          <Box sx={{ px: '0.6rem', py: '0.25rem', borderRadius: '0.25rem', backgroundColor: validHex, color: '#000000' }}>
            黑字对比度 {blackContrast.toFixed(2)}:1 {blackContrast >= 4.5 ? 'AA ✓' : 'AA ✗'}
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
        {formats.map((f) => (
          <Box
            key={f.label}
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: '0.75rem',
              py: '0.55rem',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-panel-alt)',
            }}
          >
            <Box>
              <Box sx={{ fontSize: '11px', color: 'var(--text-muted)' }}>{f.label}</Box>
              <Box sx={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }}>{f.val}</Box>
            </Box>
            <CopyButton text={f.val} label="复制" />
          </Box>
        ))}
      </Box>

      <Box>
        <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)', mb: '0.4rem' }}>明暗色阶 (点击复制)</Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '0.4rem' }}>
          {shades.map((sh, i) => (
            <ButtonBase
              key={i}
              type="button"
              onClick={() => void navigator.clipboard.writeText(sh)}
              sx={{
                height: '44px',
                borderRadius: '0.375rem',
                backgroundColor: sh,
                border: '1px solid var(--border-subtle)',
                '&:hover': { transform: 'scale(1.03)' },
              }}
              title={`点击复制 ${sh}`}
            />
          ))}
        </Box>
      </Box>
    </Box>
  );
};
