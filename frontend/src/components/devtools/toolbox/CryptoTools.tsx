import Box from '@mui/material/Box';
import React, { useEffect, useState } from 'react';
import { Dices, Play } from 'lucide-react';
import { api } from '../../../services/api';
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

const HASH_ALGS = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA-512/224', 'SHA-512/256'];
const AES_MODES = ['AES - CBC', 'AES - GCM', 'AES - CTR', 'AES - CFB', 'AES - OFB', 'AES - ECB'];

function hexToBase64(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (!clean || clean.length % 2 !== 0) return '';
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function randomHex(byteLen: number): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ============================ Hash ============================ */

export const HashTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [uppercase, setUppercase] = useState(false);
  const [outFormat, setOutFormat] = useState<'hex' | 'base64'>('hex');
  const [results, setResults] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    if (!input) {
      setResults({});
      return;
    }
    void Promise.all(
      HASH_ALGS.map(async (alg) => {
        try {
          const res = await api.toolboxHash(alg, input);
          return [alg, res.error ? `错误: ${res.error}` : res.output] as const;
        } catch (e: unknown) {
          return [alg, `错误: ${e instanceof Error ? e.message : String(e)}`] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setResults(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [input]);

  const formatDigest = (hexVal: string) => {
    if (!hexVal || hexVal.startsWith('错误:')) return hexVal;
    if (outFormat === 'base64') return hexToBase64(hexVal);
    return uppercase ? hexVal.toUpperCase() : hexVal.toLowerCase();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={outFormat}
          onChange={(v) => setOutFormat(v as 'hex' | 'base64')}
          options={[
            { value: 'hex', label: 'Hex' },
            { value: 'base64', label: 'Base64' },
          ]}
        />
        {outFormat === 'hex' && <ToggleChip checked={uppercase} onChange={setUppercase} label="大写 UPPER" />}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton onClick={() => setInput('Askable API Debugging & MITM Proxy')} />
        <ClearButton onClick={() => setInput('')} />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.75rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '0 0 34%', minHeight: '110px' }}>
          <PaneHeader title="输入文本（实时计算全部算法）" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入要计算摘要的文本..." minHeight="90px" />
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
          <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.5rem' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {HASH_ALGS.map((alg) => {
                const val = formatDigest(results[alg] || '');
                return (
                  <Box
                    key={alg}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.625rem',
                      px: '0.625rem',
                      py: '0.45rem',
                      borderRadius: '0.25rem',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-input)',
                    }}
                  >
                    <Box sx={{ width: '96px', flexShrink: 0, fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      {alg}
                    </Box>
                    <Box
                      sx={{
                        flex: '1 1 0%',
                        minWidth: 0,
                        fontFamily: 'var(--font-mono)',
                        fontSize: 'var(--fs-lg)',
                        color: val ? 'var(--text-primary)' : 'var(--text-muted)',
                        wordBreak: 'break-all',
                      }}
                    >
                      {val || '—'}
                    </Box>
                    <CopyButton text={val} label="复制" />
                  </Box>
                );
              })}
            </Box>
          </Scrollbar>
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ HMAC ============================ */

export const HmacTool: React.FC = () => {
  const [algorithm, setAlgorithm] = useState('SHA-256');
  const [secret, setSecret] = useState('');
  const [input, setInput] = useState('');
  const [outFormat, setOutFormat] = useState<'hex' | 'base64'>('hex');
  const [uppercase, setUppercase] = useState(false);
  const [rawHex, setRawHex] = useState('');
  const [meta, setMeta] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!input && !secret) {
      setRawHex('');
      setMeta('');
      setError('');
      return;
    }
    void api.toolboxHmac(algorithm, secret, input).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setError(res.error);
        setRawHex('');
      } else {
        setError('');
        setRawHex(res.output);
        setMeta(res.meta || '');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [algorithm, secret, input]);

  const output = !rawHex
    ? ''
    : outFormat === 'base64'
    ? hexToBase64(rawHex)
    : uppercase
    ? rawHex.toUpperCase()
    : rawHex.toLowerCase();

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <Select value={algorithm} onValueChange={setAlgorithm}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '130px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HASH_ALGS.map((a) => (
              <SelectItem key={a} value={a}>{a}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SegmentControl
          value={outFormat}
          onChange={(v) => setOutFormat(v as 'hex' | 'base64')}
          options={[
            { value: 'hex', label: 'Hex' },
            { value: 'base64', label: 'Base64' },
          ]}
        />
        {outFormat === 'hex' && <ToggleChip checked={uppercase} onChange={setUppercase} label="大写 UPPER" />}
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() => {
            setSecret('my-hmac-secret');
            setInput('timestamp=1700000000&nonce=abc123');
          }}
        />
        <ClearButton
          onClick={() => {
            setSecret('');
            setInput('');
          }}
        />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.625rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Box component="span" sx={{ width: '72px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
            密钥 Key
          </Box>
          <TextInput
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="输入 HMAC Secret Key..."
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
          <IconBtn onClick={() => setSecret(randomHex(16))} title="生成随机密钥">
            <Dices size={14} />
          </IconBtn>
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title="消息内容" meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入要签名的文本..." />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '0 0 32%', minHeight: '90px' }}>
          <PaneHeader title="HMAC 输出" meta={meta} right={<CopyButton text={output} label="复制结果" />} />
          <MonoEditor value={output} readOnly placeholder="HMAC 签名结果..." minHeight="80px" />
        </Box>
      </Box>
    </Box>
  );
};

