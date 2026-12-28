import * as React from 'react';
import MuiTooltip from '@mui/material/Tooltip';

type Side = 'top' | 'right' | 'bottom' | 'left';

interface TooltipConfig {
  delayDuration: number;
}

const TooltipConfigContext = React.createContext<TooltipConfig>({ delayDuration: 400 });

export const TooltipProvider: React.FC<{
  children: React.ReactNode;
  delayDuration?: number;
}> = ({ children, delayDuration = 400 }) => (
  <TooltipConfigContext.Provider value={{ delayDuration }}>{children}</TooltipConfigContext.Provider>
);

/** Marker components: only read for their props by `Tooltip`. */
export const TooltipTrigger: React.FC<{
  asChild?: boolean;
  children?: React.ReactNode;
}> = ({ children }) => <>{children}</>;

export const TooltipContent: React.FC<{
  side?: Side;
  sideOffset?: number;
  className?: string;
  children?: React.ReactNode;
}> = ({ children }) => <>{children}</>;

interface TooltipProps {
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  delayDuration?: number;
}

/**
 * Radix-shaped tooltip API implemented on top of MUI's `Tooltip`, so call sites
 * keep the `Trigger` / `Content` composition while the popup styling comes from
 * the MUI theme (`MuiTooltip` overrides in designsystem/theme.ts).
 */
export const Tooltip: React.FC<TooltipProps> = ({
  children,
  open,
  onOpenChange,
  delayDuration,
}) => {
  const config = React.useContext(TooltipConfigContext);
  const isControlled = open !== undefined;
  const [internalOpen, setInternalOpen] = React.useState(false);
  const effectiveOpen = isControlled ? open : internalOpen;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  // Dismiss open tooltips immediately when clicking anywhere or losing window focus
  // (e.g. opening a native secondary window like Settings where mouseleave never fires).
  React.useEffect(() => {
    if (!effectiveOpen) return;
    const hide = () => setOpen(false);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') hide();
    };
    window.addEventListener('blur', hide);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', hide);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [effectiveOpen, setOpen]);

  const parts = React.Children.toArray(children) as React.ReactElement[];
  const trigger = parts.find((p) => p.type === TooltipTrigger) as
    | React.ReactElement<{ children?: React.ReactNode }>
    | undefined;
  const content = parts.find((p) => p.type === TooltipContent) as
    | React.ReactElement<{ side?: Side; className?: string; children?: React.ReactNode }>
    | undefined;

  const anchor = trigger?.props.children;
  if (!anchor) return <>{children}</>;

  return (
    <MuiTooltip
      title={content?.props.children ?? ''}
      placement={content?.props.side ?? 'bottom'}
      enterDelay={delayDuration ?? config.delayDuration}
      enterNextDelay={delayDuration ?? config.delayDuration}
      leaveDelay={0}
      arrow={false}
      open={effectiveOpen}
      onOpen={() => {
        if (document.hidden || document.documentElement.dataset.windowFocused === 'false') {
          return;
        }
        setOpen(true);
      }}
      onClose={() => setOpen(false)}
      slotProps={{
        popper: { sx: { zIndex: 1200 } },
      }}
    >
      {anchor as React.ReactElement<Record<string, unknown>>}
    </MuiTooltip>
  );
};
