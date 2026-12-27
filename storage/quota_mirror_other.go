//go:build !darwin && !linux && !windows

package storage

// SaveQuotaMirror is a no-op on platforms without a configured keychain backend.
func SaveQuotaMirror(_, _ string) bool { return false }

// LoadQuotaMirror reports unavailable on platforms without a configured keychain backend.
func LoadQuotaMirror(_ string) (string, bool) { return "", false }
