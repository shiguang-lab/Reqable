import Box from '@mui/material/Box';
import * as React from 'react';
import MuiInputBase from '@mui/material/InputBase';
import MuiMenuItem from '@mui/material/MenuItem';
import MuiSelect, { type SelectProps as MuiSelectProps } from '@mui/material/Select';
import type { SxProps, Theme } from '@mui/material/styles';

interface SelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
  sx?: SxProps<Theme>;
}

interface SelectContextValue {
  value: string;
  setValue: (value: string) => void;
  disabled?: boolean;
  options: SelectOption[];
  paperSx?: SxProps<Theme>;
}

const SelectContext = React.createContext<SelectContextValue | null>(null);

export interface SelectProps {
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  children?: React.ReactNode;
}

/**
 * Composition API preserved from the previous Radix implementation
 * (`Select` / `SelectTrigger` / `SelectContent` / `SelectItem`), backed by
 * MUI `Select` + `InputBase` + `MenuItem`.
 */
export const Select: React.FC<SelectProps> = ({ value = '', onValueChange, disabled, children }) => {
  const parts = React.Children.toArray(children) as React.ReactElement[];
  const content = parts.find((p) => p.type === SelectContent) as
    | React.ReactElement<{ children?: React.ReactNode; sx?: SxProps<Theme> }>
    | undefined;

  const options = React.useMemo<SelectOption[]>(() => {
    if (!content) return [];
    return (React.Children.toArray(content.props.children) as React.ReactElement<SelectItemProps>[])
      .filter((item) => item?.props?.value !== undefined)
      .map((item) => ({
        value: item.props.value,
        label: item.props.children,
        disabled: item.props.disabled,
        sx: item.props.sx,
      }));
  }, [content]);

  return (
    <SelectContext.Provider
      value={{
        value,
        setValue: (next) => onValueChange?.(next),
        disabled,
        options,
        paperSx: content?.props.sx,
      }}
    >
      {children}
    </SelectContext.Provider>
  );
};

export const SelectGroup: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);

export function SelectValue(): React.ReactElement {
  const ctx = React.useContext(SelectContext);
  if (!ctx) return <></>;
  const current = ctx.options.find((option) => option.value === ctx.value);
  return (
    <Box
      component="span"
      sx={{
        display: 'block',
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {current?.label ?? ''}
    </Box>
  );
}

/** Extract `px` from caller `sx` so horizontal padding stays inside `.MuiSelect-select` (full click hit-box). */
function splitSelectSx(sx?: SxProps<Theme>): {
  padX?: string | number;
  restSx: SxProps<Theme>[];
} {
  const list = (Array.isArray(sx) ? sx : sx ? [sx] : []).filter(Boolean) as SxProps<Theme>[];
  let padX: string | number | undefined;
  const restSx: SxProps<Theme>[] = [];
  for (const entry of list) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && 'px' in entry) {
      const { px, ...rest } = entry as Record<string, unknown>;
      if (px !== undefined) padX = px as string | number;
      restSx.push(rest as SxProps<Theme>);
    } else {
      restSx.push(entry);
    }
  }
  return { padX, restSx };
}

export interface SelectTriggerProps
  extends Omit<MuiSelectProps<string>, 'value' | 'onChange' | 'children' | 'variant'> {
  solidCaret?: boolean;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}

