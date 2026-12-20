import Box from '@mui/material/Box';
import { TextArea, TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useAppStore } from '../../store/appStore';
import { api } from '../../services/api';
import { AskableModal, AskableModalActionButton, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Scrollbar,
} from '../ui';

type ToolKind = 'transform' | 'hash' | 'hmac' | 'aes' | 'viewer' | 'generator';

interface ToolDef {
  id: string;
  name: string;
  kind: ToolKind;
  operation?: string;
  algorithm?: string;
  group: string;
}

const HASH_ALGS = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA-512/224', 'SHA-512/256'];
const AES_MODES = ['AES - CBC', 'AES - CFB', 'AES - CTR', 'AES - ECB', 'AES - OFB', 'AES - SIC', 'AES - GCM'];

const TOOLS: ToolDef[] = [
  ...['Base64', 'URL', 'JSON转义', 'Unicode'].flatMap((alg) => [
    { id: `tools.decode.${alg}`, name: `解码 ${alg}`, kind: 'transform' as const, operation: 'decode', algorithm: alg, group: '解码' },
    { id: `tools.encode.${alg}`, name: `编码 ${alg}`, kind: 'transform' as const, operation: 'encode', algorithm: alg, group: '编码' },
  ]),
  ...HASH_ALGS.map((alg) => ({ id: `tools.hash.${alg}`, name: alg, kind: 'hash' as const, algorithm: alg, group: 'Hash' })),
  ...HASH_ALGS.map((alg) => ({ id: `tools.hmac.${alg}`, name: alg, kind: 'hmac' as const, algorithm: alg, group: 'HMAC' })),
  ...AES_MODES.map((alg) => ({ id: `tools.encrypt.${alg}`, name: alg, kind: 'aes' as const, operation: 'encrypt', algorithm: alg, group: '加密' })),
  ...AES_MODES.map((alg) => ({ id: `tools.decrypt.${alg}`, name: alg, kind: 'aes' as const, operation: 'decrypt', algorithm: alg, group: '解密' })),
  ...['JSON', 'XML', 'Hex', '图片', '色彩'].map((alg) => ({ id: `tools.viewer.${alg}`, name: alg, kind: 'viewer' as const, algorithm: alg, group: '视图' })),
  { id: 'tools.timestamp', name: '时间戳', kind: 'generator', algorithm: 'timestamp', group: '生成器' },
  { id: 'tools.uuid', name: 'UUID', kind: 'generator', algorithm: 'uuid', group: '生成器' },
  { id: 'tools.regex', name: '正则表达式', kind: 'generator', algorithm: 'regex', group: '生成器' },
  { id: 'tools.qrcode', name: '二维码', kind: 'generator', algorithm: 'qrcode', group: '生成器' },
  { id: 'tools.ipLookup', name: 'IP查询', kind: 'generator', algorithm: 'ip', group: '生成器' },
];

const GROUPS = Array.from(new Set(TOOLS.map((t) => t.group)));

