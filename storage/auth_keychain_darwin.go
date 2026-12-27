//go:build darwin

package storage

import (
	"bytes"
	"encoding/json"
	"os/exec"
	"strings"
)

const keychainService = "com.shiguanglab.askable.auth"

type keychainTokens struct {
	RefreshToken string `json:"refreshToken,omitempty"`
	LicenseToken string `json:"licenseToken,omitempty"`
}

func quoteSecurityArg(s string) string {
	return `"` + strings.ReplaceAll(strings.ReplaceAll(s, `\`, `\\`), `"`, `\"`) + `"`
}

func saveAuthSecretsToKeychain(account string, refreshToken, licenseToken string) bool {
	if account == "" {
		account = "default"
	}
	if strings.ContainsAny(account, "\r\n\x00") {
		return false
	}
	payload, err := json.Marshal(keychainTokens{
		RefreshToken: refreshToken,
		LicenseToken: licenseToken,
	})
	if err != nil {
		return false
	}
	// Pass the secret over stdin via `security -i` so tokens never appear in process argv (`ps`).
	cmdLine := "add-generic-password -U -a " + quoteSecurityArg(account) +
		" -s " + quoteSecurityArg(keychainService) +
		" -w " + quoteSecurityArg(string(payload)) + "\n"
	cmd := exec.Command("/usr/bin/security", "-i")
	cmd.Stdin = strings.NewReader(cmdLine)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	return cmd.Run() == nil && !strings.Contains(stderr.String(), "Error:")
}

func loadAuthSecretsFromKeychain(account string) (refreshToken, licenseToken string, ok bool) {
	if account == "" {
		account = "default"
	}
	out, err := exec.Command("/usr/bin/security", "find-generic-password",
		"-a", account, "-s", keychainService, "-w").Output()
	if err != nil {
		return "", "", false
	}
	var tok keychainTokens
	if err := json.Unmarshal([]byte(strings.TrimSpace(string(out))), &tok); err != nil {
		return "", "", false
	}
	return tok.RefreshToken, tok.LicenseToken, true
}

func clearAuthSecretsFromKeychain(account string) {
	if account == "" {
		account = "default"
	}
	_ = exec.Command("/usr/bin/security", "delete-generic-password",
		"-a", account, "-s", keychainService).Run()
}
