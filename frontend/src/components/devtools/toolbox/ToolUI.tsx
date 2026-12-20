import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useState } from 'react';
import { Check, Copy, Eraser, ArrowLeftRight, Sparkles, AlertCircle, Search, X } from 'lucide-react';
import { TextArea, TextInput } from '../../ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';

export const ToolToolbar: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box
    sx={{
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '0.625rem',
      px: '1rem',
      py: '0.625rem',
      borderBottom: '1px solid var(--border-subtle)',
      backgroundColor: 'var(--bg-panel-alt)',
      flexShrink: 0,
    }}
  >
    {children}
  </Box>
);

export const SegmentControl: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}> = ({ value, onChange, options }) => (
  <Box
    sx={{
      display: 'inline-flex',
      alignItems: 'center',
      height: '38px',
      borderRadius: '9999px',
      border: '1px solid var(--border-subtle)',
      backgroundColor: 'var(--bg-input)',
      p: '3px',
      gap: '2px',
      boxSizing: 'border-box',
    }}
  >
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <ButtonBase
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          sx={{
            height: '30px',
            px: '0.875rem',
            borderRadius: '9999px',
            fontSize: 'var(--fs-lg)',
            fontWeight: active ? 500 : 400,
            backgroundColor: active ? 'var(--accent)' : 'transparent',
            color: active ? '#1b1b1c' : 'var(--text-secondary)',
            '&:hover': active ? {} : { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)' },
          }}
        >
          {opt.label}
        </ButtonBase>
      );
    })}
  </Box>
);

export const IconBtn: React.FC<{
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  title: string;
  active?: boolean;
  size?: 'sm' | 'md';
}> = ({ onClick, children, disabled, title, active, size = 'md' }) => {
  const dim = size === 'sm' ? '28px' : '38px';
  const btn = (
    <ButtonBase
      type="button"
      disabled={disabled}
      aria-label={title}
      onClick={onClick}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: dim,
        height: dim,
        flexShrink: 0,
        borderRadius: '9999px',
        backgroundColor: active
          ? 'color-mix(in srgb, var(--accent) 16%, transparent)'
          : 'transparent',
        color: active ? 'var(--accent)' : 'var(--text-secondary)',
        opacity: disabled ? 0.35 : 1,
        transition: 'background-color 0.12s ease, color 0.12s ease',
        '&:hover': disabled
          ? {}
          : {
              backgroundColor: 'var(--bg-hover)',
              color: active ? 'var(--accent)' : 'var(--text-primary)',
            },
      }}
    >
      {children}
    </ButtonBase>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>{btn}</TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
};

export const ToolBtn: React.FC<{
  onClick: () => void;
  children: React.ReactNode;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
}> = ({ onClick, children, primary, disabled, title }) => (
  <ButtonBase
    type="button"
    disabled={disabled}
    title={title}
    onClick={onClick}
    sx={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.375rem',
      height: '38px',
      px: '0.875rem',
      borderRadius: '9999px',
      fontSize: 'var(--fs-lg)',
      fontWeight: primary ? 500 : 400,
      backgroundColor: primary ? 'var(--accent)' : 'transparent',
      color: primary ? '#1b1b1c' : 'var(--text-secondary)',
      opacity: disabled ? 0.4 : 1,
      transition: 'background-color 0.12s ease, color 0.12s ease',
      '&:hover': disabled
        ? {}
        : primary
        ? { filter: 'brightness(110%)' }
        : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
    }}
  >
    {children}
  </ButtonBase>
);

export const CopyButton: React.FC<{ text: string; label?: string }> = ({ text, label = '复制' }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  return (
    <IconBtn onClick={() => void handleCopy()} disabled={!text} title={copied ? '已复制' : label} size="sm">
      {copied ? <Check size={15} style={{ color: '#4ade80' }} /> : <Copy size={15} />}
    </IconBtn>
  );
};

export const SwapButton: React.FC<{ onClick: () => void; disabled?: boolean }> = ({ onClick, disabled }) => (
  <IconBtn onClick={onClick} disabled={disabled} title="交换输入输出">
    <ArrowLeftRight size={16} />
  </IconBtn>
);

export const ClearButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <IconBtn onClick={onClick} title="清空">
    <Eraser size={16} />
  </IconBtn>
);

export const SampleButton: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label = '填充示例' }) => (
  <IconBtn onClick={onClick} title={label}>
    <Sparkles size={16} />
  </IconBtn>
);