export const SelectTrigger = React.forwardRef<HTMLDivElement, SelectTriggerProps>(
  ({ className, solidCaret: _solidCaret, sx, children, ...rest }, ref) => {
    const ctx = React.useContext(SelectContext);
    const triggerElRef = React.useRef<HTMLDivElement | null>(null);
    const [menuMinWidth, setMenuMinWidth] = React.useState(128);

    const handleRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        triggerElRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    const { padX, restSx } = splitSelectSx(sx);
    const padXCss = typeof padX === 'number' ? `${padX}px` : padX ?? '8px';

    return (
      <MuiSelect
        ref={handleRef}
        className={className}
        value={ctx?.value ?? ''}
        disabled={ctx?.disabled}
        displayEmpty
        input={<MuiInputBase />}
        onChange={(event) => ctx?.setValue(String(event.target.value))}
        onOpen={() => {
          setMenuMinWidth(Math.max(128, triggerElRef.current?.clientWidth ?? 0));
        }}
        renderValue={() => children}
        MenuProps={{
          anchorOrigin: { vertical: 'bottom', horizontal: 'left' },
          transformOrigin: { vertical: 'top', horizontal: 'left' },
          transitionDuration: 0,
          slotProps: {
            paper: {
              style: { minWidth: menuMinWidth },
              sx: [
                { marginTop: '4px', maxHeight: 256 },
                ...(Array.isArray(ctx?.paperSx) ? (ctx.paperSx as SxProps<Theme>[]) : ctx?.paperSx ? [ctx.paperSx] : []),
              ] as SxProps<Theme>,
            },
            list: { sx: { padding: 0 } },
          },
        }}
        sx={[
          {
            '--select-px': padXCss,
            display: 'inline-flex',
            height: 28,
            width: '100%',
            alignItems: 'center',
            boxSizing: 'border-box',
            borderRadius: '4px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-input)',
            padding: 0,
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--fs-base)',
            lineHeight: 1.25,
            color: 'var(--text-primary)',
            textAlign: 'left',
            cursor: 'pointer',
            '&:hover': { borderColor: 'var(--border-strong)' },
            '&.Mui-focused': { borderColor: 'var(--accent)' },
            '&.Mui-disabled': {
              opacity: 0.5,
              cursor: 'not-allowed',
              color: 'var(--text-primary)',
            },
            '& .MuiSelect-select.MuiSelect-select': {
              display: 'flex',
              alignItems: 'center',
              flex: '1 1 0%',
              minWidth: 0,
              minHeight: 0,
              height: '100%',
              boxSizing: 'border-box',
              paddingTop: 0,
              paddingBottom: 0,
              paddingLeft: 'var(--select-px)',
              paddingRight: 'calc(var(--select-px) + 14px)',
              fontSize: 'inherit',
            },
            '& .MuiSelect-icon': {
              right: 'calc(var(--select-px) - 7px)',
              color: 'var(--text-secondary)',
              transition: 'transform 150ms',
            },
          },
          ...restSx,
        ] as SxProps<Theme>}
        {...rest}
      >
        {ctx?.options.map((option) => (
          <MuiMenuItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            sx={[
              {
                display: 'flex',
                width: '100%',
                minHeight: 0,
                alignItems: 'center',
                borderRadius: '4px',
                padding: '6px 8px',
                position: 'relative',
                fontSize: 'var(--fs-base)',
                lineHeight: 1.4,
                color: 'var(--text-primary)',
                '&.Mui-selected': {
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  '&:hover, &.Mui-focusVisible': {
                    backgroundColor: 'var(--accent)',
                    color: '#1b1b1c',
                  },
                },
                '&:hover, &.Mui-focusVisible': {
                  backgroundColor: 'var(--accent)',
                  color: '#1b1b1c',
                },
              },
              ...(Array.isArray(option.sx) ? option.sx : option.sx ? [option.sx] : []),
            ] as SxProps<Theme>}
          >
            {option.label}
          </MuiMenuItem>
        ))}
      </MuiSelect>
    );
  }
);
SelectTrigger.displayName = 'SelectTrigger';

export const SelectContent: React.FC<{
  className?: string;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}> = ({ children }) => <>{children}</>;

export interface SelectItemProps {
  value: string;
  disabled?: boolean;
  className?: string;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}

/** Marker: `Select` reads these props to build the MUI menu options. */
export const SelectItem: React.FC<SelectItemProps> = () => null;

export const SelectSeparator: React.FC = () => null;
