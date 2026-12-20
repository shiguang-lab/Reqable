import * as React from 'react';
import MuiTabs from '@mui/material/Tabs';
import MuiTab from '@mui/material/Tab';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import { Scrollbar } from './scrollbar';

interface TabsContextValue {
  value: string | false;
  setValue: (value: string) => void;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

function useTabsContext(component: string): TabsContextValue {
  const ctx = React.useContext(TabsContext);
  if (!ctx) throw new Error(`<${component}> must be used inside <Tabs>`);
  return ctx;
}

export interface TabsProps {
  value?: string | false;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}

export const Tabs: React.FC<TabsProps> = ({
  value,
  defaultValue = '',
  onValueChange,
  sx,
  children,
}) => {
  const [inner, setInner] = React.useState(defaultValue);
  const current = value !== undefined ? value : inner;
  const setValue = React.useCallback(
    (next: string) => {
      if (value === undefined) setInner(next);
      onValueChange?.(next);
    },
    [value, onValueChange]
  );
  return (
    <TabsContext.Provider value={{ value: current, setValue }}>
      <Box sx={[{ display: 'flex', flexDirection: 'column' }, ...(Array.isArray(sx) ? sx : [sx])]}>
        {children}
      </Box>
    </TabsContext.Provider>
  );
};

export const TabsList: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
}) => {
  const { value, setValue } = useTabsContext('TabsList');
  const triggers = React.Children.toArray(children) as React.ReactElement<{
    value?: string;
    children?: React.ReactNode;
  }>[];

  return (
    <MuiTabs
      className={className}
      value={value}
      onChange={(_, next: string) => setValue(next)}
      variant="standard"
      scrollButtons={false}
      slotProps={{
        indicator: {
          sx: {
            height: '2px',
            backgroundColor: 'var(--accent)',
            borderRadius: '1px',
            transition: 'left 180ms cubic-bezier(0.4, 0, 0.2, 1), width 180ms cubic-bezier(0.4, 0, 0.2, 1)',
          },
        },
      }}
      sx={{
        minHeight: 0,
        display: 'inline-flex',
        alignItems: 'center',
        overflow: 'visible',
        '& .MuiTabs-flexContainer': { gap: '8px', alignItems: 'center' },
      }}
    >
      {triggers.map((trigger, index) => (
        <MuiTab
          key={trigger.props.value ?? index}
          value={trigger.props.value}
          label={trigger.props.children}
          sx={{
            height: 34,
            minHeight: 34,
            minWidth: 0,
            padding: '0 10px',
            fontSize: 'var(--fs-base)',
            fontWeight: 400,
            lineHeight: 1,
            letterSpacing: 0,
            textTransform: 'none',
            color: 'var(--text-secondary)',
            transition: 'color 150ms',
            '&:hover': { color: 'var(--text-primary)' },
            '&.Mui-selected': {
              color: 'var(--text-primary)',
              fontWeight: 500,
            },
          }}
        />
      ))}
    </MuiTabs>
  );
};

export const TabsTrigger: React.FC<{ value: string; children?: React.ReactNode }> = ({
  children,
}) => <>{children}</>;

function stripNativeScrollSx(sx?: SxProps<Theme>): SxProps<Theme> | undefined {
  if (!sx) return sx;
  const list = (Array.isArray(sx) ? sx : [sx]).filter(Boolean) as Record<string, unknown>[];
  return list.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const next = { ...entry };
    delete next.overflow;
    delete next.overflowX;
    delete next.overflowY;
    delete next['&::-webkit-scrollbar'];
    delete next['&::-webkit-scrollbar-thumb'];
    delete next['&:hover::-webkit-scrollbar-thumb'];
    return next;
  }) as SxProps<Theme>;
}

export const TabsContent: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { value: string; sx?: SxProps<Theme> }
> = ({ value, className, sx, children, ...rest }) => {
  const ctx = useTabsContext('TabsContent');
  if (ctx.value !== value) return null;
  const cleaned = stripNativeScrollSx(sx);
  return (
    <Scrollbar
      scrollX={false}
      defer={false}
      className={className}
      sx={[
        { flex: 1, minHeight: 0, outline: 'none' },
        ...(Array.isArray(cleaned) ? cleaned : cleaned ? [cleaned] : []),
      ]}
      {...rest}
    >
      {children}
    </Scrollbar>
  );
};
