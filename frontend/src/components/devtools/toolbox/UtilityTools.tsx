import Box from '@mui/material/Box';
import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Pause, Play, RefreshCw, Search } from 'lucide-react';
import { api } from '../../../services/api';
import type { IPLookupResult } from '../../../types/models';
import { TextInput } from '../../ui/input';
import { Scrollbar } from '../../ui/scrollbar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import {
  ClearButton,
  CopyButton,
  ErrorBanner,
  IconBtn,
  MonoEditor,
  PaneHeader,
  SampleButton,
  SegmentControl,
  ToggleChip,
  ToolBtn,
  ToolSearchInput,
  ToolToolbar,
} from './ToolUI';

/* ============================ 时间戳 ============================ */

function formatRelative(ms: number): string {
  const diff = Math.round((ms - Date.now()) / 1000);
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? '后' : '前';
  if (abs < 60) return `${abs} 秒${suffix}`;
  if (abs < 3600) return `${Math.floor(abs / 60)} 分钟${suffix}`;
  if (abs < 86400) return `${Math.floor(abs / 3600)} 小时${suffix}`;
  return `${Math.floor(abs / 86400)} 天${suffix}`;
}

export const TimestampTool: React.FC = () => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [running, setRunning] = useState(true);
  const [input, setInput] = useState(() => String(Math.floor(Date.now() / 1000)));

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const parsed = useMemo(() => {
    const raw = input.trim();
    if (!raw) return { error: '', rows: [] as { label: string; val: string }[] };
    let date: Date | null = null;
    let unit = '';
    if (/^-?\d+$/.test(raw)) {
      const n = Number(raw);
      const abs = Math.abs(n);
      if (abs > 1e17) {
        date = new Date(n / 1e6);
        unit = '纳秒 (ns)';
      } else if (abs > 1e14) {
        date = new Date(n / 1e3);
        unit = '微秒 (μs)';
      } else if (abs > 1e11) {
        date = new Date(n);
        unit = '毫秒 (ms)';
      } else {
        date = new Date(n * 1000);
        unit = '秒 (s)';
      }
    } else {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) {
        date = d;
        unit = '日期字符串';
      }
    }
    if (!date || Number.isNaN(date.getTime())) {
      return { error: '无法识别时间戳或日期格式（支持 Unix 秒/毫秒/微秒/纳秒 及 ISO/常见日期）', rows: [] };
    }
    const ms = date.getTime();
    const sec = Math.floor(ms / 1000);
    const pad = (v: number) => String(v).padStart(2, '0');
    const localStr = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return {
      error: '',
      rows: [
        { label: '识别类型', val: unit },
        { label: '本地时间', val: localStr },
        { label: 'ISO 8601 (UTC)', val: date.toISOString() },
        { label: 'RFC 2822', val: date.toUTCString() },
        { label: 'Unix 秒 (s)', val: String(sec) },
        { label: 'Unix 毫秒 (ms)', val: String(ms) },
        { label: '相对当前', val: formatRelative(ms) },
      ],
    };
  }, [input]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>当前时间:</Box>
        <Box sx={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)', color: 'var(--accent)', fontWeight: 500 }}>
          {Math.floor(nowMs / 1000)}
        </Box>
        <CopyButton text={String(Math.floor(nowMs / 1000))} label="复制秒" />
        <CopyButton text={String(nowMs)} label="复制毫秒" />
        <IconBtn onClick={() => setRunning((r) => !r)} title={running ? '暂停' : '继续'}>
          {running ? <Pause size={14} /> : <Play size={14} />}
        </IconBtn>
        <Box sx={{ flex: '1 1 0%' }} />
        <ToolBtn onClick={() => setInput(String(Math.floor(Date.now() / 1000)))}>填入当前秒</ToolBtn>
        <ToolBtn onClick={() => setInput(new Date().toISOString())}>填入 ISO</ToolBtn>
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '0.875rem', flex: '1 1 0%', minHeight: 0 }}>
        <Box>
          <PaneHeader title="输入时间戳或日期字符串" />
          <TextInput
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="例如 1700000000、1700000000000 或 2026-12-13 12:00:00"
            sx={{
              width: '100%',
              height: '38px',
              px: '0.75rem',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
            }}
          />
        </Box>
        <ErrorBanner error={parsed.error} />
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {parsed.rows.map((row) => (
              <Box
                key={row.label}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  px: '0.75rem',
                  py: '0.5rem',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-panel-alt)',
                }}
              >
                <Box sx={{ width: '130px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
                  {row.label}
                </Box>
                <Box sx={{ flex: '1 1 0%', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)' }}>
                  {row.val}
                </Box>
                <CopyButton text={row.val} label="复制" />
              </Box>
            ))}
          </Box>
        </Scrollbar>
      </Box>
    </Box>
  );
};

