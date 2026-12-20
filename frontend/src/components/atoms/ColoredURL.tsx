import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { resolveThemeMode } from '../../store/appStore';

/** Official Reqable URL coloring: protocol green / host pink / path blue / query amber. */
export const ColoredURL: React.FC<{
  url: string;
  themeMode?: 'dark' | 'light' | 'system';
  clamp?: boolean;
  fontSize?: string;
  nowrap?: boolean;
}> = ({ url, themeMode = 'dark', clamp = false, fontSize = 'var(--fs-lg)', nowrap = false }) => {
  const isDark = resolveThemeMode(themeMode) === 'dark';
  const cls: SxProps<Theme>[] = [
    {
      fontFamily: 'var(--font-mono)',
      fontVariantNumeric: 'tabular-nums',
      wordBreak: nowrap ? 'normal' : 'break-all',
      whiteSpace: nowrap ? 'nowrap' : 'pre-wrap',
      fontSize,
      lineHeight: 1.45,
      userSelect: 'text',
    },
    clamp
      ? {
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }
      : {},
    nowrap
      ? {
          display: 'block',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }
      : {},
  ];
  try {
    const u = new URL(url);
    return (
      <Box component="span" sx={cls as SxProps<Theme>}>
        <Box component="span" sx={{ color: isDark ? '#5ec269' : '#16a34a' }}>
          {u.protocol}//
        </Box>
        <Box component="span" sx={{ color: isDark ? '#ef5b78' : '#dc2626' }}>
          {u.host}
        </Box>
        <Box component="span" sx={{ color: isDark ? '#4eb5f5' : '#2563eb' }}>
          {u.pathname}
        </Box>
        {u.search ? (
          <Box component="span" sx={{ color: isDark ? '#eab242' : '#b45309' }}>
            {u.search}
          </Box>
        ) : null}
        {u.hash ? (
          <Box component="span" sx={{ color: isDark ? '#c084fc' : '#7c3aed' }}>
            {u.hash}
          </Box>
        ) : null}
      </Box>
    );
  } catch {
    return (
      <Box component="span" sx={[...cls, { color: 'var(--text-primary)' }] as SxProps<Theme>}>
        {url}
      </Box>
    );
  }
};

const FIELD_PAD_X = 10;
const FIELD_PAD_Y = 10;
const TRAILING_RESERVE = 36;
const COLLAPSED_H = 40;
const MAX_EXPAND_H = 140;

/** Official REST URL field: colored, expands on focus; trailing float icon hides while focused. */
export const ColoredUrlField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  themeMode?: 'dark' | 'light' | 'system';
  placeholder?: string;
  trailing?: React.ReactNode;
}> = ({
  value,
  onChange,
  onSubmit,
  themeMode = 'dark',
  placeholder = 'https://',
  trailing,
}) => {
  const [focused, setFocused] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);

  const syncHeight = () => {
    const el = areaRef.current;
    if (!el) return;
    if (!focused) {
      el.style.height = `${COLLAPSED_H - 2}px`;
      return;
    }
    el.style.height = '0px';
    const next = Math.min(MAX_EXPAND_H, Math.max(COLLAPSED_H - 2, el.scrollHeight));
    el.style.height = `${next}px`;
  };

  useLayoutEffect(() => {
    syncHeight();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);

  useEffect(() => {
    if (focused) areaRef.current?.focus();
  }, [focused]);

  const padRight = !focused && trailing ? TRAILING_RESERVE : FIELD_PAD_X;

  return (
    <Box
      sx={{
        position: 'relative',
        flex: '1 1 0%',
        minWidth: 0,
        alignSelf: focused ? 'stretch' : 'center',
        minHeight: COLLAPSED_H - 2,
      }}
    >
      {/* Colored mirror under transparent textarea */}
      <Box
        ref={mirrorRef}
        aria-hidden
        sx={{
          position: 'absolute',
          inset: 0,
          px: `${FIELD_PAD_X}px`,
          pr: `${padRight}px`,
          py: `${FIELD_PAD_Y}px`,
          overflow: focused ? 'auto' : 'hidden',
          pointerEvents: 'none',
          fontFamily: 'var(--font-mono)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: 'var(--fs-base)',
          lineHeight: 1.45,
        }}
      >
        {value ? (
          <ColoredURL url={value} themeMode={themeMode} fontSize="var(--fs-base)" nowrap={!focused} />
        ) : (
          <Box component="span" sx={{ color: 'var(--text-muted)' }}>
            {placeholder}
          </Box>
        )}
      </Box>

      <Box
        component="textarea"
        ref={areaRef}
        value={value}
        rows={1}
        spellCheck={false}
        placeholder=""
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
        onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            onSubmit?.();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
        sx={{
          position: 'relative',
          zIndex: 1,
          display: 'block',
          boxSizing: 'border-box',
          width: '100%',
          minHeight: COLLAPSED_H - 2,
          maxHeight: focused ? MAX_EXPAND_H : COLLAPSED_H - 2,
          m: 0,
          px: `${FIELD_PAD_X}px`,
          pr: `${padRight}px`,
          py: `${FIELD_PAD_Y}px`,
          border: 'none',
          borderRadius: 0,
          resize: 'none',
          outline: 'none',
          background: 'transparent',
          color: 'transparent',
          caretColor: 'var(--text-primary)',
          WebkitTextFillColor: 'transparent',
          fontFamily: 'var(--font-mono)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: 'var(--fs-base)',
          lineHeight: 1.45,
          whiteSpace: focused ? 'pre-wrap' : 'nowrap',
          wordBreak: focused ? 'break-all' : 'normal',
          overflowX: focused ? 'hidden' : 'auto',
          overflowY: focused ? 'auto' : 'hidden',
          '&::selection': {
            backgroundColor: 'color-mix(in srgb, var(--accent) 35%, transparent)',
          },
        }}
      />

      {/* Official: trailing icon floats over URL; hidden while focused */}
      {!focused && trailing ? (
        <Box
          sx={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            pr: '4px',
          }}
        >
          {trailing}
        </Box>
      ) : null}
    </Box>
  );
};
