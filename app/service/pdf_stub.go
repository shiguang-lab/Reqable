//go:build !darwin || !cgo

package service

import "fmt"

// SavePDFFromHTML is unavailable on this platform.
func (s *PlatformService) SavePDFFromHTML(defaultName, html string) (bool, error) {
	return false, fmt.Errorf("PDF 导出仅在 macOS 可用")
}
