import * as React from 'react';
import { styled } from '@mui/material/styles';

export type BadgeVariant = 'default' | 'secondary' | 'accentSoft' | 'outline';

const variantColor: Record<BadgeVariant, React.CSSProperties> = {
  default: { backgroundColor: 'var(--accent)', color: '#ffffff' },
  secondary: { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' },
  accentSoft: { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' },
  outline: {
    border: '1px solid var(--border-subtle)',
    color: 'var(--text-secondary)',
  },
};

const BadgeRoot = styled('span', {
  shouldForwardProp: (prop) => prop !== 'ownerVariant',
})<{ ownerVariant: BadgeVariant }>(
  {
    display: 'inline-flex',
    alignItems: 'center',
    borderRadius: '4px',
    padding: '2px 6px',
    fontSize: 'var(--fs-xs)',
    fontWeight: 600,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    fontFamily: 'var(--font-sans)',
  },
  ({ ownerVariant }) => variantColor[ownerVariant]
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'secondary', ...props }) => (
  <BadgeRoot ownerVariant={variant} {...props} />
);
