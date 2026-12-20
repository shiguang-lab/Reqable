package procinfo

import (
	"net"
	"sync"
	"time"
)

type cacheEntry struct {
	info      Info
	expiresAt time.Time
}

type portCacheResolver struct {
	mu     sync.RWMutex
	cache  map[string]cacheEntry
	lookup func(port string) Info
}

func newPortCacheResolver(lookup func(port string) Info) Resolver {
	return &portCacheResolver{
		cache:  make(map[string]cacheEntry),
		lookup: lookup,
	}
}

func (r *portCacheResolver) Resolve(clientAddr string) Info {
	host, port, err := net.SplitHostPort(clientAddr)
	if err != nil || port == "" {
		return Info{AppName: "Unknown", AppID: "unknown"}
	}
	ip := net.ParseIP(host)
	if ip != nil && !ip.IsLoopback() {
		return Info{AppName: "未知应用", AppID: "unknown"}
	}

	r.mu.RLock()
	if cached, ok := r.cache[port]; ok && time.Now().Before(cached.expiresAt) {
		r.mu.RUnlock()
		return cached.info
	}
	r.mu.RUnlock()

	info := r.lookup(port)

	r.mu.Lock()
	if len(r.cache) > 512 {
		r.cache = make(map[string]cacheEntry)
	}
	r.cache[port] = cacheEntry{info: info, expiresAt: time.Now().Add(10 * time.Second)}
	r.mu.Unlock()
	return info
}