/* ============================ AES ============================ */

export const AesTool: React.FC = () => {
  const [operation, setOperation] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [mode, setMode] = useState('AES - CBC');
  const [encoding, setEncoding] = useState('base64');
  const [key, setKey] = useState('');
  const [iv, setIv] = useState('');
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [meta, setMeta] = useState('');
  const [error, setError] = useState('');

  const runAes = async () => {
    setError('');
    try {
      const res = await api.toolboxAES(operation, mode, key, iv, input, encoding);
      setMeta(res.meta || '');
      if (res.error) {
        setError(res.error);
        setOutput('');
      } else {
        setOutput(res.output);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <ToolToolbar>
        <SegmentControl
          value={operation}
          onChange={(v) => setOperation(v as 'encrypt' | 'decrypt')}
          options={[
            { value: 'encrypt', label: '加密 Encrypt' },
            { value: 'decrypt', label: '解密 Decrypt' },
          ]}
        />
        <Select value={mode} onValueChange={setMode}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '130px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AES_MODES.map((m) => (
              <SelectItem key={m} value={m}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={encoding} onValueChange={setEncoding}>
          <SelectTrigger sx={{ height: '38px', borderRadius: '0.375rem', width: '100px', fontSize: 'var(--fs-lg)' }}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="base64">Base64</SelectItem>
            <SelectItem value="hex">Hex</SelectItem>
            <SelectItem value="raw">Raw</SelectItem>
          </SelectContent>
        </Select>
        <ToolBtn primary onClick={() => void runAes()}>
          <Play size={12} />
          <span>{operation === 'encrypt' ? '执行加密' : '执行解密'}</span>
        </ToolBtn>
        <Box sx={{ flex: '1 1 0%' }} />
        <SampleButton
          onClick={() => {
            setOperation('encrypt');
            setMode('AES - CBC');
            setKey('1234567890123456');
            setIv('1234567890123456');
            setInput('{"hello":"askable"}');
          }}
        />
        <SwapButton
          disabled={!output}
          onClick={() => {
            setInput(output);
            setOutput('');
            setOperation((o) => (o === 'encrypt' ? 'decrypt' : 'encrypt'));
          }}
        />
        <ClearButton
          onClick={() => {
            setInput('');
            setOutput('');
            setError('');
            setMeta('');
          }}
        />
      </ToolToolbar>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, gap: '0.55rem', p: '0.875rem' }}>
        <Box sx={{ display: 'flex', gap: '0.625rem', flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: '1 1 260px' }}>
            <Box component="span" sx={{ width: '64px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
              密钥 Key
            </Box>
            <TextInput
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="16/24/32 字节或任意口令"
              sx={{
                flex: '1 1 0%',
                height: '38px',
                px: '0.5rem',
                borderRadius: '0.25rem',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-input)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--fs-lg)',
              }}
            />
            <IconBtn onClick={() => setKey(randomHex(8))} title="生成 16 字符随机密钥">
              <Dices size={14} />
            </IconBtn>
          </Box>
          {mode !== 'AES - ECB' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: '1 1 260px' }}>
              <Box component="span" sx={{ width: '64px', flexShrink: 0, fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
                IV / Nonce
              </Box>
              <TextInput
                value={iv}
                onChange={(e) => setIv(e.target.value)}
                placeholder="留空则自动生成并附在密文前"
                sx={{
                  flex: '1 1 0%',
                  height: '38px',
                  px: '0.5rem',
                  borderRadius: '0.25rem',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-input)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--fs-lg)',
                }}
              />
              <IconBtn onClick={() => setIv(randomHex(mode === 'AES - GCM' ? 6 : 8))} title="生成随机 IV">
                <Dices size={14} />
              </IconBtn>
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader title={operation === 'encrypt' ? '明文输入' : '密文输入'} meta={byteLengthMeta(input)} />
          <MonoEditor value={input} onChange={setInput} placeholder="输入内容..." minHeight="100px" />
        </Box>
        <ErrorBanner error={error} />
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0 }}>
          <PaneHeader
            title={operation === 'encrypt' ? '密文输出' : '明文输出'}
            meta={meta || byteLengthMeta(output)}
            right={<CopyButton text={output} label="复制结果" />}
          />
          <MonoEditor value={output} readOnly placeholder="点击上方「执行」按钮计算结果..." minHeight="100px" />
        </Box>
      </Box>
    </Box>
  );
};