export const PaneHeader: React.FC<{
  title: string;
  meta?: string;
  right?: React.ReactNode;
}> = ({ title, meta, right }) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '0.5rem',
      mb: '0.35rem',
      minHeight: '1.5rem',
    }}
  >
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
      <Box component="span" sx={{ fontSize: 'var(--fs-sm)', fontWeight: 500, color: 'var(--text-secondary)' }}>
        {title}
      </Box>
      {meta && (
        <Box
          component="span"
          sx={{
            fontSize: '11px',
            color: 'var(--text-muted)',
            fontFamily: 'var(--font-mono)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {meta}
        </Box>
      )}
    </Box>
    {right && <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>{right}</Box>}
  </Box>
);

export const ToolSearchInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  loading?: boolean;
  width?: string;
  mono?: boolean;
}> = ({ value, onChange, onSubmit, placeholder = '搜索...', loading, width, mono = true }) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: '0.5rem',
      height: '38px',
      width: width || '100%',
      flex: width ? undefined : '1 1 0%',
      minWidth: 0,
      px: '0.75rem',
      borderRadius: '0.375rem',
      border: '1px solid var(--border-subtle)',
      backgroundColor: 'var(--bg-input)',
      '&:focus-within': { borderColor: 'var(--accent)' },
    }}
  >
    <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
    <TextInput
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onSubmit) {
          e.preventDefault();
          onSubmit();
        }
      }}
      placeholder={placeholder}
      spellCheck={false}
      sx={{
        flex: '1 1 0%',
        minWidth: 0,
        height: '100%',
        fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
        fontVariantNumeric: 'tabular-nums',
        fontSize: 'var(--fs-lg)',
        color: 'var(--text-primary)',
        '&::placeholder': { color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' },
      }}
    />
    {value && (
      <IconBtn onClick={() => onChange('')} title="清空" size="sm">
        <X size={14} />
      </IconBtn>
    )}
    {onSubmit && (
      <IconBtn onClick={onSubmit} disabled={loading} title="查询" size="sm" active>
        <Search size={14} />
      </IconBtn>
    )}
  </Box>
);

export const MonoEditor: React.FC<{
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  minHeight?: string;
}> = ({ value, onChange, readOnly, placeholder, minHeight = '140px' }) => (
  <TextArea
    value={value}
    onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    readOnly={readOnly}
    placeholder={placeholder}
    spellCheck={false}
    sx={{
      fontFamily: 'var(--font-mono)',
      fontVariantNumeric: 'tabular-nums',
      flex: '1 1 0%',
      minHeight,
      width: '100%',
      resize: 'none',
      borderRadius: '0.375rem',
      border: '1px solid var(--border-subtle)',
      backgroundColor: readOnly ? 'var(--bg-panel-alt)' : 'var(--bg-input)',
      p: '0.625rem 0.75rem',
      fontSize: 'var(--fs-base)',
      lineHeight: '1.45',
      color: 'var(--text-primary)',
      outline: 'none',
      '&:focus': readOnly ? {} : { borderColor: 'var(--accent)' },
    }}
  />
);

export const ErrorBanner: React.FC<{ error: string }> = ({ error }) => {
  if (!error) return null;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.45rem',
        px: '0.625rem',
        py: '0.4rem',
        borderRadius: '0.25rem',
        backgroundColor: 'color-mix(in srgb, #ef4444 14%, transparent)',
        border: '1px solid color-mix(in srgb, #ef4444 38%, transparent)',
        color: '#fca5a5',
        fontSize: 'var(--fs-sm)',
        fontFamily: 'var(--font-mono)',
      }}
    >
      <AlertCircle size={14} style={{ flexShrink: 0 }} />
      <Box component="span" sx={{ wordBreak: 'break-all' }}>{error}</Box>
    </Box>
  );
};

export const ToggleChip: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <ButtonBase
    type="button"
    onClick={() => onChange(!checked)}
    sx={{
      height: '38px',
      px: '0.875rem',
      borderRadius: '9999px',
      fontSize: 'var(--fs-lg)',
      border: '1px solid',
      borderColor: checked ? 'var(--accent)' : 'transparent',
      backgroundColor: checked ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
      color: checked ? 'var(--accent)' : 'var(--text-secondary)',
      '&:hover': {
        backgroundColor: checked ? 'color-mix(in srgb, var(--accent) 22%, transparent)' : 'var(--bg-hover)',
        color: checked ? 'var(--accent)' : 'var(--text-primary)',
      },
    }}
  >
    {label}
  </ButtonBase>
);

export function byteLengthMeta(text: string): string {
  if (!text) return '0 chars · 0 B';
  const bytes = new TextEncoder().encode(text).length;
  return `${text.length} chars · ${bytes} B`;
}
