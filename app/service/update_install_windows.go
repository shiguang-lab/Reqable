//go:build windows

package service

import (
	"os/exec"
	"syscall"
)

func startDetached(name string, args []string) error {
	cmd := exec.Command("cmd.exe", append([]string{"/C", name}, args...)...)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: syscall.CREATE_NEW_PROCESS_GROUP, HideWindow: true}
	return cmd.Start()
}
