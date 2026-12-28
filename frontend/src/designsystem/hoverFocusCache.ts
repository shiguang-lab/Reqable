import createCache from '@emotion/cache';
import { prefixer } from 'stylis';

const FOCUS_GATE = ':where(html[data-window-focused="true"])';

/**
 * Rewrites a single CSS selector containing `:hover` so it only matches while the
 * window is focused. Using `:where(...)` keeps selector specificity unchanged.
 */
export function gateHoverSelector(selector: string): string {
  if (!selector.includes(':hover') || selector.includes('data-window-focused')) {
    return selector;
  }
  const trimmed = selector.trim();
  if (/^html(?:\b|\[|:)/.test(trimmed)) {
    return trimmed.replace(/^html/, 'html[data-window-focused="true"]');
  }
  return `${FOCUS_GATE} ${trimmed}`;
}

function gateHoverPlugin(element: { type: string; props?: string[] | string }) {
  if (element.type !== 'rule' || !Array.isArray(element.props)) {
    return;
  }
  element.props = element.props.map(gateHoverSelector);
}

/**
 * Shared Emotion cache (with `prepend: true` matching `StyledEngineProvider injectFirst`)
 * that prevents stuck `:hover` highlights in background WKWebView windows when a native
 * secondary window (Settings / Tool / Detail / QR) or another app takes focus.
 */
export const focusGatedEmotionCache = createCache({
  key: 'askable',
  prepend: true,
  stylisPlugins: [prefixer, gateHoverPlugin],
});