/* ============================ UUID ============================ */

function genUuidV4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function genUuidV7(): string {
  const ms = BigInt(Date.now());
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[0] = Number((ms >> 40n) & 0xffn);
  b[1] = Number((ms >> 32n) & 0xffn);
  b[2] = Number((ms >> 24n) & 0xffn);
  b[3] = Number((ms >> 16n) & 0xffn);
  b[4] = Number((ms >> 8n) & 0xffn);
  b[5] = Number(ms & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function genNanoId(len = 21): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-';
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => alphabet[x % alphabet.length]).join('');
}

export const UuidTool: React.FC = () => {
  const [kind, setKind] = useState<'v4' | 'v7' | 'nanoid'>('v4');
  const [count, setCount] = useState('5');
  const [uppercase, setUppercase] = useState(false);
  const [hyphens, setHyphens] = useState(true);
  const [braces, setBraces] = useState(false);
  const [seed, setSeed] = useState(0);

  const list = useMemo(() => {
    void seed;
    const n = Math.min(50, Math.max(1, Number(count) || 5));
    const items: string[] = [];
    for (let i = 0; i < n; i++) {
      let id = kind === 'v4' ? genUuidV4() : kind === 'v7' ? genUuidV7() : genNanoId();
      if (kind !== 'nanoid') {
        if (!hyphens) id = id.replace(/-/g, '');
        if (uppercase) id = id.toUpperCase();
        if (braces) id = `{${id}}`;
      }
      items.push(id);
    }
    return items;
  }, [kind, count, uppercase, hyphens, braces, seed]);

  const text = list.join('\n');

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={kind}
          onChange={(v) => setKind(v as 'v4' | 'v7' | 'nanoid')}
          options={[
            { value: 'v4', label: 'UUID v4' },
            { value: 'v7', label: 'UUID v7 (有序)' },
            { value: 'nanoid', label: 'NanoID' },
          ]}
        />
        <Select value={count} onValueChange={setCount}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '90px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['1', '5', '10', '20', '50'].map((c) => (
              <SelectItem key={c} value={c}>{c} 个</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kind !== 'nanoid' && (
          <>
            <ToggleChip checked={uppercase} onChange={setUppercase} label="大写" />
            <ToggleChip checked={hyphens} onChange={setHyphens} label="连字符 -" />
            <ToggleChip checked={braces} onChange={setBraces} label="花括号 {}" />
          </>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <IconBtn onClick={() => setSeed((s) => s + 1)} title="重新生成">
          <RefreshCw size={14} />
        </IconBtn>
        <CopyButton text={text} label="复制全部" />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, p: '0.875rem' }}>
        <PaneHeader title={`生成结果 (${list.length} 条)`} />
        <MonoEditor value={text} readOnly />
      </Box>
    </Box>
  );
};

/* ============================ 正则表达式 ============================ */