export const ToolboxModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.toolboxOpen);
  const toolId = useWorkspaceStore((s) => s.toolboxTool);
  const close = useWorkspaceStore((s) => s.closeToolbox);
  const openToolbox = useWorkspaceStore((s) => s.openToolbox);
  const showToast = useAppStore((s) => s.showToast);

  const [input, setInput] = useState('');
  const [key, setKey] = useState('');
  const [iv, setIv] = useState('');
  const [encoding, setEncoding] = useState('base64');
  const [output, setOutput] = useState('');
  const [meta, setMeta] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [regexFlags, setRegexFlags] = useState('g');

  const tool = useMemo(() => TOOLS.find((t) => t.id === toolId) ?? TOOLS[0], [toolId]);

  useEffect(() => {
    setOutput('');
    setMeta('');
    setQrDataUrl('');
  }, [toolId]);

  const run = async () => {
    try {
      if (tool.kind === 'transform') {
        const res = await api.toolboxTransform(tool.operation || 'encode', tool.algorithm || '', input);
        setOutput(res.error ? `错误：${res.error}` : res.output);
        setMeta(res.meta || '');
      } else if (tool.kind === 'hash') {
        const res = await api.toolboxHash(tool.algorithm || '', input);
        setOutput(res.error ? `错误：${res.error}` : res.output);
        setMeta(res.meta || '');
      } else if (tool.kind === 'hmac') {
        const res = await api.toolboxHmac(tool.algorithm || '', key, input);
        setOutput(res.error ? `错误：${res.error}` : res.output);
        setMeta(res.meta || '');
      } else if (tool.kind === 'aes') {
        const res = await api.toolboxAES(tool.operation || 'encrypt', tool.algorithm || '', key, iv, input, encoding);
        setOutput(res.error ? `错误：${res.error}` : res.output);
        setMeta([res.meta, res.error].filter(Boolean).join(' · '));
      } else if (tool.kind === 'viewer') {
        if (tool.algorithm === '图片') {
          const src = resolveImagePreviewSrc(input);
          if (src) {
            setQrDataUrl(src);
            setOutput(src);
            setMeta('图片预览已加载');
          } else {
            setQrDataUrl('');
            setOutput('请输入有效的图片 URL（http/https）、Data URL（data:image/...）或 Base64 图片数据');
            setMeta('图片预览');
          }
        } else {
          setQrDataUrl('');
          const res = formatViewer(tool.algorithm || '', input);
          setOutput(res);
          setMeta(`${tool.algorithm} 视图`);
        }
      } else if (tool.algorithm === 'timestamp') {
        const res = await api.toolboxTimestamp(input || String(Date.now()));
        setOutput(res.error ? `错误：${res.error}` : res.output);
        setMeta(res.meta || '');
      } else if (tool.algorithm === 'uuid') {
        const res = await api.toolboxUUID();
        setOutput(res.output);
        setMeta(res.meta || '');
      } else if (tool.algorithm === 'regex') {
        setOutput(matchRegex(input, key, regexFlags));
        setMeta('JavaScript RegExp');
      } else if (tool.algorithm === 'qrcode') {
        const url = await QRCode.toDataURL(input || 'https://example.com', { width: 240, margin: 1 });
        setQrDataUrl(url);
        setOutput(input);
        setMeta('二维码已生成');
      } else if (tool.algorithm === 'ip') {
        const res = await api.lookupIP(input);
        if (res.found) {
          const lines = [
            `IP：${res.ip}`,
            res.domain ? `域名：${res.domain}` : '',
            res.country ? `国家/地区：${res.country}${res.countryCode ? ` (${res.countryCode})` : ''}` : '',
            res.region ? `省份/地区：${res.region}` : '',
            res.city ? `城市：${res.city}` : '',
            res.isp ? `运营商：${res.isp}` : '',
            res.org ? `组织：${res.org}` : '',
            res.as ? `AS：${res.as}` : '',
            res.timezone ? `时区：${res.timezone}` : '',
          ].filter(Boolean);
          setOutput(lines.join('\n'));
          setMeta(res.ip);
        } else {
          setOutput(res.reason || '无查询结果');
          setMeta(res.ip || '');
        }
      }
    } catch (err: any) {
      setOutput(`错误：${err?.message ?? err}`);
    }
  };

  const copyOutput = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    showToast('结果已复制');
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={(v) => !v && close()}
      title="工具箱"
      width={760}
      height={560}
      bodySx={{ p: 0 }}
      footerRight={<AskableModalActionButton onClick={close}>关闭</AskableModalActionButton>}
    >
      <Box sx={{ display: 'flex', height: '100%', minHeight: 0 }}>
        <Scrollbar scrollX={false} defer={false} sx={{ width: '168px', flexShrink: 0, borderRight: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', py: '0.25rem' }}>
          {GROUPS.map((group) => (
            <Box key={group} sx={{ mb: '0.5rem' }}>
              <Box sx={{ px: '0.75rem', py: '0.25rem', fontSize: 'var(--fs-sm)', textTransform: 'uppercase', letterSpacing: '0.025em', color: 'var(--text-muted)' }}>{group}</Box>
              {TOOLS.filter((t) => t.group === group).map((item) => (
                <ButtonBase
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'tools.ipLookup') {
                      close();
                      useAppStore.getState().setViewModal({ kind: 'ip-lookup', query: '' });
                      return;
                    }
                    openToolbox(item.id);
                  }}
                  sx={[
                    {
                      display: 'flex',
                      width: '100%',
                      cursor: 'pointer',
                      alignItems: 'center',
                      padding: '5px 12px',
                      textAlign: 'left',
                      fontSize: 'var(--fs-base)',
                    },
                    item.id === tool.id
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                          color: 'var(--accent)',
                        }
                      : { color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } },
                  ]}
                >
                  {item.name}
                </ButtonBase>
              ))}
            </Box>
          ))}
        </Scrollbar>

        <Box sx={{ display: 'flex', minWidth: 0, flex: '1 1 0%', flexDirection: 'column', gap: '0.5rem', p: '1rem' }}>
          <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>{tool.name}</Box>
          {tool.kind === 'viewer' && tool.algorithm === '色彩' ? (
            <ColorViewer value={input} onChange={setInput} />
          ) : (
            <TextArea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={tool.kind === 'generator' && tool.algorithm === 'regex' ? '输入待匹配文本' : '输入内容'}
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', minHeight: '112px', flex: '1 1 0%', resize: 'none', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.625rem', fontSize: 'var(--fs-base)', lineHeight: '1.25rem', color: 'var(--text-primary)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
            />
          )}

          {tool.kind === 'hmac' && (
            <Field label="密钥" value={key} onChange={setKey} placeholder="HMAC key" />
          )}
          {tool.kind === 'aes' && (
            <>
              <Field label="密钥 / 口令" value={key} onChange={setKey} placeholder="16/24/32 字节，或任意口令" />
              <Field label="IV / Nonce" value={iv} onChange={setIv} placeholder="留空则自动生成并附在密文前" />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                输出格式
                <Select value={encoding} onValueChange={setEncoding}>
                  <SelectTrigger
                    sx={{ height: '1.75rem', width: 'auto', minWidth: '5rem', flexShrink: 0, borderRadius: '0.25rem', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', fontSize: 'var(--fs-base)' }}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="base64">Base64</SelectItem>
                    <SelectItem value="hex">Hex</SelectItem>
                    <SelectItem value="raw">Raw</SelectItem>
                  </SelectContent>
                </Select>
              </Box>
            </>
          )}
          {tool.algorithm === 'regex' && (
            <Field label="正则表达式 / _flags" value={key} onChange={setKey} placeholder="\\d+" />
          )}
          {tool.algorithm === 'regex' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
              flags
              <TextInput
                value={regexFlags}
                onChange={(e) => setRegexFlags(e.target.value)}
                sx={{ height: '1.75rem', width: '6rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
              />
            </Box>
          )}

          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ButtonBase
              type="button"
              onClick={() => void run()}
              sx={{ height: '1.75rem', cursor: 'pointer', borderRadius: '0.25rem', backgroundColor: 'var(--accent)', px: '0.75rem', fontSize: 'var(--fs-base)', fontWeight: 500, color: '#1b1b1c', '&:hover': { filter: 'brightness(110%)' } }}
            >
              执行
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => void copyOutput()}
              sx={{ height: '1.75rem', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.75rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
            >
              复制结果
            </ButtonBase>
            {meta && <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{meta}</Box>}
          </Box>

          {qrDataUrl && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: '0.5rem' }}>
              <Box
                component="img"
                src={qrDataUrl}
                alt={tool.algorithm === '图片' ? 'Image Preview' : 'QR Code'}
                sx={{
                  maxHeight: '220px',
                  maxWidth: '100%',
                  borderRadius: '0.25rem',
                  backgroundColor: tool.algorithm === '图片' ? 'var(--bg-panel-alt)' : '#ffffff',
                  p: '0.25rem',
                  objectFit: 'contain',
                }}
              />
            </Box>
          )}

          <TextArea
            value={output}
            readOnly
            placeholder="结果"
            sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', minHeight: '96px', flex: '1 1 0%', resize: 'none', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', p: '0.625rem', fontSize: 'var(--fs-base)', lineHeight: '1.25rem', color: 'var(--text-primary)', outline: 'none' }}
          />
        </Box>
      </Box>
    </AskableModal>
  );
};

