import * as React from 'react';

/** Solid triangle caret matching the official Askable UI (e.g. method dropdown ▼). */
export const CaretDown: React.FC<{ color?: string; style?: React.CSSProperties }> = ({
  color = 'currentColor',
  style,
}) => (
  <svg width="8" height="6" viewBox="0 0 8 6" style={{ flexShrink: 0, color, ...style }} aria-hidden>
    <path d="M0.8 1L4 4.8L7.2 1H0.8Z" fill="currentColor" />
  </svg>
);

/** Right-pointing solid triangle for submenu arrows. */
export const CaretRight: React.FC<{ color?: string; style?: React.CSSProperties }> = ({
  color = 'currentColor',
  style,
}) => (
  <svg width="6" height="8" viewBox="0 0 6 8" style={{ flexShrink: 0, color, ...style }} aria-hidden>
    <path d="M1 0.8L4.8 4L1 7.2V0.8Z" fill="currentColor" />
  </svg>
);
