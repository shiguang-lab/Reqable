//go:build windows

package procinfo

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	tcpTableOwnerPIDAll = 5
	mibTCPStateEstab    = 5
)

var (
	modIphlpapi              = windows.NewLazySystemDLL("iphlpapi.dll")
	procGetExtendedTcpTable  = modIphlpapi.NewProc("GetExtendedTcpTable")
)

type mibTCPRowOwnerPID struct {
	State      uint32
	LocalAddr  uint32
	LocalPort  uint32
	RemoteAddr uint32
	RemotePort uint32
	OwningPID  uint32
}

type mibTCP6RowOwnerPID struct {
	LocalAddr     [16]byte
	LocalScopeID  uint32
	LocalPort     uint32
	RemoteAddr    [16]byte
	RemoteScopeID uint32
	RemotePort    uint32
	State         uint32
	OwningPID     uint32
}

// NewResolver returns a Windows socket-to-process resolver backed by GetExtendedTcpTable.
func NewResolver() Resolver {
	return newPortCacheResolver(lookupPortWindows)
}

func lookupPortWindows(portStr string) Info {
	portNum, err := strconv.Atoi(portStr)
	if err != nil || portNum <= 0 || portNum > 65535 {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	targetPort := uint16(portNum)
	selfPID := uint32(os.Getpid())

	pid := findTCPPortPIDWindows(windows.AF_INET, targetPort, selfPID)
	if pid == 0 {
		pid = findTCPPortPIDWindows(windows.AF_INET6, targetPort, selfPID)
	}
	if pid == 0 {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	if pid == 4 {
		return Info{AppName: "System", AppID: "system", PID: 4}
	}

	exePath := queryProcessPathWindows(pid)
	if exePath == "" {
		return Info{AppName: "Local Process", AppID: "local", PID: int(pid)}
	}
	base := filepath.Base(exePath)
	if base == "" || base == "." {
		return Info{AppName: "Local Process", AppID: "local", AppPath: exePath, PID: int(pid)}
	}
	return Info{
		AppName: base,
		AppID:   strings.ToLower(base),
		AppPath: exePath,
		PID:     int(pid),
	}
}

func ntohsPort(raw uint32) uint16 {
	var b [2]byte
	b[0] = byte(raw)
	b[1] = byte(raw >> 8)
	return binary.BigEndian.Uint16(b[:])
}

func findTCPPortPIDWindows(family uint32, targetPort uint16, selfPID uint32) uint32 {
	var size uint32
	r0, _, _ := procGetExtendedTcpTable.Call(
		0,
		uintptr(unsafe.Pointer(&size)),
		0,
		uintptr(family),
		tcpTableOwnerPIDAll,
		0,
	)
	if r0 != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || size == 0 {
		return 0
	}

	buf := make([]byte, size)
	r1, _, _ := procGetExtendedTcpTable.Call(
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&size)),
		0,
		uintptr(family),
		tcpTableOwnerPIDAll,
		0,
	)
	if r1 != 0 || len(buf) < 4 {
		return 0
	}

	count := binary.LittleEndian.Uint32(buf[:4])
	var fallbackPID uint32

	switch family {
	case windows.AF_INET:
		rowSize := int(unsafe.Sizeof(mibTCPRowOwnerPID{}))
		for i := 0; i < int(count) && 4+(i+1)*rowSize <= len(buf); i++ {
			row := (*mibTCPRowOwnerPID)(unsafe.Pointer(&buf[4+i*rowSize]))
			if row.OwningPID == 0 || row.OwningPID == selfPID {
				continue
			}
			if ntohsPort(row.LocalPort) != targetPort {
				continue
			}
			if row.State == mibTCPStateEstab {
				return row.OwningPID
			}
			if fallbackPID == 0 {
				fallbackPID = row.OwningPID
			}
		}
	case windows.AF_INET6:
		rowSize := int(unsafe.Sizeof(mibTCP6RowOwnerPID{}))
		for i := 0; i < int(count) && 4+(i+1)*rowSize <= len(buf); i++ {
			row := (*mibTCP6RowOwnerPID)(unsafe.Pointer(&buf[4+i*rowSize]))
			if row.OwningPID == 0 || row.OwningPID == selfPID {
				continue
			}
			if ntohsPort(row.LocalPort) != targetPort {
				continue
			}
			if row.State == mibTCPStateEstab {
				return row.OwningPID
			}
			if fallbackPID == 0 {
				fallbackPID = row.OwningPID
			}
		}
	}
	return fallbackPID
}

func queryProcessPathWindows(pid uint32) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)

	buf := make([]uint16, windows.MAX_PATH*4)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(h, 0, &buf[0], &size); err != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:size])
}
