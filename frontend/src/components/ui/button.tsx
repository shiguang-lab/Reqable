import Box from '@mui/material/Box';
import * as React from 'react';
import MuiButton from '@mui/material/Button';
import type { SxProps, Theme } from '@mui/material/styles';

export type ButtonVariant = 'default' | 'secondary' | 'ghost' | 'destructive' | 'pill';
export type ButtonSize = 'default' | 'sm' | 'xs' | 'lg' | 'icon' | 'icon-sm';

const sizeSx: Record<ButtonSize, SxProps<Theme>> = {
  default: { height: 28, px: '12px', fontSize: 'var(--fs-base)' },
  sm: { height: 24, px: '8px', fontSize: 'var(--fs-sm)' },
  xs: { height: 22, px: '6px', fontSize: 'var(--fs-sm)' },
  lg: { height: 32, px: '16px', fontSize: 'var(--fs-base)' },
  icon: { height: 28, width: 28, p: 0, fontSize: 'var(--fs-base)' },
  'icon-sm': { height: 24, width: 24, p: 0, fontSize: 'var(--fs-base)' },
};

const variantSx: Record<ButtonVariant, { base: SxProps<Theme>; hover: SxProps<Theme> }> = {
  default: {
    base: { backgroundColor: 'var(--accent)', color: '#ffffff', fontWeight: 600 },
    hover: { backgroundColor: 'var(--accent)', filter: 'brightness(1.1)' },
  },
  secondary: {
    base: {
      border: '1px solid var(--border-strong)',
      backgroundColor: 'var(--bg-panel)',
      color: 'var(--text-primary)',
    },
    hover: { backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border-strong)' },
  },
  ghost: {
    base: { backgroundColor: 'transparent', color: 'var(--text-secondary)' },
    hover: { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  },
  destructive: {
    base: { backgroundColor: '#dc2626', color: '#ffffff' },
    hover: { backgroundColor: '#b91c1c' },
  },
  pill: {
    base: { backgroundColor: 'transparent', color: 'var(--text-secondary)' },
    hover: { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  },
};

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'color'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  sx?: SxProps<Theme>;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', type = 'button', sx, ...props }, ref) => (
    <MuiButton
      ref={ref}
      type={type}
      disableElevation
      className={className}
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          whiteSpace: 'nowrap',
          borderRadius: '5px',
          fontFamily: 'var(--font-sans)',
          fontWeight: 500,
          lineHeight: 1,
          letterSpacing: 0,
          textTransform: 'none',
          transition: 'background-color 150ms, color 150ms, filter 150ms, border-color 150ms',
          cursor: 'pointer',
          userSelect: 'none',
          '&.Mui-disabled': { opacity: 0.5, pointerEvents: 'none' },
        },
        sizeSx[size],
        variantSx[variant].base,
        { '&:hover': variantSx[variant].hover },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...props}
    />
  )
);
Button.displayName = 'Button';
