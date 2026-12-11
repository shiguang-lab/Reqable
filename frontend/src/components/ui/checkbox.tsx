import * as React from 'react';
import MuiCheckbox from '@mui/material/Checkbox';
import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';
import type { SxProps, Theme } from '@mui/material/styles';

const CHECKBOX_BOX_PATH =
  'M19 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.11 0 2-.9 2-2V5c0-1.1-.89-2-2-2z';

/** Filled checkbox icon with an opaque foreground glyph instead of a transparent cutout. */
const CheckboxGlyphIcon: React.FC<SvgIconProps & { glyphPath: string }> = ({
  glyphPath,
  ...props
}) => (
  <SvgIcon {...props}>
    <path fill="currentColor" d={CHECKBOX_BOX_PATH} />
    <path fill="var(--accent-fg)" d={glyphPath} />
  </SvgIcon>
);

const checkedIcon = (
  <CheckboxGlyphIcon glyphPath="M10 17l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
);
const indeterminateIcon = <CheckboxGlyphIcon glyphPath="M17 13H7v-2h10v2z" />;

export interface CheckboxProps {
  checked?: boolean | 'indeterminate';
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  sx?: SxProps<Theme>;
  id?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  'aria-label'?: string;
}

export const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(
  ({ checked = false, onCheckedChange, className, sx, ...rest }, ref) => (
    <MuiCheckbox
      ref={ref}
      size="small"
      className={className}
      checked={checked === true}
      indeterminate={checked === 'indeterminate'}
      checkedIcon={checkedIcon}
      indeterminateIcon={indeterminateIcon}
      onChange={(_, next) => onCheckedChange?.(next)}
      sx={[
        {
          // MUI paints the hover wash on the root's padding box. Keep the padding so the
          // circle has room; never offset the root itself with a negative left margin or
          // it spills past the container edge and gets clipped into a half circle.
          // The row container shifts left by 5px instead; this negative right margin only
          // cancels the extra layout width so label spacing stays unchanged.
          padding: '5px',
          marginRight: '-5px',
          color: 'var(--accent)',
          '& .MuiSvgIcon-root': { fontSize: 19 },
          '&:hover': {
            backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
          },
          '&.Mui-checked, &.MuiCheckbox-indeterminate': {
            color: 'var(--accent)',
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...rest}
    />
  )
);
Checkbox.displayName = 'Checkbox';
