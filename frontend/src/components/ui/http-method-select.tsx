import React, { useState } from 'react';
import type { SxProps, Theme } from '@mui/material/styles';
import { selectMethodColor } from '../atoms/Badges';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number] | string;

export interface HttpMethodSelectProps {
  value: string;
  onValueChange: (method: string) => void;
  /** Include ANY (empty / wildcard). */
  includeAny?: boolean;
  methods?: string[];
  disabled?: boolean;
  triggerSx?: SxProps<Theme>;
  contentSx?: SxProps<Theme>;
  solidCaret?: boolean;
  /** REST editor: allow typing a method that is not in the preset list. */
  allowCustom?: boolean;
}

/** Official method dropdown: each method keeps its own color in trigger + list. */
export const HttpMethodSelect: React.FC<HttpMethodSelectProps> = ({
  value,
  onValueChange,
  includeAny = false,
  methods = [...HTTP_METHODS],
  disabled,
  triggerSx,
  contentSx,
  solidCaret = true,
  allowCustom = false,
}) => {
  const displayMethod = includeAny && !value ? 'ANY' : value || 'GET';
  const listed = methods.filter((m) => m && m !== 'ANY');
  const customValue = allowCustom && displayMethod && !listed.includes(displayMethod) ? displayMethod : '';
  const selectValue = customValue || (includeAny ? value || '__any__' : value || 'GET');
  const [draft, setDraft] = useState('');

  return (
    <Select
      value={selectValue}
      disabled={disabled}
      onValueChange={(v) => onValueChange(includeAny && v === '__any__' ? '' : v)}
    >
      <SelectTrigger
        solidCaret={solidCaret}
        sx={[
          {
            fontFamily: 'var(--font-mono)',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 700,
            color: selectMethodColor(displayMethod),
            '& .MuiSelect-icon': { color: '#ffffff' },
          },
          ...(Array.isArray(triggerSx) ? triggerSx : [triggerSx]),
        ]}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent sx={contentSx}>
        {includeAny ? (
          <SelectItem value="__any__" sx={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            ANY
          </SelectItem>
        ) : null}
        {customValue ? (
          <SelectItem
            key={customValue}
            value={customValue}
            sx={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: selectMethodColor(customValue) }}
          >
            {customValue}
          </SelectItem>
        ) : null}
        {listed.map((m) => (
            <SelectItem
              key={m}
              value={m}
              sx={{
                fontFamily: 'var(--font-mono)',
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 600,
                color: selectMethodColor(m),
              }}
            >
              {m}
            </SelectItem>
          ))}
        {allowCustom ? (
          <SelectItem value="__custom__" sx={{ display: 'none' }}>
            custom
          </SelectItem>
        ) : null}
        {allowCustom ? (
          <input
            value={draft}
            placeholder="自定义方法"
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && draft.trim()) {
                onValueChange(draft.trim().toUpperCase());
                setDraft('');
              }
            }}
            onBlur={() => {
              if (draft.trim()) {
                onValueChange(draft.trim().toUpperCase());
                setDraft('');
              }
            }}
            style={{
              margin: '6px 8px',
              width: 'calc(100% - 16px)',
              height: 28,
              border: '1px solid #464648',
              borderRadius: 4,
              background: '#242426',
              color: '#fff',
              padding: '0 8px',
              fontFamily: 'var(--font-mono)',
            }}
          />
        ) : null}
      </SelectContent>
    </Select>
  );
};
