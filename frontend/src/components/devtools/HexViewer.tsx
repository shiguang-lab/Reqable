import Box from '@mui/material/Box';
import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Scrollbar } from '../ui';

/**
 * Parse Go `hex.Dump` formatted text back into raw bytes.
 * Example line:
 * `00000000  1f 8b 08 00 00 00 00 00  00 ff ed 54 cd 6e db 30  |...........T.n.0|`
 */
export function parseHexDumpBytes(hexDump?: string): Uint8Array {
  if (!hexDump) return new Uint8Array(0);
  const out: number[] = [];
  const lines = hexDump.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^[0-9a-fA-F]{6,16}\s+([0-9a-fA-F]{2}(?:\s+[0-9a-fA-F]{2})*)/.exec(trimmed);
    if (match) {
      for (const tok of match[1].trim().split(/\s+/)) {
        const val = parseInt(tok, 16);
        if (!Number.isNaN(val)) out.push(val);
      }
      continue;
    }
    // Fallback: plain space-separated hex bytes
    if (/^[0-9a-fA-F]{2}(\s+[0-9a-fA-F]{2})*$/.test(trimmed)) {
      for (const tok of trimmed.split(/\s+/)) {
        out.push(parseInt(tok, 16));
      }
    }
  }
  return new Uint8Array(out);
}

/**
 * Combine raw HTTP headers from `rawText` with `bodyHex` bytes (if present)
 * to produce full raw HTTP bytes for the Raw -> Hex tab.
 */
export function buildRawHttpBytes(rawText?: string, bodyHex?: string): Uint8Array {
  const encoder = new TextEncoder();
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
      const headBytes = encoder.encode(rawText.slice(0, headEnd));
      const merged = new Uint8Array(headBytes.length + bodyBytes.length);
      merged.set(headBytes, 0);
      merged.set(bodyBytes, headBytes.length);
      return merged;
    }
  }

  return encoder.encode(rawText);
}

export function formatBytesToHexDump(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const slice = bytes.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(8, '0');
    const left: string[] = [];
    const right: string[] = [];
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      if (i < slice.length) {
        const b = slice[i];
        const h = b.toString(16).padStart(2, '0');
        if (i < 8) left.push(h);
        else right.push(h);
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      } else {
        if (i < 8) left.push('  ');
        else right.push('  ');
      }
    }
    lines.push(`${addr}  ${left.join(' ')}  ${right.join(' ')}  |${ascii}|`);
  }
  return lines.join('\n');
}

interface HexViewerProps {
  bytes: Uint8Array;
  searchQuery?: string;
  themeMode: 'dark' | 'light';
}

export const HexViewer: React.FC<HexViewerProps> = ({ bytes, searchQuery, themeMode }) => {
  const scrollRef = useRef<HTMLElement | null>(null);
  const [hoverPos, setHoverPos] = useState<{ row: number; col: number } | null>(null);

  const rows = useMemo(() => {
    const totalRows = Math.ceil(bytes.length / 16);
    const list: { offset: number; slice: Uint8Array; hexLine: string; asciiLine: string }[] = [];
    for (let r = 0; r < totalRows; r++) {
      const offset = r * 16;
      const slice = bytes.subarray(offset, offset + 16);
      let hexLine = '';
      let asciiLine = '';
      for (let i = 0; i < slice.length; i++) {
        const b = slice[i];
        hexLine += (i > 0 ? ' ' : '') + b.toString(16).padStart(2, '0');
        asciiLine += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      }
      list.push({ offset, slice, hexLine, asciiLine });
    }
    if (!searchQuery?.trim()) return list;
    const q = searchQuery.trim().toLowerCase();
    const filtered = list.filter(
      (item) =>
        item.offset.toString(16).padStart(8, '0').includes(q) ||
        item.hexLine.includes(q) ||
        item.asciiLine.toLowerCase().includes(q)
    );
    return filtered;
  }, [bytes, searchQuery]);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 21,
    overscan: 20,
  });

  if (bytes.length === 0) {
    return (
      <Box sx={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', p: '1rem', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
        无 Hex 数据
      </Box>
    );
  }

  const isDark = themeMode === 'dark';

  return (
    <Scrollbar
      ref={scrollRef}
      defer={false}
      sx={{ userSelect: 'text', height: '100%', width: '100%', backgroundColor: 'var(--bg-panel)', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-base)' }}
    >
      <Box sx={{ position: 'relative', width: '100%' , height: rowVirtualizer.getTotalSize(), minWidth: 660}}>
        {rowVirtualizer.getVirtualItems().map((vRow) => {
          const item = rows[vRow.index];
          const isHoveredRow = hoverPos?.row === vRow.index;
          return (
            <Box
              key={item.offset}
              style={{ transform: `translateY(${vRow.start}px)` }}
              sx={[{ position: 'absolute', left: '0px', top: '0px', display: 'flex', height: '21px', width: '100%', alignItems: 'center', px: '0.625rem', lineHeight: '21px' }, isHoveredRow && { backgroundColor: 'var(--bg-hover)' }]}
            >
              {/* Offset */}
              <Box component="span"
                sx={[{ width: '76px', flexShrink: 0, userSelect: 'none', pr: '0.75rem', fontVariantNumeric: 'tabular-nums' }, isDark ? { color: '#5fa8e8' } : { color: '#0369a1' }]}
              >
                {item.offset.toString(16).padStart(8, '0')}
              </Box>

              {/* 16 Hex bytes in two 8-byte groups */}
              <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', px: '0.5rem' }}>
                {Array.from({ length: 16 }).map((_, col) => {
                  const hasByte = col < item.slice.length;
                  const b = hasByte ? item.slice[col] : 0;
                  const isActiveCell = isHoveredRow && hoverPos?.col === col;
                  return (
                    <Box component="span"
                      key={col}
                      onMouseEnter={() => hasByte && setHoverPos({ row: vRow.index, col })}
                      onMouseLeave={() => setHoverPos(null)}
                      sx={[{ display: 'inline-block', width: '22px', borderRadius: '2px', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }, col === 7 && { mr: '0.5rem' }, !hasByte && { userSelect: 'none' }, hasByte && b === 0 && { color: 'var(--text-muted)' }, hasByte && b !== 0 && { color: 'var(--text-primary)' }, isActiveCell && { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }]}
                    >
                      {hasByte ? b.toString(16).padStart(2, '0') : '  '}
                    </Box>
                  );
                })}
              </Box>

              {/* ASCII column */}
              <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', pl: '1rem' }}>
                {Array.from({ length: item.slice.length }).map((_, col) => {
                  const b = item.slice[col];
                  const printable = b >= 0x20 && b <= 0x7e;
                  const ch = printable ? String.fromCharCode(b) : '.';
                  const isActiveCell = isHoveredRow && hoverPos?.col === col;
                  return (
                    <Box component="span"
                      key={col}
                      onMouseEnter={() => setHoverPos({ row: vRow.index, col })}
                      onMouseLeave={() => setHoverPos(null)}
                      sx={{
                        display: 'inline-block',
                        width: '8.5px',
                        borderRadius: '2px',
                        textAlign: 'center',
                        color: printable
                          ? isDark
                            ? '#7ec67e'
                            : '#15803d'
                          : 'var(--text-muted)',
                        ...(isActiveCell
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent)',
                              fontWeight: 600,
                            }
                          : {}),
                      }}
                    >
                      {ch}
                    </Box>
                  );
                })}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Scrollbar>
  );
};
