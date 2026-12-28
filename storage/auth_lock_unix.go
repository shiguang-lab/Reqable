//go:build darwin || linux || freebsd || openbsd || netbsd

package storage

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

// WithAuthRefreshLock serializes OAuth refresh-token rotation across Askable processes
// sharing the same data directory (e.g. GUI app and --mcp fallback processes).
func (s *Store) WithAuthRefreshLock(fn func() error) error {
	if s == nil || s.dataDir == "" {
		return fn()
	}
	lockPath := filepath.Join(s.dataDir, ".auth_refresh.lock")
	f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		// Do not fail auth refresh solely because the lock file cannot be opened.
		return fn()
	}
	defer f.Close()

	deadline := time.Now().Add(15 * time.Second)
	locked := false
	for {
		err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			locked = true
			break
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) && !errors.Is(err, syscall.EAGAIN) {
			break
		}
		if time.Now().After(deadline) {
			return errors.New("auth refresh lock timeout")
		}
		time.Sleep(25 * time.Millisecond)
	}
	if locked {
		defer func() { _ = syscall.Flock(int(f.Fd()), syscall.LOCK_UN) }()
	}
	return fn()
}
