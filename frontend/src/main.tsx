import 'overlayscrollbars/overlayscrollbars.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { CacheProvider } from '@emotion/react';
import { ThemeProvider } from '@mui/material/styles';
import './designsystem/tokens.css';
import { askableTheme } from './designsystem/theme';
import { focusGatedEmotionCache } from './designsystem/hoverFocusCache';
import App from './App';
import { api } from './services/api';
import { DetailWindow } from './components/devtools/DetailWindow';
import { QrWindow } from './components/devtools/QrWindow';
import { SettingsWindow } from './components/devtools/SettingsWindow';
import { ToolWindow } from './components/devtools/toolbox/ToolWindow';

const bootParams = new URLSearchParams(window.location.search);
const windowMode = bootParams.get('window');
const detailWindowId =
  windowMode === 'detail' ? bootParams.get('id')?.trim() || '' : '';
const toolWindowId =
  windowMode === 'tool' ? bootParams.get('tool')?.trim() || 'base64' : '';
const qrWindowUrl =
  windowMode === 'qrcode' ? bootParams.get('url') || '' : null;
const isSettingsWindow = windowMode === 'settings';

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(err: unknown) {
    return { error: String(err) };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: '#fca5a5', background: '#262626', fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
          Render Error: {this.state.error}
        </div>
      );
    }
    return this.props.children;
  }
}

document.documentElement.dataset.windowFocused = 'true';
window.addEventListener('focus', () => {
  document.documentElement.dataset.windowFocused = 'true';
});
window.addEventListener('blur', () => {
  document.documentElement.dataset.windowFocused = 'false';
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active.tagName === 'BUTTON' || active.getAttribute('role') === 'button')) {
    active.blur();
  }
});

window.addEventListener('error', (ev) => {
  const root = document.getElementById('root');
  if (root && !root.innerText.trim()) {
    const pre = document.createElement('pre');
    pre.style.padding = '24px';
    pre.style.color = '#fca5a5';
    pre.textContent = ev.message || 'Unknown error';
    root.replaceChildren(pre);
  }
  void api.reportClientError(ev.message || 'frontend error', ev.error?.stack || '');
});
window.addEventListener('unhandledrejection', (ev) => {
  const reason = ev.reason;
  const message = reason instanceof Error ? reason.message : String(reason ?? 'unhandled rejection');
  const stack = reason instanceof Error ? reason.stack || '' : '';
  void api.reportClientError(message, stack);
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CacheProvider value={focusGatedEmotionCache}>
      <ThemeProvider theme={askableTheme}>
        <RootErrorBoundary>
          {detailWindowId ? (
            <DetailWindow recordId={detailWindowId} />
          ) : toolWindowId ? (
            <ToolWindow toolId={toolWindowId} />
          ) : qrWindowUrl !== null ? (
            <QrWindow initialUrl={qrWindowUrl} />
          ) : isSettingsWindow ? (
            <SettingsWindow />
          ) : (
            <App />
          )}
        </RootErrorBoundary>
      </ThemeProvider>
    </CacheProvider>
  </React.StrictMode>
);
