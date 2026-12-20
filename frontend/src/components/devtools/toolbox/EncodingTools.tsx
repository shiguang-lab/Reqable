import Box from '@mui/material/Box';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../services/api';
import { parseEntitlementError, useAppStore } from '../../../store/appStore';
import { Upload, Plus, Trash2, ShieldCheck, ShieldAlert } from 'lucide-react';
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
  ToolToolbar,
} from './ToolUI';

/* ============================ Base64 ============================ */

function utf8ToBase64(str: string, urlSafe: boolean, wrap76: boolean): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  let b64 = btoa(bin);
  if (urlSafe) {
    b64 = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  if (wrap76) {
    b64 = b64.replace(/(.{76})/g, '$1\n');
  }
  return b64;
}

function base64ToUtf8(b64: string): string {
  let clean = b64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (clean.length % 4 !== 0) clean += '=';
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export const Base64Tool: React.FC = () => {
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');
  const [urlSafe, setUrlSafe] = useState(false);
  const [wrap76, setWrap76] = useState(false);
  const [input, setInput] = useState('');
  const [fileMeta, setFileMeta] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      if (mode === 'encode') {
        return { output: utf8ToBase64(input, urlSafe, wrap76), error: '' };
      }
      return { output: base64ToUtf8(input), error: '' };
    } catch (e: unknown) {
      return { output: '', error: `Base64 解析失败: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [input, mode, urlSafe, wrap76]);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      const b64 = comma >= 0 ? res.slice(comma + 1) : res;
      setMode('decode');
      setInput(b64);
      setFileMeta(`${file.name} (${file.size} B)`);
    };
    reader.readAsDataURL(file);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'encode' | 'decode')}
          options={[
            { value: 'encode', label: '编码 Encode' },
            { value: 'decode', label: '解码 Decode' },
          ]}
        />
        {mode === 'encode' && (
          <>
            <ToggleChip checked={urlSafe} onChange={setUrlSafe} label="URL-Safe (-_)" />
            <ToggleChip checked={wrap76} onChange={setWrap76} label="76字符换行" />
          </>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <input
          ref={fileRef}
          type="file"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = '';
          }}
        />
        <IconBtn onClick={() => fileRef.current?.click()} title="读取文件">
          <Upload size={14} />
        </IconBtn>
        <SampleButton
          onClick={() => {
            setFileMeta('');
            setInput(
              mode === 'encode'
                ? 'Askable API Debugging & MITM Proxy — 你好世界！'
                : 'QXNrYWJsZSBBUEkgRGVidWdnaW5nICYgTUlUTSBQcm94eSDigJQg5L2g5aW95LiW55WM77yB'
            );
          }}
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'encode' ? 'decode' : 'encode'));
            setFileMeta('');
          }}
        />
        <ClearButton
          onClick={() => {
            setInput('');
            setFileMeta('');
          }}
        />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title={mode === 'encode' ? '原始文本' : 'Base64 输入'} meta={fileMeta || byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder={mode === 'encode' ? '输入要编码的文本...' : '粘贴 Base64 字符串...'} />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader
            title={mode === 'encode' ? 'Base64 输出' : '解码结果'}
            meta={byteLengthMeta(output)}
            right={<CopyButton text={output} label="复制结果" />}
          />
          <MonoEditor value={output} readOnly placeholder="输出结果..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ URL ============================ */

interface QueryRow {
  key: string;
  value: string;
}

export const UrlTool: React.FC = () => {
  const [mode, setMode] = useState<'encode' | 'decode'>('decode');
  const [scope, setScope] = useState<'component' | 'uri'>('component');
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      if (mode === 'encode') {
        return {
          output: scope === 'component' ? encodeURIComponent(input) : encodeURI(input),
          error: '',
        };
      }
      return {
        output: scope === 'component' ? decodeURIComponent(input.replace(/\+/g, ' ')) : decodeURI(input),
        error: '',
      };
    } catch (e: unknown) {
      return { output: '', error: `URL 解析失败: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [input, mode, scope]);

  const parsedUrl = useMemo(() => {
    const raw = (mode === 'decode' ? input : output).trim();
    if (!raw) return null;
    try {
      const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(raw);
      const u = new URL(hasScheme ? raw : `https://example.com${raw.startsWith('?') || raw.startsWith('/') ? '' : '?'}${raw}`);
      const params: QueryRow[] = [];
      u.searchParams.forEach((value, key) => params.push({ key, value }));
      return {
        origin: hasScheme ? u.origin : '',
        pathname: hasScheme ? u.pathname : '',
        hash: u.hash,
        params,
        hasScheme,
      };
    } catch {
      return null;
    }
  }, [input, output, mode]);

  const updateQueryParam = (index: number, field: 'key' | 'value', val: string) => {
    if (!parsedUrl) return;
    const next = parsedUrl.params.map((p, i) => (i === index ? { ...p, [field]: val } : p));
    rebuildUrl(next);
  };

  const removeQueryParam = (index: number) => {
    if (!parsedUrl) return;
    rebuildUrl(parsedUrl.params.filter((_, i) => i !== index));
  };

  const addQueryParam = () => {
    const next = [...(parsedUrl?.params ?? []), { key: 'key', value: 'value' }];
    rebuildUrl(next);
  };

  const rebuildUrl = (params: QueryRow[]) => {
    const qs = new URLSearchParams();
    params.forEach((p) => {
      if (p.key || p.value) qs.append(p.key, p.value);
    });
    const queryStr = qs.toString();
    if (parsedUrl?.hasScheme) {
      setInput(`${parsedUrl.origin}${parsedUrl.pathname}${queryStr ? '?' + queryStr : ''}${parsedUrl.hash}`);
    } else {
      setInput(queryStr);
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'encode' | 'decode')}
          options={[
            { value: 'decode', label: '解码 Decode' },
            { value: 'encode', label: '编码 Encode' },
          ]}
        />
        <SegmentControl
          value={scope}
          onChange={(v) => setScope(v as 'component' | 'uri')}
          options={[
            { value: 'component', label: 'Component (参数值)' },
            { value: 'uri', label: 'Full URI (保留 :/&?=)' },
          ]}
        />
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() => {
            setMode('decode');
            setInput('https://api.askable.dev/v1/search?q=%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%95&page=1&sort=desc#top');
          }}
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'encode' ? 'decode' : 'encode'));
          }}
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.625rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
            <PaneHeader title="输入" meta={byteLengthMeta(input)} />
            <MonoEditor value={input} onChange={setInput} placeholder="输入 URL 或 Query String..." minHeight="100px" />
          </Box>
          <ErrorBanner error={error} />
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
            <PaneHeader title="结果" meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制" />} />
            <MonoEditor value={output} readOnly placeholder="编解码结果..." minHeight="100px" />
          </Box>
        </Box>

        <Box
          sx={{
            width: '320px',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '0.375rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-panel-alt)',
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: '0.625rem',
              py: '0.45rem',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <Box component="span" sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-secondary)' }}>
              Query 参数解析 ({parsedUrl?.params.length ?? 0})
            </Box>
            <IconBtn onClick={addQueryParam} title="添加参数" size="sm">
              <Plus size={14} />
            </IconBtn>
          </Box>
          <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.5rem' }}>
            {!parsedUrl || parsedUrl.params.length === 0 ? (
              <Box sx={{ py: '2rem', textAlign: 'center', fontSize: 'var(--fs-lg)', color: 'var(--text-muted)' }}>
                输入含 ?k=v 的 URL 可在此编辑参数
              </Box>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                {parsedUrl.params.map((p, idx) => (
                  <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <TextInput
                      value={p.key}
                      onChange={(e) => updateQueryParam(idx, 'key', e.target.value)}
                      placeholder="key"
                      sx={{
                        width: '100px',
                        height: '1.625rem',
                        px: '0.4rem',
                        borderRadius: '0.25rem',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-input)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 'var(--fs-lg)',
                      }}
                    />
                    <TextInput
                      value={p.value}
                      onChange={(e) => updateQueryParam(idx, 'value', e.target.value)}
                      placeholder="value"
                      sx={{
                        flex: '1 1 0%',
                        minWidth: 0,
                        height: '1.625rem',
                        px: '0.4rem',
                        borderRadius: '0.25rem',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-input)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 'var(--fs-lg)',
                      }}
                    />
                    <IconBtn onClick={() => removeQueryParam(idx)} title="删除参数" size="sm">
                      <Trash2 size={13} />
                    </IconBtn>
                  </Box>
                ))}
              </Box>
            )}
          </Scrollbar>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ JWT ============================ */

