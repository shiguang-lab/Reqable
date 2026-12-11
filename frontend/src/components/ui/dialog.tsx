import { ICON_SM } from '../../designsystem/iconSizes';
import * as React from 'react';
import MuiDialog from '@mui/material/Dialog';
import MuiDialogTitle from '@mui/material/DialogTitle';
import MuiIconButton from '@mui/material/IconButton';
import MuiButton from '@mui/material/Button';
import Box from '@mui/material/Box';
import { X } from 'lucide-react';
import type { SxProps, Theme } from '@mui/material/styles';
import { Scrollbar } from './scrollbar';

interface DialogContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
}

const DialogContext = React.createContext<DialogContextValue | null>(null);

function useDialogContext(): DialogContextValue {
  const ctx = React.useContext(DialogContext);
  if (!ctx) throw new Error('<DialogContent> must be used inside <Dialog>');
  return ctx;
}

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({ open, onOpenChange, children }) => (
  <DialogContext.Provider value={{ open, setOpen: onOpenChange }}>
    {children}
  </DialogContext.Provider>
);

/** Portal / trigger markers kept for API parity; rendering is owned by `DialogContent`. */
export const DialogTrigger: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);
export const DialogPortal: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);
export const DialogClose: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);
export const DialogOverlay: React.FC = () => null;

const paperSx: SxProps<Theme> = {
  margin: 0,
  maxHeight: 'none',
  maxWidth: 'none',
  borderRadius: '10px',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--bg-sidebar)',
  backgroundImage: 'none',
  color: 'var(--text-primary)',
  boxShadow: 'var(--shadow-popup)',
  outline: 'none',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  position: 'relative',
};

export interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
  hideClose?: boolean;
  sx?: SxProps<Theme>;
  children?: React.ReactNode;
}

export const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  ({ className, style, children, hideClose, sx, ...rest }, ref) => {
    const { open, setOpen } = useDialogContext();
    return (
      <MuiDialog
        open={open}
        onClose={() => setOpen(false)}
        maxWidth={false}
        fullWidth={false}
        transitionDuration={0}
        slotProps={{
          paper: {
            ref,
            className,
            style,
            sx: [paperSx, ...(Array.isArray(sx) ? sx : [sx])] as SxProps<Theme>,
            ...rest,
          },
        }}
      >
        {children}
        {!hideClose && (
          <MuiIconButton
            aria-label="Close"
            onClick={() => setOpen(false)}
            sx={{
              position: 'absolute',
              right: 12,
              top: 10,
              padding: '4px',
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <X size={ICON_SM} />
          </MuiIconButton>
        )}
      </MuiDialog>
    );
  }
);
DialogContent.displayName = 'DialogContent';

export const DialogHeader: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { sx?: SxProps<Theme> }
> = ({ className, sx, ...props }) => (
  <Box
    className={className}
    sx={[
      {
        display: 'flex',
        height: 42,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
        padding: '0 14px',
      },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
    {...props}
  />
);

export const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <MuiDialogTitle
    ref={ref}
    className={className}
    sx={{
      padding: 0,
      fontSize: 'var(--fs-base)',
      fontWeight: 500,
      lineHeight: 1.4,
      color: 'var(--text-primary)',
      fontFamily: 'var(--font-sans)',
    }}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export interface AskableModalActionButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'color'> {
  tone?: 'accent' | 'muted';
}

/** Footer text action button aligned to Askable dialog footers. */
export const AskableModalActionButton: React.FC<AskableModalActionButtonProps> = ({
  tone = 'accent',
  className,
  type = 'button',
  ...props
}) => (
  <MuiButton
    type={type}
    disableElevation
    className={className}
    sx={{
      display: 'inline-flex',
      height: 28,
      minWidth: 0,
      cursor: 'pointer',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '4px',
      padding: '0 8px',
      fontSize: 'var(--fs-lg)',
      fontWeight: 500,
      lineHeight: 1,
      textTransform: 'none',
      letterSpacing: 0,
      color: tone === 'accent' ? 'var(--accent)' : 'var(--text-secondary)',
      transition: 'background-color 150ms, color 150ms',
      '&:hover': {
        backgroundColor: 'var(--bg-hover)',
        color: tone === 'accent' ? 'var(--accent)' : 'var(--text-primary)',
      },
      '&.Mui-disabled': { opacity: 0.5 },
    }}
    {...props}
  />
);

export interface AskableModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  width?: number | string;
  height?: number | string;
  inset?: boolean;
  bodySx?: SxProps<Theme>;
  className?: string;
  footerLeft?: React.ReactNode;
  footerRight?: React.ReactNode;
  footerExtra?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Unified Askable modal shell with #363636 frame, centered header title,
 * optional #2B2B2B inset content panel, and vertically centered 48px footer bar.
 */
export const AskableModal: React.FC<AskableModalProps> = ({
  open,
  onOpenChange,
  title,
  width = 500,
  height,
  inset = true,
  bodySx,
  className,
  footerLeft,
  footerRight,
  footerExtra,
  children,
}) => {
  const hasFooter = Boolean(footerLeft || footerRight);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className={className}
        sx={{
          width: typeof width === 'number' ? `${width}px` : width,
          height: height === undefined ? undefined : typeof height === 'number' ? `${height}px` : height,
          border: '1px solid #48484a',
          backgroundColor: '#363636',
          padding: 0,
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)',
        }}
      >
        {title !== undefined && (
          <Box
            sx={{
              display: 'flex',
              height: 52,
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 16px',
              fontSize: 'var(--fs-2xl)',
              fontWeight: 500,
              color: 'var(--text-primary)',
            }}
          >
            {title}
          </Box>
        )}

        {inset ? (
          <Box
            sx={{
              margin: '0 16px',
              display: 'flex',
              minHeight: 0,
              flex: 1,
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: '6px',
              border: '1px solid #424244',
              backgroundColor: '#2B2B2B',
              ...(Array.isArray(bodySx) ? Object.assign({}, ...bodySx) : bodySx),
            }}
          >
            {children}
          </Box>
        ) : (
          <Scrollbar
            scrollX={false}
            defer={false}
            sx={{
              display: 'flex',
              minHeight: 0,
              flex: 1,
              flexDirection: 'column',
              ...(() => {
                const raw = (Array.isArray(bodySx) ? Object.assign({}, ...bodySx) : bodySx) as
                  | Record<string, unknown>
                  | undefined;
                if (!raw) return {};
                const next = { ...raw };
                delete next.overflow;
                delete next.overflowX;
                delete next.overflowY;
                delete next['&::-webkit-scrollbar'];
                delete next['&::-webkit-scrollbar-thumb'];
                delete next['&:hover::-webkit-scrollbar-thumb'];
                return next;
              })(),
            }}
          >
            {children}
          </Scrollbar>
        )}

        {footerExtra}

        {hasFooter && (
          <Box
            sx={{
              display: 'flex',
              height: 48,
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 18px',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>{footerLeft}</Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '16px' }}>{footerRight}</Box>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
};
