import { describe, expect, it } from 'vitest';
import { resolveRestProxy, toggleFollowDebug } from './restProxy';

describe('resolveRestProxy', () => {
  it('uses the settings proxy when follow-debug is off', () => {
    expect(resolveRestProxy('system', false, true)).toMatchObject({ proxyMode: 'system', useProxy: true });
    expect(resolveRestProxy('none', false, true)).toMatchObject({ proxyMode: 'none', useProxy: false });
  });

  it('forces the debug proxy when following debug', () => {
    expect(resolveRestProxy('system', true, true)).toMatchObject({ proxyMode: 'debug', useProxy: true });
    expect(resolveRestProxy('none', true, false)).toMatchObject({ proxyMode: 'debug', useProxy: false });
  });

  it('toggles the address-bar control onto debug proxy', () => {
    expect(toggleFollowDebug('system', false)).toEqual({ followDebug: true, proxyMode: 'debug' });
    expect(toggleFollowDebug('debug', true)).toEqual({ followDebug: false, proxyMode: 'system' });
  });
});
