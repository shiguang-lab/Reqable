package proxy

import (
	"context"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	defaultDNSCacheTTL        = 5 * time.Minute
	defaultDNSCacheMaxEntries = 4096
	badIPTTL                  = 2 * time.Minute
)

var (
	fakeIPv4Net      = mustParseCIDR("198.18.0.0/15") // RFC 2544 benchmarking / TUN Fake-IP4
	fakeIPv6BenchNet = mustParseCIDR("2001:2::/48")   // RFC 5180 benchmarking / TUN Fake-IP6
	ulaIPv6Net       = mustParseCIDR("fc00::/7")      // Unique local / TUN Fake-IP6
)

func mustParseCIDR(cidr string) *net.IPNet {
	_, n, err := net.ParseCIDR(cidr)
	if err != nil {
		panic(err)
	}
	return n
}

func isSyntheticIPv6(ip net.IP) bool {
	if ip == nil || ip.To4() != nil {
		return false
	}
	return fakeIPv6BenchNet.Contains(ip) || ulaIPv6Net.Contains(ip)
}

func isSyntheticOrTunnelIPStr(ipStr string) bool {
	ip := net.ParseIP(strings.TrimSpace(ipStr))
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
		return true
	}
	return fakeIPv4Net.Contains(ip) || isSyntheticIPv6(ip)
}

// orderDialAddrs places non-synthetic addresses (including IPv4 Fake-IPs like 198.18.0.x)
// ahead of synthetic/TUN IPv6 addresses (2001:2::/48, fc00::/7). Many TUN cores return
// both 2001:2::x and 198.18.0.x; dialing 2001:2::x succeeds locally at TCP SYN then
// closes with EOF on TLS ClientHello when the upstream IPv6 proxy path is unavailable.
func orderDialAddrs(addrs []string) []string {
	if len(addrs) <= 1 {
		return addrs
	}
	preferred := make([]string, 0, len(addrs))
	deferred := make([]string, 0, len(addrs))
	for _, a := range addrs {
		ip := net.ParseIP(strings.TrimSpace(a))
		if isSyntheticIPv6(ip) {
			deferred = append(deferred, a)
		} else {
			preferred = append(preferred, a)
		}
	}
	return append(preferred, deferred...)
}

type dnsCacheEntry struct {
	addrs     []string
	expiresAt time.Time
}

type dnsCache struct {
	enabled atomic.Bool
	mu      sync.RWMutex
	entries map[string]dnsCacheEntry
	badIPs  map[string]time.Time
}

func newDNSCache() *dnsCache {
	c := &dnsCache{
		entries: make(map[string]dnsCacheEntry),
		badIPs:  make(map[string]time.Time),
	}
	c.enabled.Store(true)
	return c
}

var globalDNSCache = newDNSCache()

// SetDNSCacheEnabled enables or disables the proxy-level DNS resolution cache.
func SetDNSCacheEnabled(enabled bool) {
	globalDNSCache.enabled.Store(enabled)
	if !enabled {
		globalDNSCache.Clear()
	}
}

// Clear removes all cached DNS entries and bad-IP penalties.
func (c *dnsCache) Clear() {
	c.mu.Lock()
	c.entries = make(map[string]dnsCacheEntry)
	c.badIPs = make(map[string]time.Time)
	c.mu.Unlock()
}

func (c *dnsCache) markBadIP(rawIP string) {
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil || ip.IsLoopback() {
		return
	}
	key := strings.ToLower(ip.String())
	now := time.Now()
	c.mu.Lock()
	if len(c.badIPs) >= 2048 {
		for k, exp := range c.badIPs {
			if now.After(exp) {
				delete(c.badIPs, k)
			}
		}
	}
	c.badIPs[key] = now.Add(badIPTTL)
	c.mu.Unlock()
}

func (c *dnsCache) markBadRemote(addr net.Addr) {
	if addr == nil {
		return
	}
	host := addr.String()
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	c.markBadIP(host)
}

func (c *dnsCache) isBadIP(rawIP string) bool {
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil {
		return false
	}
	key := strings.ToLower(ip.String())
	now := time.Now()
	c.mu.RLock()
	exp, ok := c.badIPs[key]
	c.mu.RUnlock()
	if !ok {
		return false
	}
	if now.After(exp) {
		c.mu.Lock()
		if cur, exists := c.badIPs[key]; exists && now.After(cur) {
			delete(c.badIPs, key)
		}
		c.mu.Unlock()
		return false
	}
	return true
}

func (c *dnsCache) orderForDial(addrs []string) []string {
	ordered := orderDialAddrs(addrs)
	if len(ordered) <= 1 {
		return ordered
	}
	healthy := make([]string, 0, len(ordered))
	penalized := make([]string, 0, len(ordered))
	for _, a := range ordered {
		if c.isBadIP(a) {
			penalized = append(penalized, a)
		} else {
			healthy = append(healthy, a)
		}
	}
	if len(penalized) == 0 {
		return ordered
	}
	return append(healthy, penalized...)
}

func (c *dnsCache) lookup(ctx context.Context, host string) ([]string, bool) {
	if host == "" || net.ParseIP(host) != nil {
		return nil, false
	}
	key := strings.ToLower(strings.TrimSpace(host))
	now := time.Now()
	useCache := c.enabled.Load()

	if useCache {
		c.mu.RLock()
		entry, ok := c.entries[key]
		c.mu.RUnlock()
		if ok && now.Before(entry.expiresAt) && len(entry.addrs) > 0 {
			return c.orderForDial(entry.addrs), true
		}
	}

	addrs, err := net.DefaultResolver.LookupHost(ctx, host)
	if err != nil || len(addrs) == 0 {
		return nil, false
	}
	ordered := c.orderForDial(addrs)

	// Never pin synthetic/TUN Fake-IPs (e.g. 198.18.0.x, 2001:2::x) across requests,
	// because TUN cores rotate those mappings dynamically, while still honoring the safe order.
	hasSynthetic := false
	for _, a := range ordered {
		if isSyntheticOrTunnelIPStr(a) {
			hasSynthetic = true
			break
		}
	}
	if useCache && !hasSynthetic {
		c.mu.Lock()
		if len(c.entries) >= defaultDNSCacheMaxEntries {
			c.entries = make(map[string]dnsCacheEntry)
		}
		copied := append([]string(nil), ordered...)
		c.entries[key] = dnsCacheEntry{
			addrs:     copied,
			expiresAt: now.Add(defaultDNSCacheTTL),
		}
		c.mu.Unlock()
	}
	return ordered, true
}

func (c *dnsCache) evict(host string) {
	host = strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(host), "["), "]")
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	key := strings.ToLower(host)
	if key == "" {
		return
	}
	c.mu.Lock()
	delete(c.entries, key)
	c.mu.Unlock()
}

func dialWithDNSCache(ctx context.Context, dialer *net.Dialer, targetAddr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(targetAddr)
	if err != nil {
		return dialer.DialContext(ctx, "tcp", targetAddr)
	}
	if addrs, ok := globalDNSCache.lookup(ctx, host); ok {
		for _, ip := range addrs {
			conn, dialErr := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip, port))
			if dialErr == nil {
				return conn, nil
			}
		}
		globalDNSCache.evict(host)
	}
	return dialer.DialContext(ctx, "tcp", targetAddr)
}