const Field: React.FC<{ label: string; value: string; onChange: (v: string) => void; placeholder?: string }> = ({
  label,
  value,
  onChange,
  placeholder,
}) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
    <Box component="span" sx={{ width: '92px', flexShrink: 0, fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>{label}</Box>
    <TextInput
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
    />
  </Box>
);

const ColorViewer: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const hex = /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : '#eab242';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.75rem' }}>
      <TextInput type="color" value={hex} onChange={(e) => onChange(e.target.value)} sx={{ height: '4rem', width: '4rem', cursor: 'pointer', borderWidth: '0px', borderStyle: 'solid', backgroundColor: 'transparent' }} />
      <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', flex: '1 1 0%', fontSize: 'var(--fs-lg)' }}>
        <Box>{hex.toUpperCase()}</Box>
        <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          rgb({parseInt(hex.slice(1, 3), 16)}, {parseInt(hex.slice(3, 5), 16)}, {parseInt(hex.slice(5, 7), 16)})
        </Box>
      </Box>
    </Box>
  );
};

function resolveImagePreviewSrc(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^data:image\/[a-zA-Z0-9+.-]+;base64,/i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  const compact = s.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=]{16,}$/.test(compact)) {
    if (compact.startsWith('iVBORw0KGgo')) return `data:image/png;base64,${compact}`;
    if (compact.startsWith('/9j/')) return `data:image/jpeg;base64,${compact}`;
    if (compact.startsWith('R0lGOD')) return `data:image/gif;base64,${compact}`;
    if (compact.startsWith('UklGR')) return `data:image/webp;base64,${compact}`;
    if (compact.startsWith('PHN2Zy')) return `data:image/svg+xml;base64,${compact}`;
    return `data:image/png;base64,${compact}`;
  }
  return null;
}

function formatViewer(kind: string, input: string): string {
  try {
    if (kind === 'JSON') return JSON.stringify(JSON.parse(input), null, 2);
    if (kind === 'XML') {
      const padded = input.replace(/>\s*</g, '>\n<');
      return padded.split('\n').map((line, i) => `${'  '.repeat(Math.max(0, i % 6))}${line}`).join('\n');
    }
    if (kind === 'Hex') {
      return Array.from(new TextEncoder().encode(input))
        .map((b, i) => `${i % 16 === 0 ? `\n${i.toString(16).padStart(4, '0')}  ` : ''}${b.toString(16).padStart(2, '0')} `)
        .join('');
    }
    return input;
  } catch (err: any) {
    return `解析失败：${err?.message ?? err}`;
  }
}

function matchRegex(text: string, pattern: string, flags: string): string {
  try {
    const re = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g');
    const matches = Array.from(text.matchAll(re));
    if (matches.length === 0) return '无匹配';
    return matches.map((m, i) => `#${i + 1} [${m.index}] ${m[0]}`).join('\n');
  } catch (err: any) {
    return `正则错误：${err?.message ?? err}`;
  }
}
