import * as React from 'react';
import { styled } from '@mui/material/styles';
import type { SxProps, Theme } from '@mui/material/styles';

/**
 * Compact 28px input. Built on MUI's `styled` engine so the token-driven
 * appearance lives in one place and callers style it with `sx`.
 */
const InputRoot = styled('input')({
  display: 'block',
  height: '38px',
  width: '100%',
  borderRadius: '2px',
  border: '1px solid var(--border-subtle)',
  backgroundColor: 'transparent',
  padding: '0 8px',
  fontSize: 'var(--fs-lg)',
  lineHeight: 'normal',
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-sans)',
  outline: 'none',
  '&::placeholder': { color: 'var(--text-muted)' },
  '&:focus': { borderColor: 'var(--accent)' },
  '&:disabled': { cursor: 'not-allowed', opacity: 0.5 },
});

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  sx?: SxProps<Theme>;
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, ...props }, ref) => (
    <InputRoot ref={ref} className={className} {...props} />
  )
);
Input.displayName = 'Input';

/**
 * Unstyled text input for the places that already carry their own `sx`
 * (inline cell editors, search fields, modal forms). It reproduces exactly the
 * reset the old Tailwind preflight applied to native inputs, so swapping the
 * tag from `<Box component="input">` to this component is visually inert.
 */
const BareInput = styled('input')({
  margin: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  font: 'inherit',
  color: 'inherit',
  outline: 'none',
});

export const TextInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, ...props }, ref) => (
    <BareInput ref={ref} className={className} {...props} />
  )
);
TextInput.displayName = 'TextInput';

const BareTextArea = styled('textarea')({
  margin: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  font: 'inherit',
  color: 'inherit',
  outline: 'none',
  resize: 'none',
});

export type TextAreaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  sx?: SxProps<Theme>;
};

export const TextArea = React.forwardRef<HTMLTextAreaElement, TextAreaProps>(
  ({ className, ...props }, ref) => (
    <BareTextArea ref={ref} className={className} {...props} />
  )
);
TextArea.displayName = 'TextArea';

/**
 * Native dropdown kept on purpose: these are inline form selects whose closed
 * appearance is fully driven by the caller's `sx`. Replacing them with MUI
 * `Select` would swap the OS popup for a portal menu and change both the
 * interaction model and the rendered box, which the 1:1 constraint rules out.
 */
const BareSelect = styled('select')({
  margin: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  font: 'inherit',
  color: 'inherit',
  outline: 'none',
  cursor: 'pointer',
});

export type NativeSelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  sx?: SxProps<Theme>;
};

export const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, ...props }, ref) => (
    <BareSelect ref={ref} className={className} {...props} />
  )
);
NativeSelect.displayName = 'NativeSelect';
