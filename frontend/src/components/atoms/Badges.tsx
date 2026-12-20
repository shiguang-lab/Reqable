import { ICON_SM, ICON_MD } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React from 'react';
import { GLYPH, AskableGlyph } from './AskableIcons';
import { CaptureState, MediaCategory } from '../../types/models';

export const ACCENT_PRESETS: { name: string; color: string }[] = [
  { name: 'Askable Orange', color: '#E87D1E' },
  { name: 'Vibrant Pink', color: '#EC4899' },
  { name: 'Emerald Green', color: '#22C55E' },
  { name: 'Azure Blue', color: '#3B82F6' },
  { name: 'Indigo', color: '#6366F1' },
  { name: 'Royal Purple', color: '#A855F7' },
  { name: 'Cyan', color: '#06B6D4' },
  { name: 'Teal', color: '#14B8A6' },
  { name: 'Crimson', color: '#EF4444' },
  { name: 'Amber', color: '#EAB308' },
  { name: 'Slate', color: '#64748B' },
];

export function methodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'var(--method-get)';
    case 'POST':
      return 'var(--method-post)';
    case 'PUT':
      return 'var(--method-put)';
    case 'DELETE':
      return 'var(--method-delete)';
    case 'PATCH':
      return 'var(--method-patch)';
    default:
      return 'var(--method-other)';
  }
}

/** HTTP method colors as shown in Askable's method dropdown. */
export function selectMethodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return '#89ca72';
    case 'POST':
      return '#daa956';
    case 'PUT':
      return '#607fea';
    case 'PATCH':
      return '#c668a9';
    case 'DELETE':
      return '#d44539';
    case 'HEAD':
      return '#5ec8c0';
    case 'OPTIONS':
      return '#bba9f1';
    case 'ANY':
      return 'var(--text-primary)';
    default:
      return 'var(--text-primary)';
  }
}

export function statusColor(code: number): string {
  if (code <= 0) return 'var(--text-muted)';
  if (code < 200) return 'var(--status-1xx)';
  if (code < 300) return 'var(--status-2xx)';
  if (code < 400) return 'var(--status-3xx)';
  if (code < 500) return 'var(--status-4xx)';
  return 'var(--status-5xx)';
}

export const MethodText: React.FC<{ method: string; inverted?: boolean }> = ({ method, inverted }) => (
  <Box component="span"
    sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' , color: inverted ? '#ffffff' : methodColor(method), fontWeight: 600, fontSize: 'var(--fs-sm)', letterSpacing: '0.01em'
    }}>
    {method}
  </Box>
);

function methodPillColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return '#49a753';
    case 'POST':
      return '#e39b24';
    case 'PUT':
      return '#3b82f6';
    case 'DELETE':
      return '#e05252';
    case 'PATCH':
      return '#a855f7';
    default:
      return '#0891b2';
  }
}

function statusPillColor(code: number): string {
  if (code < 200) return '#52525b';
  if (code < 300) return '#49a753';
  if (code < 400) return '#3b82f6';
  if (code < 500) return '#e39b24';
  return '#e05252';
}

export const MethodPill: React.FC<{ method: string }> = ({ method }) => (
  <Box component="span"
    sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' , background: methodPillColor(method), color: '#fff', fontSize: 'var(--fs-xs)', fontWeight: 700, padding: '1px 7px', borderRadius: 4, lineHeight: '16px', display: 'inline-block'
    }}>
    {method}
  </Box>
);

export const StatusPill: React.FC<{ code: number }> = ({ code }) => {
  if (!code) return null;
  return (
    <Box component="span"
      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' , background: statusPillColor(code), color: '#fff', fontSize: 'var(--fs-xs)', fontWeight: 700, padding: '1px 7px', borderRadius: 4, lineHeight: '16px', display: 'inline-block'
      }}>
      {code}
    </Box>
  );
};

