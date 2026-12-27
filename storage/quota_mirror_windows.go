//go:build windows

package storage

import (
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

const (
	credTypeGeneric         = 1
	credPersistLocalMachine = 2
	credMaxBlobSize         = 2560
	quotaCredTargetPrefix   = "com.shiguanglab.askable.quota/"
)

var (
	modAdvapi32   = syscall.NewLazyDLL("advapi32.dll")
	procCredWrite = modAdvapi32.NewProc("CredWriteW")
	procCredRead  = modAdvapi32.NewProc("CredReadW")
	procCredFree  = modAdvapi32.NewProc("CredFree")
)

// winCredential matches Win32 CREDENTIALW layout on 32-bit and 64-bit Windows.
type winCredential struct {
	Flags              uint32
	Type               uint32
	TargetName         *uint16
	Comment            *uint16
	LastWritten        syscall.Filetime
	CredentialBlobSize uint32
	CredentialBlob     *byte
	Persist            uint32
	AttributeCount     uint32
	Attributes         uintptr
	TargetAlias        *uint16
	UserName           *uint16
}

func writeWindowsCredential(target, user, value string) bool {
	if strings.TrimSpace(target) == "" || strings.ContainsAny(target, "\r\n\x00") ||
		strings.ContainsAny(user, "\r\n\x00") || len(value) == 0 || len(value) > credMaxBlobSize {
		return false
	}
	targetPtr, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return false
	}
	userPtr, err := syscall.UTF16PtrFromString(user)
	if err != nil {
		return false
	}
	blob := []byte(value)
	cred := winCredential{
		Type:               credTypeGeneric,
		TargetName:         targetPtr,
		CredentialBlobSize: uint32(len(blob)),
		CredentialBlob:     &blob[0],
		Persist:            credPersistLocalMachine,
		UserName:           userPtr,
	}
	r1, _, _ := procCredWrite.Call(uintptr(unsafe.Pointer(&cred)), 0)
	runtime.KeepAlive(blob)
	runtime.KeepAlive(targetPtr)
	runtime.KeepAlive(userPtr)
	return r1 != 0
}

func readWindowsCredential(target string) (string, bool) {
	if strings.TrimSpace(target) == "" || strings.ContainsAny(target, "\r\n\x00") {
		return "", false
	}
	targetPtr, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return "", false
	}
	var credPtr *winCredential
	r1, _, _ := procCredRead.Call(
		uintptr(unsafe.Pointer(targetPtr)),
		credTypeGeneric,
		0,
		uintptr(unsafe.Pointer(&credPtr)),
	)
	runtime.KeepAlive(targetPtr)
	if r1 == 0 || credPtr == nil {
		return "", false
	}
	defer procCredFree.Call(uintptr(unsafe.Pointer(credPtr)))
	if credPtr.CredentialBlob == nil || credPtr.CredentialBlobSize == 0 || credPtr.CredentialBlobSize > credMaxBlobSize {
		return "", false
	}
	out := make([]byte, credPtr.CredentialBlobSize)
	copy(out, unsafe.Slice(credPtr.CredentialBlob, credPtr.CredentialBlobSize))
	v := strings.TrimSpace(string(out))
	if v == "" {
		return "", false
	}
	return v, true
}

// SaveQuotaMirror stores an opaque quota/secret value in Windows Credential Manager.
func SaveQuotaMirror(account, value string) bool {
	if strings.TrimSpace(account) == "" || strings.ContainsAny(account, "\r\n\x00") {
		return false
	}
	return writeWindowsCredential(quotaCredTargetPrefix+account, account, value)
}

// LoadQuotaMirror retrieves an opaque quota/secret value from Windows Credential Manager.
func LoadQuotaMirror(account string) (string, bool) {
	if strings.TrimSpace(account) == "" || strings.ContainsAny(account, "\r\n\x00") {
		return "", false
	}
	return readWindowsCredential(quotaCredTargetPrefix + account)
}
