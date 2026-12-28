//go:build windows

package storage

import (
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

const (
	winLockfileFailImmediately = 0x00000001
	winLockfileExclusiveLock   = 0x00000002
	winErrLockViolation        = syscall.Errno(33)
)

var (
	modKernel32      = syscall.NewLazyDLL("kernel32.dll")
	procLockFileEx   = modKernel32.NewProc("LockFileEx")
	procUnlockFileEx = modKernel32.NewProc("UnlockFileEx")
)

// WithAuthRefreshLock serializes OAuth refresh-token rotation across Askable processes
// sharing the same data directory.
func (s *Store) WithAuthRefreshLock(fn func() error) error {
	if s == nil || s.dataDir == "" {
		return fn()
	}
	lockPath := filepath.Join(s.dataDir, ".auth_refresh.lock")
	f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return fn()
	}
	defer f.Close()

	var overlapped syscall.Overlapped
	deadline := time.Now().Add(15 * time.Second)
	locked := false
	for {
		r1, _, callErr := procLockFileEx.Call(
			f.Fd(),
			winLockfileExclusiveLock|winLockfileFailImmediately,
			0,
			1,
			0,
			uintptr(unsafe.Pointer(&overlapped)),
		)
		if r1 != 0 {
			locked = true
			break
		}
		if callErr != winErrLockViolation {
			break
		}
		if time.Now().After(deadline) {
			return errors.New("auth refresh lock timeout")
		}
		time.Sleep(25 * time.Millisecond)
	}
	if locked {
		defer func() {
			_, _, _ = procUnlockFileEx.Call(f.Fd(), 0, 1, 0, uintptr(unsafe.Pointer(&overlapped)))
		}()
	}
	return fn()
}
