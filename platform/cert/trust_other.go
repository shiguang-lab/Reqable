//go:build !darwin && !windows && !linux

package cert

import "fmt"

// IsTrusted reports whether the Root CA is trusted on non-macOS systems.
func (m *Manager) IsTrusted() (bool, string) {
	return false, fmt.Sprintf("Please import CA manually from %s", m.CACertPath())
}

// InstallToSystem returns manual import guidance on platforms without automated install implemented.
func (m *Manager) InstallToSystem() error {
	return fmt.Errorf("please import and trust %s in your system certificate store", m.CACertPath())
}
