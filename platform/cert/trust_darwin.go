//go:build darwin

package cert

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	defaultVerifyTimeout = 5 * time.Second
	defaultTrustTimeout  = 45 * time.Second
	loginTrustTimeout    = 20 * time.Second
)

type cmdRunner func(ctx context.Context, name string, args ...string) ([]byte, error)

var runDarwinCommand cmdRunner = func(ctx context.Context, name string, args ...string) ([]byte, error) {
	return exec.CommandContext(ctx, name, args...).CombinedOutput()
}

// IsTrusted checks whether the Askable Root CA is trusted in the macOS keychain.
func (m *Manager) IsTrusted() (bool, string) {
	ctx, cancel := context.WithTimeout(context.Background(), defaultVerifyTimeout)
	defer cancel()
	out, err := runDarwinCommand(ctx, "/usr/bin/security", "verify-cert", "-c", m.CACertPath(), "-p", "ssl")
	if err == nil {
		return true, "Trusted in macOS Keychain"
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return false, "Trust verification timed out"
	}
	return false, fmt.Sprintf("Not trusted yet (%s)", strings.TrimSpace(string(out)))
}

// InstallToSystem attempts to install and trust the Root CA in macOS Keychain
// with bounded timeouts so authorization prompts never hang indefinitely.
func (m *Manager) InstallToSystem() error {
	if trusted, _ := m.IsTrusted(); trusted {
		return nil
	}

	certPath := m.CACertPath()
	if _, err := os.Stat(certPath); err != nil {
		return fmt.Errorf("CA certificate file unavailable: %w", err)
	}

	appleScript := `on run argv
	set certPath to item 1 of argv
	do shell script "/usr/bin/security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain " & quoted form of certPath with administrator privileges
end run`

	ctx, cancel := context.WithTimeout(context.Background(), defaultTrustTimeout)
	defer cancel()
	out, err := runDarwinCommand(ctx, "/usr/bin/osascript", "-e", appleScript, "--", certPath)
	if err == nil {
		if trusted, msg := m.IsTrusted(); !trusted {
			return fmt.Errorf("CA added to System Keychain but verification failed: %s", msg)
		}
		return nil
	}

	trimmed := strings.TrimSpace(string(out))
	if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("系统授权超时，请在系统弹窗确认或点击“手动”标签页导入证书")
	}
	if strings.Contains(trimmed, "-128") || strings.Contains(strings.ToLower(trimmed), "user canceled") {
		return fmt.Errorf("已取消系统授权，如需继续可重新点击安装或切换手动安装")
	}

	// Fallback to user login keychain when admin AppleScript prompt is unavailable.
	fallbackCtx, fallbackCancel := context.WithTimeout(context.Background(), loginTrustTimeout)
	defer fallbackCancel()
	fbOut, fbErr := runDarwinCommand(
		fallbackCtx,
		"/usr/bin/security",
		"add-trusted-cert",
		"-r",
		"trustRoot",
		"-k",
		osLoginKeychain(),
		certPath,
	)
	if fbErr == nil {
		if trusted, msg := m.IsTrusted(); !trusted {
			return fmt.Errorf("CA added to login keychain but verification failed: %s", msg)
		}
		return nil
	}
	if errors.Is(fallbackCtx.Err(), context.DeadlineExceeded) || errors.Is(fbErr, context.DeadlineExceeded) {
		return fmt.Errorf("钥匙串信任授权超时，请检查系统弹窗或使用“手动”方式安装证书")
	}
	return fmt.Errorf("安装证书失败: %v (%s)", fbErr, strings.TrimSpace(string(fbOut)))
}

func osLoginKeychain() string {
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return filepath.Join(home, "Library", "Keychains", "login.keychain-db")
	}
	return "login.keychain-db"
}
