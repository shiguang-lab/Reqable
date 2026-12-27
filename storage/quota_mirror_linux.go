//go:build linux

package storage

import (
	"os/exec"
	"strings"
)

const quotaKeychainService = "com.shiguanglab.askable.quota"

// SaveQuotaMirror stores an opaque quota/secret value via libsecret (secret-tool).
func SaveQuotaMirror(account, value string) bool {
	if !secretToolAvailable() || strings.TrimSpace(account) == "" || strings.ContainsAny(value, "\x00") {
		return false
	}
	cmd := exec.Command("secret-tool", "store", "--label=Askable Quota", "service", quotaKeychainService, "account", account)
	cmd.Stdin = strings.NewReader(value)
	return cmd.Run() == nil
}

// LoadQuotaMirror retrieves an opaque quota/secret value via libsecret (secret-tool).
func LoadQuotaMirror(account string) (string, bool) {
	if !secretToolAvailable() || strings.TrimSpace(account) == "" {
		return "", false
	}
	out, err := exec.Command("secret-tool", "lookup", "service", quotaKeychainService, "account", account).Output()
	if err != nil {
		return "", false
	}
	v := strings.TrimSpace(string(out))
	if v == "" {
		return "", false
	}
	return v, true
}