export const JwtTool: React.FC = () => {
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('askable-secret-key');
  const [sigStatus, setSigStatus] = useState<'none' | 'valid' | 'invalid' | 'unsupported'>('none');

  const decoded = useMemo(() => {
    const clean = token.trim().replace(/^Bearer\s+/i, '');
    if (!clean) return null;
    const parts = clean.split('.');
    if (parts.length !== 3) return { error: 'JWT 必须包含 3 段 (Header.Payload.Signature)' };
    try {
      const headerObj = JSON.parse(base64ToUtf8(parts[0]));
      const payloadObj = JSON.parse(base64ToUtf8(parts[1]));
      const nowSec = Math.floor(Date.now() / 1000);
      const claims: string[] = [];
      if (typeof payloadObj.iat === 'number') claims.push(`签发 iat: ${new Date(payloadObj.iat * 1000).toLocaleString()}`);
      if (typeof payloadObj.nbf === 'number') claims.push(`生效 nbf: ${new Date(payloadObj.nbf * 1000).toLocaleString()}`);
      let expired: boolean | null = null;
      if (typeof payloadObj.exp === 'number') {
        expired = payloadObj.exp < nowSec;
        claims.push(`过期 exp: ${new Date(payloadObj.exp * 1000).toLocaleString()} (${expired ? '已过期' : '有效'})`);
      }
      return {
        error: '',
        rawParts: parts,
        alg: String(headerObj.alg || 'HS256'),
        headerJson: JSON.stringify(headerObj, null, 2),
        payloadJson: JSON.stringify(payloadObj, null, 2),
        claims,
        expired,
      };
    } catch (e: unknown) {
      return { error: `JWT 解码失败: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    if (!decoded || decoded.error || !decoded.rawParts) {
      setSigStatus('none');
      return;
    }
    const alg = decoded.alg.toUpperCase();
    if (!['HS256', 'HS384', 'HS512'].includes(alg)) {
      setSigStatus('unsupported');
      return;
    }
    if (!secret) {
      setSigStatus('none');
      return;
    }
    void api.toolboxJWTVerify(token, secret).then((res) => {
      if (cancelled) return;
      if (res.error) {
        if (parseEntitlementError(res.error)) {
          useAppStore.getState().showToast(res.error);
          setSigStatus('none');
          return;
        }
        setSigStatus('invalid');
        return;
      }
      setSigStatus(res.output === 'valid' ? 'valid' : 'invalid');
    });
    return () => {
      cancelled = true;
    };
  }, [decoded, secret]);

  const loadSample = async () => {
    const now = Math.floor(Date.now() / 1000);
    const res = await api.toolboxJWTSign(
      'HS256',
      secret || 'askable-secret-key',
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
      JSON.stringify({ sub: '1234567890', name: 'Askable User', role: 'admin', iat: now, exp: now + 3600 })
    );
    if (res.error) {
      useAppStore.getState().showToast(res.error);
      return;
    }
    setToken(res.output);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
          HMAC 验签密钥
        </Box>
        <TextInput
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="输入 Secret 验证 HS256/384/512 签名"
          sx={{
            width: '220px',
            height: '38px',
            px: '0.5rem',
            borderRadius: '0.25rem',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-input)',
            fontFamily: 'var(--font-mono)',
            fontSize: 'var(--fs-lg)',
          }}
        />
        {sigStatus === 'valid' && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#4ade80', fontSize: 'var(--fs-lg)' }}>
            <ShieldCheck size={14} /> 签名有效
          </Box>
        )}
        {sigStatus === 'invalid' && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#f87171', fontSize: 'var(--fs-lg)' }}>
            <ShieldAlert size={14} /> 签名不匹配
          </Box>
        )}
        {sigStatus === 'unsupported' && (
          <Box sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-muted)' }}>非对称算法 ({decoded?.alg}) 仅解码展示</Box>
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => void loadSample()} label="生成示例 JWT" />
        <ClearButton onClick={() => setToken('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', width: '42%', minWidth: '240px', gap: '0.5rem' }}>
          <PaneHeader title="Encoded JWT (支持 Bearer 前缀)" right={<CopyButton text={token} label="复制" />} />
          <MonoEditor value={token} onChange={setToken} placeholder="粘贴 eyJhbGciOi... 格式的 JWT Token" />
          {decoded && !decoded.error && decoded.claims && decoded.claims.length > 0 && (
            <Box
              sx={{
                p: '0.5rem 0.625rem',
                borderRadius: '0.25rem',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-panel-alt)',
                fontSize: '11px',
                fontFamily: 'var(--font-mono)',
                color: decoded.expired ? '#fca5a5' : 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              {decoded.claims.map((c, i) => (
                <Box key={i}>{c}</Box>
              ))}
            </Box>
          )}
          {decoded?.error && <ErrorBanner error={decoded.error} />}
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: '0.625rem' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '0 0 38%', minHeight: 0 }}>
            <PaneHeader
              title="HEADER (算法与类型)"
              meta={decoded && !decoded.error ? decoded.alg : ''}
              right={<CopyButton text={decoded?.headerJson ?? ''} label="复制" />}
            />
            <MonoEditor value={decoded?.headerJson ?? ''} readOnly minHeight="80px" />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
            <PaneHeader title="PAYLOAD (载荷数据)" right={<CopyButton text={decoded?.payloadJson ?? ''} label="复制" />} />
            <MonoEditor value={decoded?.payloadJson ?? ''} readOnly minHeight="120px" />
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ JSON 转义 ============================ */

export const JsonEscapeTool: React.FC = () => {
  const [mode, setMode] = useState<'escape' | 'unescape'>('escape');
  const [wrapQuotes, setWrapQuotes] = useState(false);
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      if (mode === 'escape') {
        const quoted = JSON.stringify(input);
        return { output: wrapQuotes ? quoted : quoted.slice(1, -1), error: '' };
      }
      const trimmed = input.trim();
      const target = trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${input}"`;
      return { output: String(JSON.parse(target)), error: '' };
    } catch (e: unknown) {
      return { output: '', error: `反转义失败: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [input, mode, wrapQuotes]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'escape' | 'unescape')}
          options={[
            { value: 'escape', label: '转义 Escape' },
            { value: 'unescape', label: '反转义 Unescape' },
          ]}
        />
        {mode === 'escape' && <ToggleChip checked={wrapQuotes} onChange={setWrapQuotes} label='保留外层引号 ""' />}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() =>
            setInput(
              mode === 'escape'
                ? '{\n  "msg": "Hello \\"World\\"",\n  "path": "C:\\\\Users\\\\Demo"\n}'
                : '{\\n  \\"msg\\": \\"Hello World\\"\\n}'
            )
          }
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'escape' ? 'unescape' : 'escape'));
          }}
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入文本或已转义的 JSON 字符串..." />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="结果" meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制结果" />} />
          <MonoEditor value={output} readOnly placeholder="结果..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ Unicode / HTML 实体 ============================ */

export const UnicodeTool: React.FC = () => {
  const [kind, setKind] = useState<'unicode' | 'html'>('unicode');
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');
  const [encodeAscii, setEncodeAscii] = useState(false);
  const [input, setInput] = useState('');

  const { output, error } = useMemo(() => {
    if (!input) return { output: '', error: '' };
    try {
      if (kind === 'unicode') {
        if (mode === 'encode') {
          let out = '';
          for (const ch of input) {
            const cp = ch.codePointAt(0)!;
            if (!encodeAscii && cp < 0x80) {
              out += ch;
            } else if (cp <= 0xffff) {
              out += `\\u${cp.toString(16).padStart(4, '0')}`;
            } else {
              out += `\\u{${cp.toString(16)}}`;
            }
          }
          return { output: out, error: '' };
        }
        const decoded = input
          .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
          .replace(/\\U([0-9a-fA-F]{8})/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
          .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        return { output: decoded, error: '' };
      } else {
        if (mode === 'encode') {
          const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
          const out = input.replace(/[&<>"']|[^\x00-\x7F]/g, (c) => map[c] ?? `&#${c.codePointAt(0)};`);
          return { output: out, error: '' };
        }
        const txt = document.createElement('textarea');
        txt.innerHTML = input;
        return { output: txt.value, error: '' };
      }
    } catch (e: unknown) {
      return { output: '', error: `转换失败: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [input, kind, mode, encodeAscii]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={kind}
          onChange={(v) => setKind(v as 'unicode' | 'html')}
          options={[
            { value: 'unicode', label: 'Unicode (\\u)' },
            { value: 'html', label: 'HTML 实体' },
          ]}
        />
        <SegmentControl
          value={mode}
          onChange={(v) => setMode(v as 'encode' | 'decode')}
          options={[
            { value: 'encode', label: '编码' },
            { value: 'decode', label: '解码' },
          ]}
        />
        {kind === 'unicode' && mode === 'encode' && (
          <ToggleChip checked={encodeAscii} onChange={setEncodeAscii} label="包含 ASCII" />
        )}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() =>
            setInput(
              kind === 'unicode'
                ? mode === 'encode'
                  ? '你好 Askable 🚀'
                  : '\\u4f60\\u597d Askable \\u{1f680}'
                : mode === 'encode'
                ? '<div class="tag">Askable & 中文</div>'
                : '&lt;div class=&quot;tag&quot;&gt;Askable &amp; &#20013;&#25991;&lt;/div&gt;'
            )
          }
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setMode((m) => (m === 'encode' ? 'decode' : 'encode'));
          }}
        />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="输入" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入内容..." />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="结果" meta={byteLengthMeta(output)} right={<CopyButton text={output} label="复制结果" />} />
          <MonoEditor value={output} readOnly placeholder="结果..." />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ 进制转换 ============================ */

function parseBigIntRadix(raw: string, radix: number): bigint | null {
  const s = raw.trim().replace(/^0[bxo]/i, '').replace(/[\s_]/g, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  if (!body) return null;
  const valid =
    radix === 2
      ? /^[01]+$/
      : radix === 8
      ? /^[0-7]+$/
      : radix === 10
      ? /^[0-9]+$/
      : /^[0-9a-fA-F]+$/;
  if (!valid.test(body)) throw new Error(`无效的 ${radix} 进制数字`);
  let val = 0n;
  const base = BigInt(radix);
  for (const ch of body) {
    val = val * base + BigInt(parseInt(ch, radix));
  }
  return neg ? -val : val;
}

export const RadixTool: React.FC = () => {
  const [sourceRadix, setSourceRadix] = useState<'2' | '8' | '10' | '16'>('10');
  const [input, setInput] = useState('255');

  const { values, error } = useMemo(() => {
    try {
      const big = parseBigIntRadix(input, Number(sourceRadix));
      if (big === null) return { values: { bin: '', oct: '', dec: '', hex: '', bytes: '' }, error: '' };
      const hex = big.toString(16).toUpperCase();
      const padHex = hex.length % 2 === 0 ? hex : '0' + hex;
      const ascii =
        big >= 0n
          ? (padHex.match(/.{2}/g) || [])
              .map((h) => {
                const c = parseInt(h, 16);
                return c >= 32 && c <= 126 ? String.fromCharCode(c) : '.';
              })
              .join('')
          : '';
      return {
        values: {
          bin: big.toString(2),
          oct: big.toString(8),
          dec: big.toString(10),
          hex,
          bytes: ascii,
        },
        error: '',
      };
    } catch (e: unknown) {
      return { values: { bin: '', oct: '', dec: '', hex: '', bytes: '' }, error: e instanceof Error ? e.message : String(e) };
    }
  }, [input, sourceRadix]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>输入进制</Box>
        <Select value={sourceRadix} onValueChange={(v) => setSourceRadix(v as '2' | '8' | '10' | '16')}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '120px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2">二进制 (BIN)</SelectItem>
            <SelectItem value="8">八进制 (OCT)</SelectItem>
            <SelectItem value="10">十进制 (DEC)</SelectItem>
            <SelectItem value="16">十六进制 (HEX)</SelectItem>
          </SelectContent>
        </Select>
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => { setSourceRadix('16'); setInput('DEADBEEF'); }} />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '0.875rem', flex: '1 1 0%' }}>
        <Box>
          <PaneHeader title={`输入 (${sourceRadix} 进制，支持超大整数 BigInt)`} />
          <TextInput
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="输入数值..."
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
        <ErrorBanner error={error} />
        {[
          { label: '十进制 (DEC)', val: values.dec },
          { label: '十六进制 (HEX)', val: values.hex },
          { label: '八进制 (OCT)', val: values.oct },
          { label: '二进制 (BIN)', val: values.bin },
          { label: 'ASCII 字节预览', val: values.bytes },
        ].map((row) => (
          <Box
            key={row.label}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              p: '0.5rem 0.75rem',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-panel-alt)',
            }}
          >
            <Box sx={{ width: '130px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
              {row.label}
            </Box>
            <Box
              sx={{
                flex: '1 1 0%',
                minWidth: 0,
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-lg)',
                color: 'var(--text-primary)',
                wordBreak: 'break-all',
              }}
            >
              {row.val || '—'}
            </Box>
            <CopyButton text={row.val} label="复制" />
          </Box>
        ))}
      </Box>
    </Box>
  );
};
