import 'overlayscrollbars/overlayscrollbars.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { StyledEngineProvider } from '@mui/material/styles';
import './designsystem/tokens.css';
import { askableTheme } from './designsystem/theme';
import App from './App';
import { api } from './services/api';
import { DetailWindow } from './components/devtools/DetailWindow';
import { SettingsWindow } from './components/devtools/SettingsWindow';
import { ToolWindow } from './components/devtools/toolbox/ToolWindow';

const bootParams = new URLSearchParams(window.location.search);
const windowMode = bootParams.get('window');
const detailWindowId =
  windowMode === 'detail' ? bootParams.get('id')?.trim() || '' : '';
const toolWindowId =
  windowMode === 'tool' ? bootParams.get('tool')?.trim() || 'base64' : '';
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

window.addEventListener('error', (ev) => {
  const root = document.getElementById('root');
  if (root && !root.innerText.trim()) {
    root.innerHTML = `<pre style="padding:24px;color:#fca5a5">${ev.message}</pre>`;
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
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={askableTheme}>
        <RootErrorBoundary>
          {detailWindowId ? (
            <DetailWindow recordId={detailWindowId} />
          ) : toolWindowId ? (
            <ToolWindow toolId={toolWindowId} />
          ) : isSettingsWindow ? (
            <SettingsWindow />
          ) : (
            <App />
          )}
        </RootErrorBoundary>
      </ThemeProvider>
    </StyledEngineProvider>
  </React.StrictMode>
);
