import * as React from 'react';
import MuiRadio from '@mui/material/Radio';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';

export interface RadioProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  label?: React.ReactNode;
  className?: string;
  sx?: SxProps<Theme>;
  id?: string;
  name?: string;
  value?: string;
  'aria-label'?: string;
}

/** MUI Radio aligned with Checkbox hover/accent feedback. */
export const Radio = React.forwardRef<HTMLButtonElement, RadioProps>(
  ({ checked = false, onCheckedChange, label, className, sx, ...rest }, ref) => {
    const control = (
      <MuiRadio
        ref={ref}
        size="small"
        className={label ? undefined : className}
        checked={checked}
        onChange={(_, next) => onCheckedChange?.(next)}
        sx={[
          {
            padding: '5px',
            marginRight: label ? '-5px' : undefined,
            color: 'var(--accent)',
            '& .MuiSvgIcon-root': { fontSize: 19 },
            '&:hover': {
              backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
            },
            '&.Mui-checked': {
              color: 'var(--accent)',
            },
          },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}
        {...rest}
      />
    );

    if (!label) return control;

    return (
      <Box
        component="label"
        className={className}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2px',
          cursor: rest.disabled ? 'default' : 'pointer',
          color: 'var(--text-primary)',
          fontSize: 'var(--fs-base)',
          ml: '-5px',
          userSelect: 'none',
        }}
      >
        {control}
        <Box component="span">{label}</Box>
      </Box>
    );
  }
);
Radio.displayName = 'Radio';
