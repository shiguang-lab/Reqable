//go:build darwin

package procinfo

import (
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

type cacheEntry struct {
	info      Info
	expiresAt time.Time
}

type darwinResolver struct {
	mu    sync.RWMutex
	cache map[string]cacheEntry
}

// NewResolver returns a macOS socket-to-process resolver backed by lsof with a short cache.
func NewResolver() Resolver {
	return &darwinResolver{
		cache: make(map[string]cacheEntry),
	}
}

func (r *darwinResolver) Resolve(clientAddr string) Info {
	host, port, err := net.SplitHostPort(clientAddr)
	if err != nil || port == "" {
		return Info{AppName: "Unknown", AppID: "unknown"}
	}
	ip := net.ParseIP(host)
	if ip != nil && !ip.IsLoopback() {
		return Info{AppName: "Remote (" + host + ")", AppID: "remote:" + host}
	}

	r.mu.RLock()
	if cached, ok := r.cache[port]; ok && time.Now().Before(cached.expiresAt) {
		r.mu.RUnlock()
		return cached.info
	}
	r.mu.RUnlock()

	info := lookupPortDarwin(port)

	r.mu.Lock()
	if len(r.cache) > 512 {
		r.cache = make(map[string]cacheEntry)
	}
	r.cache[port] = cacheEntry{info: info, expiresAt: time.Now().Add(10 * time.Second)}
	r.mu.Unlock()
	return info
}

func lookupPortDarwin(port string) Info {
	out, err := exec.Command("lsof", "-nP", "-iTCP:"+port, "-F", "pc").Output()
	if err != nil {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	selfPID := os.Getpid()
	var pid int
	var cmd string
	var curPID int
	var curCmd string
	commit := func() bool {
		if curPID > 0 && curPID != selfPID && curCmd != "" {
			pid = curPID
			cmd = curCmd
			return true
		}
		return false
	}
	for _, line := range strings.Split(string(out), "\n") {
		if strings.HasPrefix(line, "p") {
			if commit() {
				break
			}
			curPID, _ = strconv.Atoi(line[1:])
			curCmd = ""
		} else if strings.HasPrefix(line, "c") {
			curCmd = strings.TrimSpace(line[1:])
		}
	}
	if pid == 0 {
		commit()
	}
	if cmd == "" {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	// lsof escapes spaces as \x20
	cmd = strings.ReplaceAll(cmd, `\x20`, " ")
	return enrichDarwinProcessInfo(pid, cmd)
}
