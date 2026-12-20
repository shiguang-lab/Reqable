import { styled } from '@mui/material/styles';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HttpMethodSelect, HTTP_METHODS } from './http-method-select';

const DEFAULT_METHODS = ['ANY', ...HTTP_METHODS];

const URL_COLORS = { scheme: '#a4c27c', host: '#d62a70', path: '#7caceb' };

type UrlSpan = { text: string; color: string };

/** Split a URL pattern into scheme / host / path spans for syntax coloring. */
export function splitMatchUrl(value: string): UrlSpan[] {
  if (!value) return [];
  const spans: UrlSpan[] = [];
  const scheme = value.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)/);
  let rest = value;
  if (scheme) {
    spans.push({ text: scheme[1], color: URL_COLORS.scheme });
    rest = value.slice(scheme[1].length);
  }
  const cut = rest.search(/[\/?#]/);
  const host = cut === -1 ? rest : rest.slice(0, cut);
  const tail = cut === -1 ? '' : rest.slice(cut);
  if (host) spans.push({ text: host, color: URL_COLORS.host });
  if (tail) spans.push({ text: tail, color: URL_COLORS.path });
  return spans;
}

const URL_FONT = {
  fontFamily: 'var(--font-mono)',
  fontVariantNumeric: 'tabular-nums',
  fontSize: 'var(--fs-lg)',
  lineHeight: '18px',
} as const;

/** Default 38px bordered row wrapping method / URL / wildcard tip. */
export const UrlFieldRow = styled(Box)({
  display: 'flex',
  height: '38px',
  alignItems: 'stretch',
  borderRadius: '2px',
  border: '1px solid var(--border-subtle)',
  borderColor: 'var(--border-strong)',
  backgroundColor: 'transparent',
  transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms',
});

/**
 * Single DOM node that grows in place on focus: collapsed = one line,
 * expanded = multi-line editor overlaid on the fields below.
 */
export const HighlightedUrlInput: React.FC<{
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  placeholder?: string;
  trailing?: React.ReactNode;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Parent address chrome owns the focus ring — avoid nested smaller accent border. */
  embedded?: boolean;
  onEditingChange?: (editing: boolean) => void;
}> = ({ value, onChange, placeholder, trailing, onKeyDown, onPaste, embedded = false, onEditingChange }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [grown, setGrown] = useState(false);
  const [scrollLeft, setScrollLeft] = useState(0);
  const spans = useMemo(() => splitMatchUrl(value), [value]);

  const setEditingState = (next: boolean) => {
    setEditing(next);
    if (!next) setGrown(false);
    onEditingChange?.(next);
  };

  const coloredSpans = spans.length ? (
    spans.map((s, i) => (
      <Box component="span" key={i} sx={{ color: s.color }}>
        {s.text}
      </Box>
    ))
  ) : (
    <Box component="span" sx={{ color: 'var(--text-muted)' }}>
      {placeholder}
    </Box>
  );
  const rightPad = trailing ? '40px' : '0.5rem';
  const textWidth = trailing ? 'calc(100% - 40px)' : '100%';

  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setEditingState(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingState(false);
        textRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing) {
      if (layerRef.current) layerRef.current.style.height = '';
      if (textRef.current) {
        textRef.current.style.height = '';
        textRef.current.scrollTop = 0;
      }
      setGrown(false);
      return;
    }
    if (!textRef.current || !rootRef.current) return;
    const el = textRef.current;
    // Match unfocused address-bar height; never shrink the highlight ring.
    const collapsed = Math.max(rootRef.current.clientHeight, 38);
    el.style.height = '0px';
    const h = Math.max(collapsed, el.scrollHeight);
    el.style.height = `${h}px`;
    if (layerRef.current) layerRef.current.style.height = `${h}px`;
    setGrown(h > collapsed + 1);
  }, [editing, value]);

  const startEditing = () => {
    setEditingState(true);
    requestAnimationFrame(() => textRef.current?.focus());
  };

  // Float only when multi-line; single-line keeps the same box as idle chrome.
  const expanded = editing && grown;

  return (
    <Box
      ref={rootRef}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-url-trailing]')) return;
        if (!editing) {
          e.preventDefault();
          startEditing();
        }
      }}
      sx={{
        position: 'relative',
        display: 'flex',
        minWidth: 0,
        flex: '1 1 0%',
        alignItems: 'stretch',
        alignSelf: 'stretch',
        cursor: 'text',
        // Keep overlay above address chrome only — never the workspace tab bar
        zIndex: expanded ? 20 : undefined,
        // Non-embedded: draw focus ring on the field itself (same box size as idle).
        ...(!embedded && !editing
          ? {
              '&:focus-within::after': {
                content: '""',
                position: 'absolute',
                inset: 0,
                border: '1px solid var(--accent)',
                borderRadius: '1px',
                pointerEvents: 'none',
                zIndex: 3,
              },
            }
          : {}),
      }}
    >
      {/* In-flow sizer: all real chrome is absolute; this keeps the flex row at address-bar height */}
      <Box aria-hidden sx={{ width: '100%', height: '100%', flex: '1 1 auto', visibility: 'hidden', pointerEvents: 'none' }} />
      <Box
        ref={layerRef}
        aria-hidden
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: editing ? '100%' : textWidth,
          height: editing ? 'auto' : '100%',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'flex-start',
          overflow: 'hidden',
          pointerEvents: 'none',
          px: '0.5rem',
          pr: editing ? rightPad : '0.5rem',
          py: '8px',
          zIndex: 1,
          // Embedded single-line: parent paints the ring (same size as idle).
          // Expanded / non-embedded editing: paint accent on the floating layer.
          border: '1px solid',
          borderColor: expanded || (!embedded && editing) ? 'var(--accent)' : 'transparent',
          borderRadius: expanded ? '5px' : '2px',
          ...(expanded
            ? {
                backgroundColor: 'var(--bg-elevated)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
              }
            : {}),
          ...URL_FONT,
          whiteSpace: editing ? 'pre-wrap' : 'nowrap',
          ...(editing ? { wordBreak: 'break-all' } : {}),
        }}
      >
        <Box
          component="span"
          sx={{
            display: 'block',
            minWidth: 0,
            transform: editing ? undefined : `translateX(${-scrollLeft}px)`,
          }}
        >
          {coloredSpans}
        </Box>
      </Box>

      <Box
        component="textarea"
        ref={textRef}
        rows={1}
        value={value}
        onChange={onChange}
        onScroll={(e) => {
          if (!editing) setScrollLeft(e.currentTarget.scrollLeft);
        }}
        onFocus={() => {
          if (!editing) setEditingState(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            // Keep overlay expand (Shift+Enter for newline); plain Enter submits when provided.
            if (onKeyDown) {
              e.preventDefault();
              onKeyDown(e);
              setEditingState(false);
              textRef.current?.blur();
              return;
            }
          }
          onKeyDown?.(e);
        }}
        onPaste={onPaste}
        spellCheck={false}
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: editing ? '100%' : textWidth,
          height: editing ? 'auto' : '100%',
          minHeight: 0,
          boxSizing: 'border-box',
          m: 0,
          p: 0,
          border: '1px solid transparent',
          outline: 'none',
          resize: 'none',
          backgroundColor: 'transparent',
          color: 'transparent',
          caretColor: 'var(--text-primary)',
          px: '0.5rem',
          pr: editing ? rightPad : '0.5rem',
          py: '8px',
          zIndex: 2,
          ...URL_FONT,
          whiteSpace: editing ? 'pre-wrap' : 'nowrap',
          ...(editing
            ? { wordBreak: 'break-all' }
            : { overflowX: 'hidden', overflowY: 'hidden' }),
          '&::placeholder': { color: 'transparent' },
          '&::selection': { backgroundColor: 'rgba(124, 172, 235, 0.3)' },
        }}
      />

      {/* Official: trailing float icon hides while the overlay editor is open */}
      {trailing && !editing ? (
        <Box
          data-url-trailing
          sx={{
            position: 'absolute',
            right: '5px',
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 3,
            display: 'flex',
            flexShrink: 0,
            alignItems: 'center',
          }}
        >
          {trailing}
        </Box>
      ) : null}
    </Box>
  );
};

