//go:build linux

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

func secretToolAvailable() bool {
	_, err := exec.LookPath("secret-tool")
	return err == nil
}

func saveAuthSecretsToKeychain(account string, refreshToken, licenseToken string) bool {
	if !secretToolAvailable() {
		return false
	}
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
	cmd := exec.Command("secret-tool", "store", "--label=Askable Auth", "service", keychainService, "account", account)
	cmd.Stdin = strings.NewReader(string(payload))
	return cmd.Run() == nil
}

func loadAuthSecretsFromKeychain(account string) (refreshToken, licenseToken string, ok bool) {
	if !secretToolAvailable() {
		return "", "", false
	}
	if account == "" {
		account = "default"
	}
	out, err := exec.Command("secret-tool", "lookup", "service", keychainService, "account", account).Output()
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
	if !secretToolAvailable() {
		return
	}
	if account == "" {
		account = "default"
	}
	_ = exec.Command("secret-tool", "clear", "service", keychainService, "account", account).Run()
}
