export type RestProxyMode = 'none' | 'debug' | 'system';

/** Resolve the proxy a REST/Raw send should use. The address-bar toggle forces debug proxy. */
export function resolveRestProxy(
  proxyMode: string | undefined,
  followDebug: boolean | undefined,
  proxyRunning: boolean,
): { proxyMode: RestProxyMode; useProxy: boolean; followDebug: boolean } {
  const following = followDebug === true || proxyMode === 'debug';
  const mode: RestProxyMode = following
    ? 'debug'
    : proxyMode === 'none' || proxyMode === 'system'
      ? proxyMode
      : 'system';
  const useProxy = mode === 'debug' ? proxyRunning : mode === 'system';
  return { proxyMode: useProxy ? mode : mode === 'none' ? 'none' : mode, useProxy, followDebug: following };
}

export function toggleFollowDebug(proxyMode: string | undefined, followDebug: boolean | undefined): {
  followDebug: boolean;
  proxyMode: RestProxyMode;
} {
  const active = followDebug === true || proxyMode === 'debug';
  if (active) {
    return { followDebug: false, proxyMode: proxyMode === 'debug' ? 'system' : ((proxyMode as RestProxyMode) || 'system') };
  }
  return { followDebug: true, proxyMode: 'debug' };
}
