import Box from '@mui/material/Box';
import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Scrollbar } from '../ui';

const HEX_NIBBLE = new Int8Array(128).fill(-1);
for (let c = 48; c <= 57; c++) HEX_NIBBLE[c] = c - 48; // '0'-'9'
for (let c = 65; c <= 70; c++) HEX_NIBBLE[c] = c - 55; // 'A'-'F'
for (let c = 97; c <= 102; c++) HEX_NIBBLE[c] = c - 87; // 'a'-'f'

const HEX_BYTE_TABLE: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0')
);

const ASCII_CHAR_TABLE: string[] = Array.from({ length: 256 }, (_, i) =>
  i >= 0x20 && i <= 0x7e ? String.fromCharCode(i) : '.'
);

const sharedTextEncoder = new TextEncoder();

/**
 * Parse Go `hex.Dump` formatted text (or plain space-separated hex bytes) back into raw bytes
 * in a single fast charCode pass without regex or string splits.
 * Example line:
 * `00000000  1f 8b 08 00 00 00 00 00  00 ff ed 54 cd 6e db 30  |...........T.n.0|`
 */
export function parseHexDumpBytes(hexDump?: string): Uint8Array {
  if (!hexDump) return new Uint8Array(0);
  const len = hexDump.length;
  // Upper-bound estimate: each byte takes at least 2 chars + 1 space (or ~4.5 chars in hex.Dump).
  const buf = new Uint8Array(Math.ceil(len / 2));
  let outLen = 0;
  let pos = 0;

  while (pos < len) {
    // Skip leading whitespace on line
    while (pos < len) {
      const ch = hexDump.charCodeAt(pos);
      if (ch === 32 || ch === 9 || ch === 13 || ch === 10) pos++;
      else break;
    }
    if (pos >= len) break;

    // Find end of current line
    let lineEnd = hexDump.indexOf('\n', pos);
    if (lineEnd === -1) lineEnd = len;
    const rawEnd = lineEnd > pos && hexDump.charCodeAt(lineEnd - 1) === 13 ? lineEnd - 1 : lineEnd;

    // Check if line starts with 6..16 hex chars followed by whitespace (hex.Dump offset prefix)
    let p = pos;
    let hexPrefixLen = 0;
    while (p < rawEnd && hexPrefixLen <= 16) {
      const ch = hexDump.charCodeAt(p);
      if (ch < 128 && HEX_NIBBLE[ch] >= 0) {
        hexPrefixLen++;
        p++;
      } else {
        break;
      }
    }
    if (hexPrefixLen >= 6 && p < rawEnd && (hexDump.charCodeAt(p) === 32 || hexDump.charCodeAt(p) === 9)) {
      pos = p;
    }

    // Parse 2-digit hex byte tokens until '|' or end of line
    while (pos < rawEnd) {
      const c0 = hexDump.charCodeAt(pos);
      if (c0 === 124) break; // '|' starts ASCII column
      if (c0 === 32 || c0 === 9) {
        pos++;
        continue;
      }
      if (pos + 1 >= rawEnd) break;
      const c1 = hexDump.charCodeAt(pos + 1);
      const hi = c0 < 128 ? HEX_NIBBLE[c0] : -1;
      const lo = c1 < 128 ? HEX_NIBBLE[c1] : -1;
      if (hi < 0 || lo < 0) break;
      const after = pos + 2 < rawEnd ? hexDump.charCodeAt(pos + 2) : 32;
      if (after !== 32 && after !== 9 && after !== 124) break;
      buf[outLen++] = (hi << 4) | lo;
      pos += 2;
    }

    pos = lineEnd + 1;
  }

  return buf.subarray(0, outLen);
}

/**
 * Combine raw HTTP headers from `rawText` with `bodyHex` bytes (if present)
 * to produce full raw HTTP bytes for the Raw -> Hex tab.
 */
