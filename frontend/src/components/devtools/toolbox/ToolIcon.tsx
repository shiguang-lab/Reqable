import React from 'react';
import {
  Binary,
  Braces,
  CalendarClock,
  CaseSensitive,
  Clock,
  Code2,
  Database,
  FileCode2,
  FileDiff,
  FileText,
  Hash,
  Image as ImageIcon,
  KeyRound,
  Link2,
  MapPin,
  Palette,
  QrCode,
  ShieldPlus,
} from 'lucide-react';

export const ToolIcon: React.FC<{ toolId: string; size?: number; color?: string }> = ({
  toolId,
  size = 20,
  color = 'currentColor',
}) => {
  const lucideProps = { size, strokeWidth: 1.75, color };

  switch (toolId) {
    case 'base64':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <text x="8.5" y="17.5" fill={color} stroke="none" fontSize="9.5" fontWeight="700" fontFamily="monospace">B</text>
        </svg>
      );
    case 'url':
      return <Link2 {...lucideProps} />;
    case 'jwt':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7l3.2 10L10.5 9l3.3 8L17 7" />
          <path d="M16 17h4" />
        </svg>
      );
    case 'json-escape':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 5c-1.5 0-2 .8-2 2v3c0 1-.8 1.5-1.5 2 .7.5 1.5 1 1.5 2v3c0 1.2.5 2 2 2" />
          <path d="M16 5c1.5 0 2 .8 2 2v3c0 1 .8 1.5 1.5 2-.7.5-1.5 1-1.5 2v3c0 1.2-.5 2-2 2" />
          <line x1="10" y1="8" x2="14" y2="16" />
        </svg>
      );
    case 'unicode':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 5h12v7a6 6 0 0 1-12 0V5z" />
          <line x1="12" y1="8.5" x2="12" y2="14.5" />
          <line x1="9" y1="11.5" x2="15" y2="11.5" />
        </svg>
      );
    case 'radix':
      return <Binary {...lucideProps} />;
    case 'yaml-json':
      return <FileCode2 {...lucideProps} />;
    case 'hash':
      return <Hash {...lucideProps} />;
    case 'hmac':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="8" x2="15" y2="8" />
          <line x1="3" y1="14" x2="11" y2="14" />
          <line x1="8" y1="4" x2="6" y2="18" />
          <line x1="13" y1="4" x2="11.5" y2="13" />
          <rect x="13" y="13" width="8" height="7" rx="1.5" />
          <path d="M15 13v-2a2 2 0 0 1 4 0v2" />
        </svg>
      );
    case 'aes':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          <line x1="12" y1="13.5" x2="12" y2="17.5" />
          <line x1="10" y1="15.5" x2="14" y2="15.5" />
        </svg>
      );
    case 'password':
      return <ShieldPlus {...lucideProps} />;
    case 'rsa-pem':
      return <KeyRound {...lucideProps} />;
    case 'json':
      return <Braces {...lucideProps} />;
    case 'xml':
      return <Code2 {...lucideProps} />;
    case 'sql':
      return <Database {...lucideProps} />;
    case 'hex':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <text x="8.2" y="17.5" fill={color} stroke="none" fontSize="9.5" fontWeight="700" fontFamily="monospace">H</text>
        </svg>
      );
    case 'diff':
      return <FileDiff {...lucideProps} />;
    case 'markdown':
      return <FileText {...lucideProps} />;
    case 'image':
      return <ImageIcon {...lucideProps} />;
    case 'color':
      return <Palette {...lucideProps} />;
    case 'timestamp':
      return <Clock {...lucideProps} />;
    case 'uuid':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 4v6a4 4 0 0 0 8 0V4" />
          <circle cx="6" cy="4" r="1.5" />
          <circle cx="14" cy="4" r="1.5" />
          <path d="M10 14v3a3 3 0 0 0 6 0v-2" />
          <circle cx="16" cy="13" r="1.5" />
        </svg>
      );
    case 'regex':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6.5" cy="15.5" r="1.5" fill={color} stroke="none" />
          <line x1="14.5" y1="6" x2="14.5" y2="16" />
          <line x1="10.2" y1="8.5" x2="18.8" y2="13.5" />
          <line x1="18.8" y1="8.5" x2="10.2" y2="13.5" />
        </svg>
      );
    case 'qrcode':
      return <QrCode {...lucideProps} />;
    case 'ip':
      return <MapPin {...lucideProps} />;
    case 'cron':
      return <CalendarClock {...lucideProps} />;
    case 'text-case':
      return <CaseSensitive {...lucideProps} />;
    default:
      return <Braces {...lucideProps} />;
  }
};
