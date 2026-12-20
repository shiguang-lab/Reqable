//go:build darwin

package storage

import (
	"encoding/json"
	"os/exec"
	"strings"
)

const keychainService = "com.shiguanglab.askable.auth"

type keychainTokens struct {
	RefreshToken string `json:"refreshToken,omitempty"`
	LicenseToken string `json:"licenseToken,omitempty"`
}

func saveAuthSecretsToKeychain(account string, refreshToken, licenseToken string) bool {
	if account == "" {
		account = "default"
	}
	payload, err := json.Marshal(keychainTokens{
		RefreshToken: refreshToken,
		LicenseToken: licenseToken,
	})
	if err != nil {
		return false
	}
	cmd := exec.Command("/usr/bin/security", "add-generic-password",
		"-U", "-a", account, "-s", keychainService, "-w", string(payload))
	return cmd.Run() == nil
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
