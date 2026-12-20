//go:build linux

package procinfo

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// NewResolver returns a Linux socket-to-process resolver backed by /proc.
func NewResolver() Resolver {
	return newPortCacheResolver(lookupPortLinux)
}

func lookupPortLinux(portStr string) Info {
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum <= 0 || portNum > 65535 {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	inodes := make(map[string]struct{})
	for _, procNet := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
		if data, readErr := os.ReadFile(procNet); readErr == nil {
			for _, inode := range parseProcNetTCPInodes(string(data), uint16(portNum)) {
				inodes[inode] = struct{}{}
			}
		}
	}
	if len(inodes) == 0 {
		return Info{AppName: "Local Process", AppID: "local"}
	}

	pid := findPIDBySocketInodes(inodes, os.Getpid())
	if pid <= 0 {
		return Info{AppName: "Local Process", AppID: "local"}
	}

	exePath, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", pid))
	exePath = strings.TrimSuffix(exePath, " (deleted)")
	name := ""
	if exePath != "" {
		name = filepath.Base(exePath)
	}
	if name == "" || name == "." {
		if comm, commErr := os.ReadFile(fmt.Sprintf("/proc/%d/comm", pid)); commErr == nil {
			name = strings.TrimSpace(string(comm))
		}
	}
	if name == "" {
		return Info{AppName: "Local Process", AppID: "local", AppPath: exePath, PID: pid}
	}
	return Info{
		AppName: name,
		AppID:   strings.ToLower(name),
		AppPath: exePath,
		PID:     pid,
	}
}

func parseProcNetTCPInodes(content string, targetPort uint16) []string {
	var inodes []string
	for _, line := range strings.Split(content, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 10 || fields[0] == "sl" {
			continue
		}
		// Skip LISTEN (0A) sockets.
		if fields[3] == "0A" {
			continue
		}
		_, portHex, ok := strings.Cut(fields[1], ":")
		if !ok {
			continue
		}
		p, err := strconv.ParseUint(portHex, 16, 16)
		if err != nil || uint16(p) != targetPort {
			continue
		}
		inode := strings.TrimSpace(fields[9])
		if inode != "" && inode != "0" {
			inodes = append(inodes, inode)
		}
	}
	return inodes
}

func findPIDBySocketInodes(inodes map[string]struct{}, selfPID int) int {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return 0
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(entry.Name())
		if err != nil || pid <= 0 || pid == selfPID {
			continue
		}
		fdDir := fmt.Sprintf("/proc/%d/fd", pid)
		fds, err := os.ReadDir(fdDir)
		if err != nil {
			continue
		}
		for _, fd := range fds {
			target, err := os.Readlink(filepath.Join(fdDir, fd.Name()))
			if err != nil || !strings.HasPrefix(target, "socket:[") || !strings.HasSuffix(target, "]") {
				continue
			}
			inode := target[len("socket:[") : len(target)-1]
			if _, ok := inodes[inode]; ok {
				return pid
			}
		}
	}
	return 0
}