export function buildRawHttpBytes(rawText?: string, bodyHex?: string): Uint8Array {
  const bodyBytes = parseHexDumpBytes(bodyHex);

  if (!rawText) {
    return bodyBytes;
  }

  if (bodyBytes.length > 0) {
    const crlfBoundary = rawText.indexOf('\r\n\r\n');
    const lfBoundary = rawText.indexOf('\n\n');
    let headEnd = -1;
    if (crlfBoundary >= 0) {
      headEnd = crlfBoundary + 4;
    } else if (lfBoundary >= 0) {
      headEnd = lfBoundary + 2;
    }
    if (headEnd >= 0) {
      const headBytes = sharedTextEncoder.encode(rawText.slice(0, headEnd));
      const merged = new Uint8Array(headBytes.length + bodyBytes.length);
      merged.set(headBytes, 0);
      merged.set(bodyBytes, headBytes.length);
      return merged;
    }
  }

  return sharedTextEncoder.encode(rawText);
}

export function formatBytesToHexDump(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const end = Math.min(offset + 16, bytes.length);
    const addr = offset.toString(16).padStart(8, '0');
    let left = '';
    let right = '';
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      const idx = offset + i;
      if (idx < end) {
        const b = bytes[idx];
        const h = HEX_BYTE_TABLE[b];
        if (i < 8) left += (i > 0 ? ' ' : '') + h;
        else right += (i > 8 ? ' ' : '') + h;
        ascii += ASCII_CHAR_TABLE[b];
      } else {
        if (i < 8) left += (i > 0 ? ' ' : '') + '  ';
        else right += (i > 8 ? ' ' : '') + '  ';
      }
    }
    lines.push(`${addr}  ${left}  ${right}  |${ascii}|`);
  }
  return lines.join('\n');
}

interface HexViewerProps {
  bytes: Uint8Array;
  searchQuery?: string;
  themeMode: 'dark' | 'light' | 'system';
}

const ROW_STYLE: React.CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  display: 'flex',
  height: 21,
  width: '100%',
  alignItems: 'center',
  paddingLeft: 10,
  paddingRight: 10,
  lineHeight: '21px',
};

const HEX_GROUP_STYLE: React.CSSProperties = {
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  paddingLeft: 8,
  paddingRight: 8,
};

const ASCII_GROUP_STYLE: React.CSSProperties = {
  display: 'flex',
  flexShrink: 0,
  alignItems: 'center',
  paddingLeft: 16,
};

const HEX_CELL_BASE: React.CSSProperties = {
  display: 'inline-block',
  width: 22,
  borderRadius: 2,
  textAlign: 'center',
  fontVariantNumeric: 'tabular-nums',
};

const ASCII_CELL_BASE: React.CSSProperties = {
  display: 'inline-block',
  width: 8.5,
  borderRadius: 2,
  textAlign: 'center',
};

interface HexRowProps {
  rowIndex: number;
  offset: number;
  bytes: Uint8Array;
  isDark: boolean;
  hoveredCol: number;
  top: number;
  onHoverByte: (row: number, col: number) => void;
  onLeaveByte: () => void;
}

