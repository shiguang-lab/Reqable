//go:build !darwin && !linux && !freebsd && !openbsd && !netbsd && !windows

package storage

// WithAuthRefreshLock is a no-op on platforms without a file locking implementation.
func (s *Store) WithAuthRefreshLock(fn func() error) error {
	return fn()
}
