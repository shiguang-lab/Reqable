//go:build linux

package cert

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type linuxAnchorSpec struct {
	dir        string
	refreshCmd []string
}

var linuxAnchorSpecs = []linuxAnchorSpec{
	{dir: "/usr/local/share/ca-certificates", refreshCmd: []string{"update-ca-certificates"}},
	{dir: "/etc/pki/ca-trust/source/anchors", refreshCmd: []string{"update-ca-trust", "extract"}},
	{dir: "/etc/ca-certificates/trust-source/anchors", refreshCmd: []string{"trust", "extract-compat"}},
}

// IsTrusted checks whether the exact active Askable Root CA is installed in a Linux trust anchor directory.
func (m *Manager) IsTrusted() (bool, string) {
	want := bytes.TrimSpace(m.CACertPEM())
	for _, spec := range linuxAnchorSpecs {
		p := filepath.Join(spec.dir, "askable-ca.crt")
		if got, err := os.ReadFile(p); err == nil && bytes.Equal(bytes.TrimSpace(got), want) {
			return true, "CA installed at " + p
		}
	}
	return false, fmt.Sprintf("CA not installed in system trust store; import %s", m.CACertPath())
}

// InstallToSystem copies the Root CA into the distro trust anchor directory and refreshes the store.
func (m *Manager) InstallToSystem() error {
	data := m.CACertPEM()
	for _, spec := range linuxAnchorSpecs {
		if info, err := os.Stat(spec.dir); err == nil && info.IsDir() {
			target := filepath.Join(spec.dir, "askable-ca.crt")
			if err := os.WriteFile(target, data, 0o644); err != nil {
				return fmt.Errorf("无法写入 %s（需要管理员权限）：sudo cp %q %q && sudo %s", target, m.CACertPath(), target, strings.Join(spec.refreshCmd, " "))
			}
			cmd := exec.Command(spec.refreshCmd[0], spec.refreshCmd[1:]...)
			if out, err := cmd.CombinedOutput(); err != nil {
				_ = os.Remove(target)
				return fmt.Errorf("刷新系统证书失败: %v (%s)", err, strings.TrimSpace(string(out)))
			}
			return nil
		}
	}
	return fmt.Errorf("未找到受支持的系统证书目录，请手动导入 %s", m.CACertPath())
}
