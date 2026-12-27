//go:build !darwin && !windows && !linux

package sysproxy

import "errors"

type noopManager struct{}

// NewManager creates a fallback system proxy manager for non-macOS targets.
func NewManager() Manager {
	return &noopManager{}
}

func (m *noopManager) Enable(host string, port int) error {
	return errors.New("automatic system proxy configuration not implemented on this OS")
}

func (m *noopManager) Disable() error {
	return nil
}

func (m *noopManager) IsEnabled(host string, port int) bool {
	return false
}
