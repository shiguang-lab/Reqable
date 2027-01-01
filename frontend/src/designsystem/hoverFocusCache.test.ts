import { describe, expect, it } from 'vitest';
import { focusGatedEmotionCache, gateHoverSelector } from './hoverFocusCache';

describe('gateHoverSelector', () => {
  it('leaves non-hover selectors untouched', () => {
    expect(gateHoverSelector('.MuiButton-root')).toBe('.MuiButton-root');
    expect(gateHoverSelector('.Mui-selected')).toBe('.Mui-selected');
  });

  it('wraps hover selectors with zero-specificity :where(html[data-window-focused="true"])', () => {
    expect(gateHoverSelector('.MuiButton-root:hover')).toBe(
      ':where(html[data-window-focused="true"]) .MuiButton-root:hover',
    );
    expect(gateHoverSelector('.askable-resizable-handle:hover::before')).toBe(
      ':where(html[data-window-focused="true"]) .askable-resizable-handle:hover::before',
    );
  });

  it('does not double-gate selectors already scoped to data-window-focused', () => {
    const already = 'html[data-window-focused="true"] .btn:hover';
    expect(gateHoverSelector(already)).toBe(already);
  });

  it('handles selectors rooted on html', () => {
    expect(gateHoverSelector('html .btn:hover')).toBe('html[data-window-focused="true"] .btn:hover');
  });

  it('inserts prefixed hover rules through @emotion/cache without stylis AST errors', () => {
    const css = focusGatedEmotionCache.insert(
      '.btn:hover',
      { name: 'hover-focus-cache-prefix-test', styles: 'user-select:none;display:flex;color:red;' },
      { insert: () => {} } as never,
      false,
    );
    expect(css).toContain(':where(html[data-window-focused="true"]) .btn:hover');
    expect(css).toContain('-webkit-user-select:none');
  });
});
