//go:build darwin

package storage

import (
	"bytes"
	"os/exec"
	"strings"
)

const quotaKeychainService = "com.shiguanglab.askable.quota"

// SaveQuotaMirror stores an opaque quota/secret value in the macOS Keychain via stdin.
func SaveQuotaMirror(account, value string) bool {
	if strings.TrimSpace(account) == "" || strings.ContainsAny(account, "\r\n\x00") || strings.ContainsAny(value, "\r\n\x00") {
		return false
	}
	cmdLine := "add-generic-password -U -a " + quoteSecurityArg(account) +
		" -s " + quoteSecurityArg(quotaKeychainService) +
		" -w " + quoteSecurityArg(value) + "\n"
	cmd := exec.Command("/usr/bin/security", "-i")
	cmd.Stdin = strings.NewReader(cmdLine)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	return cmd.Run() == nil && !strings.Contains(stderr.String(), "Error:")
}

// LoadQuotaMirror retrieves an opaque quota/secret value from the macOS Keychain.
func LoadQuotaMirror(account string) (string, bool) {
	if strings.TrimSpace(account) == "" || strings.ContainsAny(account, "\r\n\x00") {
		return "", false
	}
	out, err := exec.Command("/usr/bin/security", "find-generic-password",
		"-a", account, "-s", quotaKeychainService, "-w").Output()
	if err != nil {
		return "", false
	}
	v := strings.TrimSpace(string(out))
	if v == "" {
		return "", false
	}
	return v, true
}
