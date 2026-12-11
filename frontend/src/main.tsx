import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { StyledEngineProvider } from '@mui/material/styles';
import './designsystem/tokens.css';
import { askableTheme } from './designsystem/theme';
import App from './App';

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
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={askableTheme}>
        <RootErrorBoundary>
          <App />
        </RootErrorBoundary>
      </ThemeProvider>
    </StyledEngineProvider>
  </React.StrictMode>
);
