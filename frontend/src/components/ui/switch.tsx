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

/** 34×18 track with a centered 14px thumb, matching the official Reqable toggle. */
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
          width: 34,
          height: 18,
          padding: 0,
          overflow: 'visible',
          '& .MuiSwitch-switchBase': {
            padding: 0,
            margin: 0,
            top: 2,
            left: 2,
            transform: 'translateX(0px)',
            color: '#d4d4d8',
            transition: 'transform 150ms cubic-bezier(0.4, 0, 0.2, 1)',
            '&:hover': { backgroundColor: 'transparent' },
            '&.Mui-checked': {
              transform: 'translateX(16px)',
              color: '#ffffff',
              '&:hover': { backgroundColor: 'transparent' },
            },
            '&.Mui-disabled': { opacity: 0.5 },
          },
          '& .MuiSwitch-thumb': {
            width: 14,
            height: 14,
            boxShadow: 'none',
            backgroundColor: 'currentColor',
          },
          '& .MuiSwitch-track': {
            borderRadius: 9,
            opacity: '1 !important',
            backgroundColor: '#323234',
            border: '1px solid #5e5e62',
            boxSizing: 'border-box',
          },
          '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
            backgroundColor: 'var(--accent)',
            borderColor: 'var(--accent)',
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...rest}
    />
  )
);
Switch.displayName = 'Switch';
