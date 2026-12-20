import Box from '@mui/material/Box';
import React from 'react';
import { TooltipProvider } from '../../ui/tooltip';
import { getToolMeta, normalizeToolId } from './toolCatalog';
import { ToolIcon } from './ToolIcon';
import { Base64Tool, JsonEscapeTool, JwtTool, RadixTool, UnicodeTool, UrlTool } from './EncodingTools';
import { AesTool, HashTool, HmacTool } from './CryptoTools';
import { ColorTool, DiffTool, HexTool, ImageTool, JsonTool, XmlTool } from './ViewerTools';
import { CronTool, IpTool, QrcodeTool, RegexTool, TimestampTool, UuidTool } from './UtilityTools';
import { MarkdownTool, PasswordTool, RsaPemTool, SqlFormatTool, TextCaseTool, YamlJsonTool } from './ExtraTools';

const ToolBody: React.FC<{ toolId: string }> = ({ toolId }) => {
  switch (toolId) {
    case 'base64':
      return <Base64Tool />;
    case 'url':
      return <UrlTool />;
    case 'jwt':
      return <JwtTool />;
    case 'json-escape':
      return <JsonEscapeTool />;
    case 'unicode':
      return <UnicodeTool />;
    case 'radix':
      return <RadixTool />;
    case 'yaml-json':
      return <YamlJsonTool />;
    case 'hash':
      return <HashTool />;
    case 'hmac':
      return <HmacTool />;
    case 'aes':
      return <AesTool />;
    case 'password':
      return <PasswordTool />;
    case 'rsa-pem':
      return <RsaPemTool />;
    case 'json':
      return <JsonTool />;
    case 'xml':
      return <XmlTool />;
    case 'sql':
      return <SqlFormatTool />;
    case 'hex':
      return <HexTool />;
    case 'diff':
      return <DiffTool />;
    case 'markdown':
      return <MarkdownTool />;
    case 'image':
      return <ImageTool />;
    case 'color':
      return <ColorTool />;
    case 'timestamp':
      return <TimestampTool />;
    case 'uuid':
      return <UuidTool />;
    case 'regex':
      return <RegexTool />;
    case 'qrcode':
      return <QrcodeTool />;
    case 'ip':
      return <IpTool />;
    case 'cron':
      return <CronTool />;
    case 'text-case':
      return <TextCaseTool />;
    default:
      return <Base64Tool />;
  }
};

/**
 * Independent native secondary-window shell for Toolbox utilities (`?window=tool&tool=...`).
 * Matches the main window and DetailWindow 30px macOS titlebar chrome.
 */
export const ToolWindow: React.FC<{ toolId: string }> = ({ toolId }) => {
  const canonicalId = normalizeToolId(toolId);
  const meta = getToolMeta(canonicalId);

  return (
    <TooltipProvider delayDuration={300}>
      <Box
        sx={{
          height: '100vh',
          width: '100vw',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-chrome)',
          color: 'var(--text-primary)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Box
          className="askable-drag"
          sx={{
            cursor: 'default',
            display: 'flex',
            height: '30px',
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            borderBottomWidth: '0.5px',
            borderBottomStyle: 'solid',
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-chrome)',
            fontSize: 'var(--fs-lg)',
            fontWeight: 500,
            color: 'var(--text-primary)',
          }}
        >
          <Box component="span" sx={{ pointerEvents: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <ToolIcon toolId={canonicalId} size={14} color="var(--accent)" />
            <span>{meta.title}</span>
          </Box>
        </Box>
        <Box sx={{ flex: '1 1 0%', minHeight: 0, backgroundColor: 'var(--bg-panel)', display: 'flex', flexDirection: 'column' }}>
          <ToolBody toolId={canonicalId} />
        </Box>
      </Box>
    </TooltipProvider>
  );
};