export const WildcardHint: React.FC<{
  enabled: boolean;
  onToggle: () => void;
}> = ({ enabled, onToggle }) => (
  <ButtonBase
    type="button"
    onPointerDown={(e) => {
      e.preventDefault();
      onToggle();
    }}
    sx={[
      {
        display: 'flex',
        height: 18,
        cursor: 'pointer',
        userSelect: 'none',
        alignItems: 'center',
        borderRadius: '9999px',
        padding: '0 7px',
        fontSize: 'var(--fs-sm)',
        lineHeight: 1,
        transition: 'background-color 150ms, color 150ms',
        '&:active': { filter: 'brightness(90%)' },
      },
      enabled
        ? {
            color: 'var(--warn-yellow)',
            '&:hover': {
              backgroundColor: 'color-mix(in srgb, var(--warn-yellow) 14%, transparent)',
            },
          }
        : { color: 'var(--text-muted)', '&:hover': { backgroundColor: 'var(--bg-hover)' } },
    ]}
  >
    通配符{enabled ? '已启用' : '已禁用'}
  </ButtonBase>
);

export const WildcardTip: React.FC<{
  enabled: boolean;
  onToggle?: () => void;
}> = ({ enabled, onToggle }) => {
  const glyph = (
    <Box
      component="span"
      sx={[
        {
          fontFamily: 'var(--font-mono)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: 'var(--fs-lg)',
          lineHeight: 1,
          letterSpacing: '-1px',
        },
        enabled ? { color: 'var(--warn-yellow)' } : { color: 'var(--text-muted)' },
      ]}
    >
      *?
    </Box>
  );
  if (!onToggle) {
    return (
      <Box
        component="span"
        sx={{
          pointerEvents: 'none',
          display: 'flex',
          height: '24px',
          width: '24px',
          flexShrink: 0,
          alignSelf: 'center',
          userSelect: 'none',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {glyph}
      </Box>
    );
  }
  return (
    <ButtonBase
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        onToggle();
      }}
      title={enabled ? '通配符已启用，点击禁用' : '通配符已禁用，点击启用'}
      sx={[
        {
          marginRight: '4px',
          display: 'flex',
          height: 24,
          width: 24,
          flexShrink: 0,
          alignSelf: 'center',
          cursor: 'pointer',
          userSelect: 'none',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '50%',
          transition: 'background-color 150ms',
          '&:active': { filter: 'brightness(90%)' },
        },
        enabled
          ? {
              '&:hover': {
                backgroundColor: 'color-mix(in srgb, var(--warn-yellow) 14%, transparent)',
              },
            }
          : { '&:hover': { backgroundColor: 'var(--bg-hover)' } },
      ]}
    >
      {glyph}
    </ButtonBase>
  );
};

