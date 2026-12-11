import Box from '@mui/material/Box';
import * as React from 'react';
import MuiSwitch from '@mui/material/Switch';
import type { SxProps, Theme } from '@mui/material/styles';

export interface SwitchProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  sx?: SxProps<Theme>;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  id?: string;
  'aria-label'?: string;
}

/** 28×16 track with a 12px thumb, matching the Askable toggle. */
export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked = false, onCheckedChange, className, sx, ...rest }, ref) => (
    <MuiSwitch
      ref={ref}
      className={className}
      checked={checked}
      onChange={(_, next) => onCheckedChange?.(next)}
      disableRipple
      sx={[
        {
          width: 28,
          height: 16,
          padding: 0,
          overflow: 'visible',
          '& .MuiSwitch-switchBase': {
            padding: 0,
            margin: 0,
            top: 0,
            left: 0,
            transform: 'translateX(0px)',
            color: '#ffffff',
            '&:hover': { backgroundColor: 'transparent' },
            '&.Mui-checked': {
              transform: 'translateX(12px)',
              color: '#ffffff',
              '&:hover': { backgroundColor: 'transparent' },
            },
            '&.Mui-disabled': { opacity: 0.5 },
          },
          '& .MuiSwitch-thumb': {
            width: 12,
            height: 12,
            boxShadow: 'none',
            backgroundColor: '#ffffff',
          },
          '& .MuiSwitch-track': {
            borderRadius: 8,
            opacity: '1 !important',
            backgroundColor: 'var(--border-strong)',
            border: 'none',
          },
          '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
            backgroundColor: 'var(--accent)',
            border: 'none',
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...rest}
    />
  )
);
Switch.displayName = 'Switch';