const REGEX_PRESETS = [
  { label: '选择常用模板...', pattern: '', flags: 'g', sample: '' },
  { label: '电子邮箱 Email', pattern: '[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}', flags: 'g', sample: '联系我们: support@askable.dev 或 admin@example.com' },
  { label: 'HTTP / HTTPS URL', pattern: 'https?:\\/\\/[\\w.-]+(?::\\d+)?(?:\\/[\\w./?%&=-]*)?', flags: 'g', sample: '接口地址 https://api.askable.dev:8443/v1/users?active=true' },
  { label: 'IPv4 地址', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', flags: 'g', sample: '代理 127.0.0.1:9000 转发至 192.168.1.100' },
  { label: '中国手机号', pattern: '1[3-9]\\d{9}', flags: 'g', sample: '测试手机号 13800138000，备用 18612345678' },
  { label: '日期 YYYY-MM-DD', pattern: '(\\d{4})-(\\d{2})-(\\d{2})', flags: 'g', sample: '发布日期: 2026-12-13, 截止: 2027-01-01' },
];

export const RegexTool: React.FC = () => {
  const [pattern, setPattern] = useState('(\\d{4})-(\\d{2})-(\\d{2})');
  const [flags, setFlags] = useState('g');
  const [text, setText] = useState('发布日期: 2026-12-13, 截止: 2027-01-01');
  const [replaceWith, setReplaceWith] = useState('$1/$2/$3');

  const toggleFlag = (f: string) => {
    setFlags((prev) => (prev.includes(f) ? prev.replace(f, '') : prev + f));
  };

  const { error, matches, segments, replaced } = useMemo(() => {
    if (!pattern) {
      return { error: '', matches: [] as RegExpMatchArray[], segments: [{ text, match: false }], replaced: text };
    }
    try {
      const effectiveFlags = flags.includes('g') ? flags : flags + 'g';
      const re = new RegExp(pattern, effectiveFlags);
      const all = Array.from(text.matchAll(re));
      const segs: { text: string; match: boolean }[] = [];
      let cursor = 0;
      for (const m of all) {
        const idx = m.index ?? 0;
        if (idx > cursor) segs.push({ text: text.slice(cursor, idx), match: false });
        if (m[0].length > 0) segs.push({ text: m[0], match: true });
        cursor = idx + m[0].length;
        if (m[0].length === 0) break;
      }
      if (cursor < text.length) segs.push({ text: text.slice(cursor), match: false });
      const repRe = new RegExp(pattern, flags);
      return { error: '', matches: all, segments: segs, replaced: text.replace(repRe, replaceWith) };
    } catch (e: unknown) {
      return {
        error: e instanceof Error ? e.message : String(e),
        matches: [] as RegExpMatchArray[],
        segments: [{ text, match: false }],
        replaced: '',
      };
    }
  }, [pattern, flags, text, replaceWith]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select
          value="0"
          onValueChange={(idx) => {
            const p = REGEX_PRESETS[Number(idx)];
            if (p && p.pattern) {
              setPattern(p.pattern);
              setFlags(p.flags);
              setText(p.sample);
            }
          }}
        >
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '150px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">常用正则模板</SelectItem>
            {REGEX_PRESETS.slice(1).map((p, i) => (
              <SelectItem key={p.label} value={String(i + 1)}>{p.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {['g', 'i', 'm', 's'].map((f) => (
          <ToggleChip key={f} checked={flags.includes(f)} onChange={() => toggleFlag(f)} label={`-${f}`} />
        ))}
        <Box sx={{ flex: '1 1 0%' }} />
        <ClearButton onClick={() => { setPattern(''); setText(''); }} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', gap: '0.5rem' }}>
          <TextInput
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="正则表达式 Pattern..."
            sx={{
              flex: '2 1 0%',
              height: '38px',
              px: '0.625rem',
              borderRadius: '0.25rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
            }}
          />
          <TextInput
            value={replaceWith}
            onChange={(e) => setReplaceWith(e.target.value)}
            placeholder="替换为 (支持 $1, $2)..."
            sx={{
              flex: '1 1 0%',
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
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.5rem' }}>
            <PaneHeader title="待匹配文本" />
            <MonoEditor value={text} onChange={setText} minHeight="90px" />
            <PaneHeader title="匹配高亮预览" meta={`${matches.length} 处匹配`} />
            <Box
              sx={{
                flex: '1 1 0%',
                minHeight: '80px',
                p: '0.625rem',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-panel-alt)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-lg)',
                lineHeight: 1.5,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {segments.map((s, i) =>
                s.match ? (
                  <Box
                    key={i}
                    component="mark"
                    sx={{
                      backgroundColor: 'color-mix(in srgb, var(--accent) 35%, transparent)',
                      color: 'var(--text-primary)',
                      borderRadius: '2px',
                      px: '1px',
                    }}
                  >
                    {s.text}
                  </Box>
                ) : (
                  <span key={i}>{s.text}</span>
                )
              )}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', width: '300px', flexShrink: 0, gap: '0.5rem' }}>
            <PaneHeader title="捕获组与匹配详情" />
            <Scrollbar
              scrollX={false}
              defer={false}
              sx={{
                flex: '1 1 0%',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-panel-alt)',
                p: '0.5rem',
              }}
            >
              {matches.length === 0 ? (
                <Box sx={{ py: '1.5rem', textAlign: 'center', fontSize: 'var(--fs-lg)', color: 'var(--text-muted)' }}>
                  无匹配项
                </Box>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  {matches.map((m, i) => (
                    <Box
                      key={i}
                      sx={{
                        p: '0.45rem 0.55rem',
                        borderRadius: '0.25rem',
                        backgroundColor: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '11px',
                      }}
                    >
                      <Box sx={{ color: 'var(--accent)', mb: '2px' }}>
                        #{i + 1} @ {m.index} (len {m[0].length})
                      </Box>
                      <Box sx={{ color: 'var(--text-primary)', wordBreak: 'break-all' }}>{m[0]}</Box>
                      {m.slice(1).map((g, gi) => (
                        <Box key={gi} sx={{ color: 'var(--text-secondary)', mt: '2px' }}>
                          ${gi + 1}: {g ?? 'undefined'}
                        </Box>
                      ))}
                    </Box>
                  ))}
                </Box>
              )}
            </Scrollbar>
            <PaneHeader title="替换结果" right={<CopyButton text={replaced} label="复制" />} />
            <MonoEditor value={replaced} readOnly minHeight="80px" />
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 二维码 ============================ */

export const QrcodeTool: React.FC = () => {
  const [input, setInput] = useState('https://askable.com');
  const [size, setSize] = useState('240');
  const [ecl, setEcl] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [dark, setDark] = useState('#000000');
  const [light, setLight] = useState('#FFFFFF');
  const [dataUrl, setDataUrl] = useState('');
  const [svgStr, setSvgStr] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!input) {
      setDataUrl('');
      setSvgStr('');
      return;
    }
    const opts = {
      width: Number(size) || 240,
      margin: 2,
      errorCorrectionLevel: ecl,
      color: { dark, light },
    };
    void Promise.all([QRCode.toDataURL(input, opts), QRCode.toString(input, { ...opts, type: 'svg' })])
      .then(([url, svg]) => {
        if (cancelled) return;
        setError('');
        setDataUrl(url);
        setSvgStr(svg);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [input, size, ecl, dark, light]);

  const downloadPng = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'qrcode.png';
    a.click();
  };

  const downloadSvg = () => {
    if (!svgStr) return;
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qrcode.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={ecl} onValueChange={(v) => setEcl(v as 'L' | 'M' | 'Q' | 'H')}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '125px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="L">容错 L (7%)</SelectItem>
            <SelectItem value="M">容错 M (15%)</SelectItem>
            <SelectItem value="Q">容错 Q (25%)</SelectItem>
            <SelectItem value="H">容错 H (30%)</SelectItem>
          </SelectContent>
        </Select>
        <Select value={size} onValueChange={setSize}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '100px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="180">180 px</SelectItem>
            <SelectItem value="240">240 px</SelectItem>
            <SelectItem value="320">320 px</SelectItem>
            <SelectItem value="400">400 px</SelectItem>
          </SelectContent>
        </Select>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
          前景
          <Box component="input" type="color" value={dark} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDark(e.target.value)} sx={{ width: '24px', height: '24px', cursor: 'pointer' }} />
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
          背景
          <Box component="input" type="color" value={light} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLight(e.target.value)} sx={{ width: '24px', height: '24px', cursor: 'pointer' }} />
        </Box>
        <Box sx={{ flex: '1 1 0%' }} />
        <IconBtn onClick={downloadPng} disabled={!dataUrl} title="下载 PNG">
          <Download size={14} />
        </IconBtn>
        <ToolBtn onClick={downloadSvg} disabled={!svgStr} title="下载 SVG">
          <Download size={12} />
          <span>SVG</span>
        </ToolBtn>
        <CopyButton text={dataUrl} label="复制 DataURL" />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.875rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.5rem' }}>
          <PaneHeader title="二维码文本 / URL" />
          <MonoEditor value={input} onChange={setInput} placeholder="输入 URL 或任意文本..." />
          <ErrorBanner error={error} />
        </Box>
        <Box
          sx={{
            width: '300px',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-panel-alt)',
            p: '1rem',
          }}
        >
          {dataUrl ? (
            <Box component="img" src={dataUrl} alt="QR Code" sx={{ maxWidth: '100%', maxHeight: '100%', borderRadius: '0.375rem' }} />
          ) : (
            <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-lg)' }}>输入内容生成二维码</Box>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ IP 查询与 CIDR ============================ */

function calcCidr(cidr: string) {
  const m = cidr.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!m) return { error: '请输入合法的 IPv4 CIDR，例如 192.168.1.0/24', rows: [] };
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const prefix = Number(m[5]);
  if (octets.some((o) => o > 255) || prefix > 32) return { error: 'IP 段或掩码前缀超出范围', rows: [] };
  const ipNum = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcard = (~mask) >>> 0;
  const network = (ipNum & mask) >>> 0;
  const broadcast = (network | wildcard) >>> 0;
  const toIp = (n: number) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  const total = Math.pow(2, 32 - prefix);
  const usable = prefix >= 31 ? total : Math.max(0, total - 2);
  return {
    error: '',
    rows: [
      { label: '网络地址', val: `${toIp(network)}/${prefix}` },
      { label: '子网掩码', val: toIp(mask) },
      { label: '通配符掩码', val: toIp(wildcard) },
      { label: '广播地址', val: toIp(broadcast) },
      { label: '可用起始 IP', val: prefix >= 31 ? toIp(network) : toIp(network + 1) },
      { label: '可用结束 IP', val: prefix >= 31 ? toIp(broadcast) : toIp(broadcast - 1) },
      { label: '总 IP / 可用主机数', val: `${total.toLocaleString()} / ${usable.toLocaleString()}` },
    ],
  };
}

export const IpTool: React.FC = () => {
  const [tab, setTab] = useState<'lookup' | 'cidr'>('lookup');
  const [query, setQuery] = useState('');
  const [publicIp, setPublicIp] = useState('');
  const [result, setResult] = useState<IPLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [cidr, setCidr] = useState('192.168.1.0/24');

  useEffect(() => {
    void api.currentPublicIP().then(setPublicIp).catch(() => {});
  }, []);

  const runLookup = async (target = query) => {
    setLoading(true);
    try {
      const res = await api.lookupIP(target);
      setResult(res);
    } finally {
      setLoading(false);
    }
  };

  const cidrRes = useMemo(() => calcCidr(cidr), [cidr]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={tab}
          onChange={(v) => setTab(v as 'lookup' | 'cidr')}
          options={[
            { value: 'lookup', label: 'IP / 域名归属查询' },
            { value: 'cidr', label: 'CIDR 子网计算器' },
          ]}
        />
        {publicIp && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
            <span>本机公网 IP:</span>
            <Box component="span" sx={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>{publicIp}</Box>
            <CopyButton text={publicIp} label="复制" />
          </Box>
        )}
      </ToolToolbar>
      {tab === 'lookup' ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '0.875rem', flex: '1 1 0%', minHeight: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ToolSearchInput
              value={query}
              onChange={setQuery}
              onSubmit={() => void runLookup()}
              loading={loading}
              placeholder="搜索 IP 地址或域名，例如 8.8.8.8 或 github.com"
            />
            <SampleButton onClick={() => { setQuery('8.8.8.8'); void runLookup('8.8.8.8'); }} />
          </Box>
          <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
            {result && !result.found && <ErrorBanner error={result.reason || '未找到归属地信息'} />}
            {result && result.found && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {[
                  { label: 'IP 地址', val: result.ip },
                  { label: '域名', val: result.domain },
                  { label: '国家 / 地区', val: [result.country, result.countryCode].filter(Boolean).join(' ') },
                  { label: '省 / 州', val: result.region },
                  { label: '城市', val: result.city },
                  { label: '运营商 ISP', val: result.isp },
                  { label: '组织 Org', val: result.org },
                  { label: 'AS 编号', val: result.as },
                  { label: '时区', val: result.timezone },
                ]
                  .filter((r) => r.val)
                  .map((r) => (
                    <Box
                      key={r.label}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        px: '0.75rem',
                        py: '0.5rem',
                        borderRadius: '0.375rem',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-panel-alt)',
                      }}
                    >
                      <Box sx={{ width: '120px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>{r.label}</Box>
                      <Box sx={{ flex: '1 1 0%', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)' }}>{r.val}</Box>
                      <CopyButton text={String(r.val)} label="复制" />
                    </Box>
                  ))}
              </Box>
            )}
          </Scrollbar>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '0.875rem', flex: '1 1 0%', minHeight: 0 }}>
          <TextInput
            value={cidr}
            onChange={(e) => setCidr(e.target.value)}
            placeholder="例如 192.168.1.0/24"
            sx={{
              width: '100%',
              height: '38px',
              px: '0.75rem',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-input)',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
            }}
          />
          <ErrorBanner error={cidrRes.error} />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {cidrRes.rows.map((r) => (
              <Box
                key={r.label}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  px: '0.75rem',
                  py: '0.5rem',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-panel-alt)',
                }}
              >
                <Box sx={{ width: '140px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>{r.label}</Box>
                <Box sx={{ flex: '1 1 0%', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)' }}>{r.val}</Box>
                <CopyButton text={r.val} label="复制" />
              </Box>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
};

/* ============================ Cron 表达式 ============================ */

function matchCronField(expr: string, val: number, min: number, max: number): boolean {
  if (expr === '*') return true;
  for (const part of expr.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) throw new Error(`无效步长: ${part}`);
    if (rangePart === '*') {
      if ((val - min) % step === 0) return true;
      continue;
    }
    if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-').map(Number);
      if (Number.isNaN(a) || Number.isNaN(b) || a < min || b > max) throw new Error(`范围越界: ${part}`);
      if (val >= a && val <= b && (val - a) % step === 0) return true;
    } else {
      const num = Number(rangePart);
      if (Number.isNaN(num) || num < min || num > max) throw new Error(`无效数值: ${part}`);
      if (val === num) return true;
    }
  }
  return false;
}

function nextCronRuns(expr: string, count = 10): { error: string; runs: string[] } {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return { error: '请输入标准 5 段式 Cron 表达式（分 时 日 月 周）', runs: [] };
  const [fMin, fHour, fDom, fMon, fDow] = fields;
  const runs: string[] = [];
  const cur = new Date();
  cur.setSeconds(0, 0);
  cur.setMinutes(cur.getMinutes() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  try {
    for (let i = 0; i < 60 * 24 * 60 && runs.length < count; i++) {
      const m = cur.getMinutes();
      const h = cur.getHours();
      const dom = cur.getDate();
      const mon = cur.getMonth() + 1;
      const dow = cur.getDay();
      if (
        matchCronField(fMin, m, 0, 59) &&
        matchCronField(fHour, h, 0, 23) &&
        matchCronField(fDom, dom, 1, 31) &&
        matchCronField(fMon, mon, 1, 12) &&
        matchCronField(fDow, dow, 0, 6)
      ) {
        runs.push(`${cur.getFullYear()}-${pad(mon)}-${pad(dom)} ${pad(h)}:${pad(m)}:00`);
      }
      cur.setMinutes(cur.getMinutes() + 1);
    }
    return { error: '', runs };
  } catch (e: unknown) {
    return { error: e instanceof Error ? e.message : String(e), runs: [] };
  }
}

export const CronTool: React.FC = () => {
  const [expr, setExpr] = useState('*/15 * * * *');
  const fields = expr.trim().split(/\s+/);
  const labels = ['分钟 (0-59)', '小时 (0-23)', '日期 (1-31)', '月份 (1-12)', '星期 (0-6)'];
  const res = useMemo(() => nextCronRuns(expr, 10), [expr]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        {[
          { label: '每分钟', val: '* * * * *' },
          { label: '每5分钟', val: '*/5 * * * *' },
          { label: '每小时', val: '0 * * * *' },
          { label: '每天 00:00', val: '0 0 * * *' },
          { label: '工作日 09:00', val: '0 9 * * 1-5' },
          { label: '每月1日', val: '0 0 1 * *' },
        ].map((p) => (
          <ToolBtn key={p.label} onClick={() => setExpr(p.val)}>
            <span>{p.label}</span>
          </ToolBtn>
        ))}
        <Box sx={{ flex: '1 1 0%' }} />
        <CopyButton text={expr} label="复制表达式" />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '0.875rem', flex: '1 1 0%', minHeight: 0 }}>
        <TextInput
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          placeholder="* * * * *"
          sx={{
            width: '100%',
            height: '2.5rem',
            px: '0.75rem',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-input)',
            fontFamily: 'var(--font-mono)',
            fontSize: '1.1rem',
            letterSpacing: '0.08em',
          }}
        />
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '0.5rem' }}>
          {labels.map((lbl, idx) => (
            <Box
              key={lbl}
              sx={{
                p: '0.5rem',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-panel-alt)',
                textAlign: 'center',
              }}
            >
              <Box sx={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)', color: 'var(--accent)', fontWeight: 500 }}>
                {fields[idx] || '—'}
              </Box>
              <Box sx={{ fontSize: '11px', color: 'var(--text-muted)', mt: '2px' }}>{lbl}</Box>
            </Box>
          ))}
        </Box>
        <ErrorBanner error={res.error} />
        <Box sx={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <PaneHeader title="未来 10 次执行时间" />
          <Scrollbar
            scrollX={false}
            defer={false}
            sx={{
              flex: '1 1 0%',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-panel-alt)',
              p: '0.625rem',
            }}
          >
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-lg)' }}>
              {res.runs.map((r, i) => (
                <Box key={i} sx={{ display: 'flex', gap: '0.75rem', color: 'var(--text-primary)' }}>
                  <Box component="span" sx={{ color: 'var(--text-muted)', width: '28px' }}>#{i + 1}</Box>
                  <span>{r}</span>
                </Box>
              ))}
            </Box>
          </Scrollbar>
        </Box>
      </Box>
    </Box>
  );
};
