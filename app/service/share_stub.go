//go:build !darwin || !cgo

package service

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// Non-macOS / no-cgo fallback: reveal the file so the user can share manually.
func showSystemShareFile(path string, _, _, _, _ float64) error {
	path = strings.TrimSpace(path)
	if path == "" {
		return fmt.Errorf("share path is empty")
	}
	if _, err := os.Stat(path); err != nil {
		return fmt.Errorf("share file missing: %w", err)
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("explorer", "/select,", filepath.Clean(abs)).Run()
	case "darwin":
		return exec.Command("open", "-R", abs).Run()
	default:
		dir := filepath.Dir(abs)
		return exec.Command("xdg-open", dir).Run()
	}
}
