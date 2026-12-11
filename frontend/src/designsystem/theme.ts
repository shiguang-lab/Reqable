import { createTheme } from '@mui/material/styles';

/**
 * MUI theme bridged onto the existing design tokens.
 * `src/designsystem/tokens.css` stays the single source of truth for colors:
 * every component override below references `var(--token)` directly, so the
 * dark/light switch keeps working through `[data-theme]` without rebuilding
 * the theme.
 */
export const askableTheme = createTheme({
  palette: {
    mode: 'dark',
    // Literal values only where MUI needs to do color math (alpha/darken).
    // Everything visible is overridden with var(--token) per component.
    primary: { main: '#eab242', light: '#f2be57', dark: '#d99f2e', contrastText: '#ffffff' },
    secondary: { main: '#5ec269', contrastText: '#ffffff' },
    error: { main: '#dc2626', contrastText: '#ffffff' },
    warning: { main: '#f4d026' },
    success: { main: '#5ec269' },
    info: { main: '#5fa8e8' },
    background: { default: '#2b2b2b', paper: '#363636' },
    text: {
      primary: '#e4e4e5',
      secondary: '#a0a0a3',
      disabled: '#727275',
    },
    divider: '#434343',
    action: {
      hover: 'rgba(255, 255, 255, 0.06)',
      selected: 'rgba(255, 255, 255, 0.11)',
      focus: 'rgba(234, 178, 66, 0.18)',
      disabled: '#727275',
      disabledBackground: '#262626',
    },
  },
  shape: { borderRadius: 4 },
  typography: {
    fontFamily: 'var(--font-sans)',
    fontSize: 13, // base token --fs-base
    button: { textTransform: 'none', fontWeight: 500, letterSpacing: 0 },
  },
  transitions: {
    duration: { shortest: 120, shorter: 150, short: 180, standard: 200 },
  },
  components: {
    // Askable uses flat, instant feedback: no ripple anywhere.
    MuiButtonBase: {
      styleOverrides: {
        // MUI's default ripple, restyled to the Askable accent so the press
        // feedback reads as part of the theme instead of a generic grey wash.
        root: {
          '&.Mui-focusVisible': {
            outline: '1px solid var(--accent)',
            outlineOffset: '-1px',
          },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          minWidth: 0,
          textTransform: 'none',
          letterSpacing: 0,
          fontFamily: 'var(--font-sans)',
          borderRadius: 5,
          lineHeight: 1,
          boxShadow: 'none',
          '&:focus-visible': { outline: 'none' },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
      },
    },
    MuiTooltip: {
      defaultProps: { disableInteractive: true, enterDelay: 400, leaveDelay: 0 },
      styleOverrides: {
        tooltip: {
          backgroundColor: '#ececec',
          color: '#222222',
          border: '1px solid rgba(0,0,0,0.15)',
          borderRadius: 4,
          padding: '3px 8px',
          fontSize: 'var(--fs-base)',
          fontWeight: 500,
          lineHeight: 1.4,
          boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
          maxWidth: 'none',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        root: { zIndex: 950 },
        container: { outline: 'none' },
      },
    },
    MuiBackdrop: {
      styleOverrides: {
        root: {
          backgroundColor: 'rgba(0,0,0,0.55)',
          backdropFilter: 'blur(1px)',
        },
        invisible: { backgroundColor: 'transparent', backdropFilter: 'none' },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 0 },
        // Do not hide the indicator globally — rail / underline tabs need it.
        // Horizontal chip-style TabsList still hides via slotProps.indicator.
      },
    },
    MuiTab: {
      styleOverrides: {
        root: { minHeight: 0, minWidth: 0, padding: 0, textTransform: 'none' },
      },
    },
    MuiMenu: {
      defaultProps: { transitionDuration: 0 },
      styleOverrides: {
        paper: {
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 6,
          boxShadow: 'var(--shadow-popup)',
          padding: 4,
          backgroundImage: 'none',
        },
        list: { padding: 0 },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          fontSize: 'var(--fs-base)',
          minHeight: 0,
          borderRadius: 4,
          padding: '6px 8px',
          '&:hover': { backgroundColor: 'var(--bg-hover)' },
          '&.Mui-selected': {
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent)',
          },
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        select: { padding: 0, fontSize: 'inherit' },
        icon: { color: 'var(--text-secondary)' },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 6,
          boxShadow: 'var(--shadow-popup)',
          backgroundImage: 'none',
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: { borderRadius: 4, padding: 4 },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          minHeight: 0,
          paddingTop: 0,
          paddingBottom: 0,
          borderRadius: 4,
          '&.Mui-selected': { backgroundColor: 'var(--bg-active)' },
          '&.Mui-selected:hover': { backgroundColor: 'var(--bg-active)' },
          '&:hover': { backgroundColor: 'var(--bg-hover)' },
        },
      },
    },
    MuiCssBaseline: {
      styleOverrides: { body: { backgroundColor: 'transparent' } },
    },
  },
});