export function formatProtocolLabel(protocol?: string): string {
  if (!protocol) return '';
  const lp = protocol.trim().toLowerCase();
  if (lp === 'h2' || lp.startsWith('http/2')) return 'HTTP/2';
  if (lp === 'h3' || lp.startsWith('http/3')) return 'HTTP/3';
  if (lp.startsWith('http/1.1')) return 'HTTP/1.1';
  if (lp.startsWith('http/1.0')) return 'HTTP/1.0';
  return protocol;
}

export const ProtocolPill: React.FC<{ protocol: string }> = ({ protocol }) => {
  if (!protocol) return null;
  const label = formatProtocolLabel(protocol);
  return (
    <Box component="span"
      sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' , background: '#49a753', color: '#fff', fontSize: 'var(--fs-xs)', fontWeight: 600, padding: '1px 7px', borderRadius: 4, lineHeight: '16px', display: 'inline-block'
      }}>
      {label}
    </Box>
  );
};

export const MediaIcon: React.FC<{
  category: MediaCategory;
  method?: string;
  state?: CaptureState;
  statusCode?: number;
  size?: number;
  inverted?: boolean;
}> = ({ category, method, state, statusCode, size = ICON_SM, inverted }) => {
  const color = inverted ? '#ffffff' : 'var(--text-primary)';
  if (method && method.toUpperCase() === 'CONNECT') {
    const connected = state === 'completed' || (typeof statusCode === 'number' && statusCode >= 200 && statusCode < 400);
    return (
      <AskableGlyph
        code={connected ? GLYPH.CONNECT_LOCK : GLYPH.CONNECT_BYPASS}
        size={size}
        sx={{ color: inverted ? '#ffffff' : connected ? 'var(--text-primary)' : 'var(--text-secondary)' }}
      />
    );
  }
  switch (category) {
    case 'json':
      return <AskableGlyph code={GLYPH.MEDIA_JSON} size={size} sx={{ color }} />;
    case 'xml':
      return <AskableGlyph code={GLYPH.MEDIA_XML} size={size} sx={{ color }} />;
    case 'html':
      return <AskableGlyph code={GLYPH.MEDIA_HTML} size={size} sx={{ color }} />;
    case 'js':
      return <AskableGlyph code={GLYPH.MEDIA_JS} size={size} sx={{ color }} />;
    case 'css':
      return <AskableGlyph code={GLYPH.MEDIA_CSS} size={size} sx={{ color }} />;
    case 'text':
      return <AskableGlyph code={GLYPH.MEDIA_TEXT} size={size} sx={{ color }} />;
    case 'image':
      return <AskableGlyph code={GLYPH.MEDIA_IMAGE} size={size} sx={{ color }} />;
    case 'media':
      return <AskableGlyph code={GLYPH.MEDIA_VIDEO} size={size} sx={{ color }} />;
    case 'binary':
      return <AskableGlyph code={GLYPH.MEDIA_BINARY} size={size} sx={{ color }} />;
    case 'websocket':
      return <AskableGlyph code={GLYPH.MEDIA_WS} size={size} sx={{ color }} />;
    case 'grpc':
      return <AskableGlyph code={GLYPH.MEDIA_GRPC} size={size} sx={{ color }} />;
    default:
      return <AskableGlyph code={GLYPH.MEDIA_WEB} size={size} sx={{ color }} />;
  }
};

const APP_LOGO_PALETTE = [
  '#2563eb', // blue
  '#0d9488', // teal
  '#7c3aed', // violet
  '#db2777', // pink
  '#d97706', // amber
  '#059669', // emerald
  '#4f46e5', // indigo
  '#dc2626', // red
  '#0284c7', // sky
  '#9333ea', // purple
];

