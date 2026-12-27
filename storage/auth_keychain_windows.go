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

func deleteWindowsCredential(target string) {
	targetPtr, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return
	}
	_, _, _ = procCredDelete.Call(uintptr(unsafe.Pointer(targetPtr)), credTypeGeneric, 0)
	runtime.KeepAlive(targetPtr)
}

// saveAuthSecretsToKeychain stores refresh and license tokens in separate Credential Manager
// entries so each gets the full Win32 2560-byte CRED_MAX_CREDENTIAL_BLOB_SIZE budget.
func saveAuthSecretsToKeychain(account string, refreshToken, licenseToken string) bool {
	if account == "" {
		account = "default"
	}
	base := authCredTargetPrefix + account
	ok := true
	if strings.TrimSpace(refreshToken) != "" {
		ok = writeWindowsCredential(base+"/refresh", account, refreshToken) && ok
	} else {
		deleteWindowsCredential(base + "/refresh")
	}
	if strings.TrimSpace(licenseToken) != "" {
		ok = writeWindowsCredential(base+"/license", account, licenseToken) && ok
	} else {
		deleteWindowsCredential(base + "/license")
	}
	// Clean up any legacy combined entry once split entries are written cleanly.
	if ok {
		deleteWindowsCredential(base)
	}
	return ok
}

func loadAuthSecretsFromKeychain(account string) (refreshToken, licenseToken string, ok bool) {
	if account == "" {
		account = "default"
	}
	base := authCredTargetPrefix + account
	rt, hasRT := readWindowsCredential(base + "/refresh")
	lt, hasLT := readWindowsCredential(base + "/license")
	if hasRT || hasLT {
		return rt, lt, true
	}
	// Fallback: read legacy combined JSON entry created by older versions.
	raw, found := readWindowsCredential(base)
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
	base := authCredTargetPrefix + account
	deleteWindowsCredential(base + "/refresh")
	deleteWindowsCredential(base + "/license")
	deleteWindowsCredential(base)
}
