//go:build windows

package storage

import (
	"encoding/json"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

const authCredTargetPrefix = "com.shiguanglab.askable.auth/"

var procCredDelete = modAdvapi32.NewProc("CredDeleteW")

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
	return writeWindowsCredential(authCredTargetPrefix+account, account, string(payload))
}

func loadAuthSecretsFromKeychain(account string) (refreshToken, licenseToken string, ok bool) {
	if account == "" {
		account = "default"
	}
	raw, found := readWindowsCredential(authCredTargetPrefix + account)
	if !found {
		return "", "", false
	}
	var tok keychainTokens
	if err := json.Unmarshal([]byte(strings.TrimSpace(raw)), &tok); err != nil {
		return "", "", false
	}
	return tok.RefreshToken, tok.LicenseToken, true
}

func clearAuthSecretsFromKeychain(account string) {
	if account == "" {
		account = "default"
	}
	targetPtr, err := syscall.UTF16PtrFromString(authCredTargetPrefix + account)
	if err != nil {
		return
	}
	_, _, _ = procCredDelete.Call(uintptr(unsafe.Pointer(targetPtr)), credTypeGeneric, 0)
	runtime.KeepAlive(targetPtr)
}