function formatAppLogoPlaceholder(label: string): { text: string; bg: string } {
  const trimmed = label.trim();
  if (!trimmed) {
    return { text: '?', bg: APP_LOGO_PALETTE[0] };
  }

  let hash = 0;
  const lower = trimmed.toLowerCase();
  for (let i = 0; i < lower.length; i += 1) {
    hash = (hash * 31 + lower.charCodeAt(i)) >>> 0;
  }
  const bg = APP_LOGO_PALETTE[hash % APP_LOGO_PALETTE.length];

  const firstChar = Array.from(trimmed)[0] ?? '';
  if (firstChar.charCodeAt(0) > 127) {
    return { text: firstChar, bg };
  }

  const parts = trimmed.split(/[\s._-]+/).filter((p) => p.length > 0);
  if (parts.length >= 2) {
    const a = parts[0].replace(/[^a-zA-Z0-9]/g, '')[0] ?? parts[0][0];
    const b = parts[1].replace(/[^a-zA-Z0-9]/g, '')[0] ?? parts[1][0];
    if (a && b) {
      return { text: (a + b).toUpperCase(), bg };
    }
  }

  const camelMatches = trimmed.match(/[A-Z]/g);
  if (camelMatches && camelMatches.length >= 2) {
    const first = trimmed[0].toUpperCase();
    const second = camelMatches[0] === first ? camelMatches[1] : camelMatches[0];
    return { text: first + second, bg };
  }

  const alnum = trimmed.replace(/[^a-zA-Z0-9]/g, '');
  const shortText = (alnum || trimmed).slice(0, 2).toUpperCase();
  return { text: shortText, bg };
}

export const AppRealIcon: React.FC<{ icon?: string; name?: string; size?: number }> = ({
  icon,
  name,
  size = ICON_MD,
}) => {
  if (icon && icon.startsWith('data:image/')) {
    return (
      <Box component="img"
        src={icon}
        alt={name || ''}
        width={size}
        height={size}
        sx={{ flexShrink: 0, borderRadius: '3px', objectFit: 'contain' }}
        draggable={false}
      />
    );
  }
  if (icon && icon.startsWith('text:')) {
    const label = icon.slice('text:'.length).trim() || name || '';
    const { text, bg } = formatAppLogoPlaceholder(label);
    const isSingle = Array.from(text).length <= 1;
    const fontSize = isSingle
      ? Math.max(8, Math.round(size * 0.58))
      : Math.max(7, Math.round(size * 0.44));
    return (
      <Box
        component="span"
        sx={{
          display: 'inline-flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          borderRadius: '4px',
          backgroundColor: bg,
          color: '#ffffff',
          fontSize: `${fontSize}px`,
          fontWeight: 700,
          lineHeight: 1,
          letterSpacing: isSingle ? 0 : '-0.03em',
          userSelect: 'none',
          boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.16)',
        }}
        aria-hidden="true"
      >
        {text}
      </Box>
    );
  }
  return (
    <Box component="span"
      sx={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: '3px', border: '1px solid var(--border-subtle)', borderColor: '#525256', backgroundColor: '#363639', width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={Math.max(10, size - 4)} height={Math.max(10, size - 4)} viewBox="0 0 12 12" fill="none">
        <rect x="1" y="2" width="10" height="8" rx="1.2" fill="#46464a" />
        <rect x="1" y="2" width="10" height="2" rx="0.6" fill="#5ec269" fillOpacity="0.85" />
        <path d="M3 6.2L4.7 7.4L3 8.6" stroke="#d4d4d8" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5.7 8.6H8.3" stroke="#a1a1aa" strokeWidth="1" strokeLinecap="round" />
      </svg>
    </Box>
  );
};

export const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  title?: string;
  size?: 'sm' | 'md';
}> = ({ checked, onChange, title, size = 'sm' }) => {
  const w = size === 'sm' ? 28 : 34;
  const h = size === 'sm' ? 16 : 19;
  const knob = size === 'sm' ? 12 : 15;
  return (
    <ButtonBase
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      sx={{
        width: w,
        height: h,
        borderRadius: h,
        border: 'none',
        padding: 2,
        cursor: 'pointer',
        background: checked ? 'var(--accent)' : 'var(--border-strong)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        transition: 'background 0.15s ease',
        flexShrink: 0,
      }}
    >
      <Box component="span"
        sx={{
          width: knob,
          height: knob,
          borderRadius: '50%',
          background: '#fff',
          boxShadow: '0 1px 2px rgba(0,0,0,0.35)',
        }}
      />
    </ButtonBase>
  );
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