const HexRow = React.memo<HexRowProps>(
  ({ rowIndex, offset, bytes, isDark, hoveredCol, top, onHoverByte, onLeaveByte }) => {
    const end = Math.min(offset + 16, bytes.length);
    const sliceLen = end - offset;
    const isHoveredRow = hoveredCol >= 0;
    const addr = offset.toString(16).padStart(8, '0');

    const hexCells: React.ReactNode[] = [];
    const asciiCells: React.ReactNode[] = [];

    for (let col = 0; col < 16; col++) {
      const hasByte = col < sliceLen;
      const b = hasByte ? bytes[offset + col] : 0;
      const isActiveCell = hoveredCol === col;
      hexCells.push(
        <span
          key={col}
          onMouseEnter={hasByte ? () => onHoverByte(rowIndex, col) : undefined}
          onMouseLeave={hasByte ? onLeaveByte : undefined}
          style={{
            ...HEX_CELL_BASE,
            marginRight: col === 7 ? 8 : undefined,
            userSelect: hasByte ? undefined : 'none',
            color: isActiveCell
              ? 'var(--accent)'
              : !hasByte || b === 0
                ? 'var(--text-muted)'
                : 'var(--text-primary)',
            backgroundColor: isActiveCell ? 'var(--accent-soft)' : undefined,
            fontWeight: isActiveCell ? 600 : undefined,
          }}
        >
          {hasByte ? HEX_BYTE_TABLE[b] : '  '}
        </span>
      );

      if (hasByte) {
        const printable = b >= 0x20 && b <= 0x7e;
        asciiCells.push(
          <span
            key={col}
            onMouseEnter={() => onHoverByte(rowIndex, col)}
            onMouseLeave={onLeaveByte}
            style={{
              ...ASCII_CELL_BASE,
              color: isActiveCell
                ? 'var(--accent)'
                : printable
                  ? isDark
                    ? '#7ec67e'
                    : '#15803d'
                  : 'var(--text-muted)',
              backgroundColor: isActiveCell ? 'var(--accent-soft)' : undefined,
              fontWeight: isActiveCell ? 600 : undefined,
            }}
          >
            {ASCII_CHAR_TABLE[b]}
          </span>
        );
      }
    }

    return (
      <div
        style={{
          ...ROW_STYLE,
          transform: `translateY(${top}px)`,
          backgroundColor: isHoveredRow ? 'var(--bg-hover)' : undefined,
        }}
      >
        <span
          style={{
            width: 76,
            flexShrink: 0,
            userSelect: 'none',
            paddingRight: 12,
            fontVariantNumeric: 'tabular-nums',
            color: isDark ? '#5fa8e8' : '#0369a1',
          }}
        >
          {addr}
        </span>
        <div style={HEX_GROUP_STYLE}>{hexCells}</div>
        <div style={ASCII_GROUP_STYLE}>{asciiCells}</div>
      </div>
    );
  }
);
HexRow.displayName = 'HexRow';

export const HexViewer: React.FC<HexViewerProps> = ({ bytes, searchQuery, themeMode }) => {
  const scrollRef = useRef<HTMLElement | null>(null);
  const [hoverPos, setHoverPos] = useState<{ row: number; col: number } | null>(null);

  const totalRows = Math.ceil(bytes.length / 16);

  const matchedOffsets = useMemo(() => {
    const q = searchQuery?.trim().toLowerCase();
    if (!q) return null;
    const out: number[] = [];
    for (let r = 0; r < totalRows; r++) {
      const offset = r * 16;
      const end = Math.min(offset + 16, bytes.length);
      if (offset.toString(16).padStart(8, '0').includes(q)) {
        out.push(offset);
        continue;
      }
      let hexLine = '';
      let asciiLine = '';
      for (let i = offset; i < end; i++) {
        const b = bytes[i];
        hexLine += (i > offset ? ' ' : '') + HEX_BYTE_TABLE[b];
        asciiLine += ASCII_CHAR_TABLE[b];
      }
      if (hexLine.includes(q) || asciiLine.toLowerCase().includes(q)) {
        out.push(offset);
      }
    }
    return out;
  }, [bytes, totalRows, searchQuery]);

  const rowCount = matchedOffsets ? matchedOffsets.length : totalRows;

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 21,
    overscan: 12,
  });

  const handleHoverByte = React.useCallback((row: number, col: number) => {
    setHoverPos({ row, col });
  }, []);

  const handleLeaveByte = React.useCallback(() => {
    setHoverPos(null);
  }, []);

  if (bytes.length === 0) {
    return (
      <Box sx={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', p: '1rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
        无 Hex 数据
      </Box>
    );
  }

  const isDark =
    themeMode === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
      : themeMode === 'dark';

  return (
    <Scrollbar
      ref={scrollRef}
      defer={false}
      sx={{ userSelect: 'text', height: '100%', width: '100%', backgroundColor: 'var(--bg-panel)', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-base)' }}
    >
      <Box sx={{ position: 'relative', width: '100%', height: rowVirtualizer.getTotalSize(), minWidth: 660 }}>
        {rowVirtualizer.getVirtualItems().map((vRow) => {
          const offset = matchedOffsets ? matchedOffsets[vRow.index] : vRow.index * 16;
          return (
            <HexRow
              key={offset}
              rowIndex={vRow.index}
              offset={offset}
              bytes={bytes}
              isDark={isDark}
              hoveredCol={hoverPos?.row === vRow.index ? hoverPos.col : -1}
              top={vRow.start}
              onHoverByte={handleHoverByte}
              onLeaveByte={handleLeaveByte}
            />
          );
        })}
      </Box>
    </Scrollbar>
  );
};