export interface UrlMatchFieldProps {
  value: string;
  onChange: (url: string) => void;
  placeholder?: string;
  label?: React.ReactNode;
  required?: boolean;
  /** Show HTTP method selector on the left of the URL row. */
  showMethod?: boolean;
  method?: string;
  onMethodChange?: (method: string) => void;
  methods?: string[];
  /**
   * Show wildcard UI: label-side 「通配符已启用/已禁用」 + trailing `*?`.
   * When false, neither the hint nor the tip is rendered.
   */
  showWildcard?: boolean;
  wildcard?: boolean;
  onWildcardChange?: (enabled: boolean) => void;
  /** When URL contains `*`, auto-call onWildcardChange(true). Default true if wildcard shown. */
  autoEnableWildcardOnStar?: boolean;
  /** Hide the label row entirely (useful when parent provides its own label). */
  hideLabel?: boolean;
}

/**
 * Official match-URL field: colored URL, click-to-expand multiline editor,
 * optional method select, optional wildcard tip/hint.
 */
export const UrlMatchField: React.FC<UrlMatchFieldProps> = ({
  value,
  onChange,
  placeholder = 'https://example.com/*',
  label = 'URL',
  required = false,
  showMethod = false,
  method = '',
  onMethodChange,
  methods = DEFAULT_METHODS,
  showWildcard = false,
  wildcard = false,
  onWildcardChange,
  autoEnableWildcardOnStar,
  hideLabel = false,
}) => {
  const autoStar = autoEnableWildcardOnStar ?? showWildcard;

  const handleUrlChange = (next: string) => {
    onChange(next);
    if (autoStar && next.includes('*') && onWildcardChange && !wildcard) {
      onWildcardChange(true);
    }
  };

  const toggleWildcard = () => onWildcardChange?.(!wildcard);

  return (
    <Box>
      {!hideLabel && (
        <Box
          sx={{
            mb: '4px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
            {label}
            {required && (
              <Box component="span" sx={{ color: '#f87171', ml: '2px' }}>
                *
              </Box>
            )}
          </Box>
          {showWildcard && onWildcardChange ? (
            <WildcardHint enabled={wildcard} onToggle={toggleWildcard} />
          ) : null}
        </Box>
      )}

      <UrlFieldRow>
        {showMethod && onMethodChange ? (
          <>
            <HttpMethodSelect
              includeAny
              value={method || ''}
              methods={methods}
              onValueChange={onMethodChange}
              triggerSx={{
                height: '100%',
                width: '85px',
                flexShrink: 0,
                borderRadius: 0,
                borderWidth: '0px',
                borderStyle: 'solid',
                backgroundColor: 'transparent',
                px: '0.5rem',
                fontSize: 'var(--fs-base)',
                fontWeight: 600,
                '&:hover': { backgroundColor: 'var(--bg-hover)', borderColor: 'transparent' },
                '&.Mui-focused': { borderColor: 'transparent' },
              }}
            />
            <Box sx={{ width: '1px', flexShrink: 0, backgroundColor: 'var(--border-subtle)' }} />
          </>
        ) : null}

        <HighlightedUrlInput
          value={value}
          onChange={(e) => handleUrlChange(e.target.value)}
          placeholder={placeholder}
          trailing={
            showWildcard ? (
              <WildcardTip
                enabled={wildcard}
                onToggle={onWildcardChange ? toggleWildcard : undefined}
              />
            ) : undefined
          }
        />
      </UrlFieldRow>
    </Box>
  );
};
