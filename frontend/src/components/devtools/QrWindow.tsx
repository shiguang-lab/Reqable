import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { ChevronDown, Download, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ICON_SM } from '../../designsystem/iconSizes';
import { useAppStore } from '../../store/appStore';
import { ColoredURL } from '../atoms/ColoredURL';
import { TextArea } from '../ui';

type EccLevel = 'L' | 'M' | 'Q' | 'H';

const ECC_LABEL: Record<EccLevel, string> = {
  L: 'Low',
  M: 'Medium',
  Q: 'Quartile',
  H: 'High',
};

const MAX_LEN = 512;

/** Shared QR generator body (official layout: 输入 / 容错率 / 下载 / 预览). */
export const QrPanel: React.FC<{ initialUrl: string }> = ({ initialUrl }) => {
  const themeMode = useAppStore((s) => s.prefs.themeMode);
  const [text, setText] = useState(initialUrl.slice(0, MAX_LEN));
  const [ecc, setEcc] = useState<EccLevel>('M');
  const [eccOpen, setEccOpen] = useState(false);
  const [dataUrl, setDataUrl] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setText(initialUrl.slice(0, MAX_LEN));
  }, [initialUrl]);

  useEffect(() => {
    const value = text.trim();
    if (!value) {
      setDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(value, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: ecc,
      color: { dark: '#111111', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [text, ecc]);

  const count = useMemo(() => `${text.length}/${MAX_LEN}`, [text.length]);

  const downloadPng = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'qrcode.png';
    a.click();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, color: 'var(--text-primary)' }}>
      <Box sx={{ flex: '0 0 38%', minHeight: 120, display: 'flex', flexDirection: 'column', px: '16px', pt: '4px', pb: '10px' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: '8px' }}>
          <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>输入</Box>
          <ButtonBase
            type="button"
            title="清空"
            onClick={() => setText('')}
            sx={{
              height: 24,
              width: 24,
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <Trash2 size={ICON_SM} />
          </ButtonBase>
        </Box>
        <Box
          sx={{
            position: 'relative',
            flex: 1,
            minHeight: 0,
            borderRadius: '6px',
            border: '1px solid #424244',
            backgroundColor: '#2B2B2B',
            overflow: 'hidden',
          }}
        >
          <Box
            ref={mirrorRef}
            aria-hidden
            sx={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
              p: '10px 12px 28px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
              lineHeight: 1.55,
            }}
          >
            {text ? (
              <ColoredURL url={text} themeMode={themeMode} fontSize="var(--fs-lg)" />
            ) : (
              <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                输入要生成二维码的内容
              </Box>
            )}
          </Box>
          <TextArea
            ref={inputRef}
            value={text}
            placeholder=""
            spellCheck={false}
            onChange={(e) => setText(e.target.value.slice(0, MAX_LEN))}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (mirrorRef.current) {
                mirrorRef.current.scrollTop = el.scrollTop;
                mirrorRef.current.scrollLeft = el.scrollLeft;
              }
            }}
            sx={{
              position: 'relative',
              zIndex: 1,
              height: '100%',
              width: '100%',
              border: 'none',
              backgroundColor: 'transparent',
              p: '10px 12px 28px',
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--fs-lg)',
              lineHeight: 1.55,
              color: 'transparent',
              caretColor: 'var(--text-primary)',
              resize: 'none',
              outline: 'none',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              WebkitTextFillColor: 'transparent',
            }}
          />
          <Box
            sx={{
              position: 'absolute',
              right: 10,
              bottom: 8,
              zIndex: 2,
              fontSize: 'var(--fs-sm)',
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              pointerEvents: 'none',
            }}
          >
            {count}
          </Box>
        </Box>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', px: '16px', pb: '16px' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: '10px' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }}>
            <Box component="span" sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-base)', flexShrink: 0 }}>
              容错率
            </Box>
            <ButtonBase
              type="button"
              onClick={() => setEccOpen((v) => !v)}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: 28,
                px: '4px',
                borderRadius: '4px',
                color: 'var(--text-primary)',
                fontSize: 'var(--fs-base)',
                '&:hover': { backgroundColor: 'var(--bg-hover)' },
              }}
            >
              <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{ECC_LABEL[ecc]}</Box>
              <ChevronDown size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            </ButtonBase>
            {eccOpen && (
              <Box
                sx={{
                  position: 'absolute',
                  top: '32px',
                  left: 0,
                  zIndex: 30,
                  width: '140px',
                  borderRadius: '6px',
                  border: '1px solid #48484a',
                  backgroundColor: '#363636',
                  boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
                  py: '4px',
                }}
              >
                {(Object.keys(ECC_LABEL) as EccLevel[]).map((k) => (
                  <ButtonBase
                    key={k}
                    type="button"
                    onClick={() => {
                      setEcc(k);
                      setEccOpen(false);
                    }}
                    sx={{
                      display: 'flex',
                      width: '100%',
                      height: '30px',
                      justifyContent: 'flex-start',
                      px: '12px',
                      fontSize: 'var(--fs-base)',
                      color: ecc === k ? 'var(--accent)' : 'var(--text-primary)',
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    {ECC_LABEL[k]}
                  </ButtonBase>
                ))}
              </Box>
            )}
          </Box>
          <ButtonBase
            type="button"
            title="下载"
            disabled={!dataUrl}
            onClick={downloadPng}
            sx={{
              height: 28,
              width: 28,
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              '&.Mui-disabled': { opacity: 0.4 },
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <Download size={ICON_SM} />
          </ButtonBase>
        </Box>
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '6px',
            border: '1px solid #424244',
            backgroundColor: '#2B2B2B',
          }}
        >
          {dataUrl ? (
            <Box
              component="img"
              src={dataUrl}
              alt="QR"
              sx={{ width: 220, height: 220, backgroundColor: '#d8d8d8', p: '12px', borderRadius: '4px' }}
            />
          ) : (
            <Box sx={{ color: 'var(--text-muted)', fontSize: 'var(--fs-base)' }}>暂无内容</Box>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/** @deprecated Prefer in-app ViewQrModal; kept for optional standalone routes. */
export const QrWindow: React.FC<{ initialUrl: string }> = ({ initialUrl }) => (
  <Box sx={{ height: '100vh', width: '100vw', backgroundColor: '#363636' }}>
    <QrPanel initialUrl={initialUrl} />
  </Box>
);
