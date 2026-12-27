//go:build windows

package cert

import (
	"crypto/sha1"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"os/exec"
	"strings"
	"syscall"
)

func caSHA1Fingerprint(caPEM []byte) (string, error) {
	block, _ := pem.Decode(caPEM)
	if block == nil {
		return "", fmt.Errorf("invalid CA PEM")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return "", err
	}
	sum := sha1.Sum(cert.Raw)
	return strings.ToLower(hex.EncodeToString(sum[:])), nil
}

// IsTrusted checks the current user's Windows Root certificate store for the exact Askable Root CA thumbprint.
func (m *Manager) IsTrusted() (bool, string) {
	fp, err := caSHA1Fingerprint(m.CACertPEM())
	if err != nil {
		return false, err.Error()
	}
	cmd := exec.Command("certutil", "-user", "-store", "Root", fp)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	norm := strings.ToLower(strings.ReplaceAll(string(out), " ", ""))
	if err == nil && strings.Contains(norm, fp) {
		return true, "CA is trusted in Windows Current User Root store"
	}
	return false, fmt.Sprintf("CA not trusted yet; click Install or import %s into Current User Root store", m.CACertPath())
}

// InstallToSystem installs the Root CA into the current user's Windows Root certificate store.
func (m *Manager) InstallToSystem() error {
	cmd := exec.Command("certutil", "-user", "-addstore", "Root", m.CACertPath())
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("certutil failed: %v (%s)", err, strings.TrimSpace(string(out)))
	}
	return nil
}
