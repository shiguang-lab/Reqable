package entitlement

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
)

const deviceSalt = "askable-device-v1:"

var (
	cachedDeviceID string
	deviceOnce     sync.Once
)

// DeviceID returns a stable, salted SHA-256 hardware fingerprint for the local machine.
func DeviceID() string {
	deviceOnce.Do(func() {
		raw := readHardwareID()
		if raw == "" {
			host, _ := os.Hostname()
			raw = runtime.GOOS + ":" + runtime.GOARCH + ":" + host
		}
		sum := sha256.Sum256([]byte(deviceSalt + raw))
		cachedDeviceID = hex.EncodeToString(sum[:])
	})
	return cachedDeviceID
}

func readHardwareID() string {
	switch runtime.GOOS {
	case "darwin":
		out, err := exec.Command("ioreg", "-rd1", "-c", "IOPlatformExpertDevice").Output()
		if err == nil {
			for _, line := range strings.Split(string(out), "\n") {
				if strings.Contains(line, "IOPlatformUUID") {
					parts := strings.Split(line, "=")
					if len(parts) == 2 {
						id := strings.Trim(strings.TrimSpace(parts[1]), "\"")
						if id != "" {
							return id
						}
					}
				}
			}
		}
	case "linux":
		for _, p := range []string{"/etc/machine-id", "/var/lib/dbus/machine-id"} {
			if data, err := os.ReadFile(p); err == nil {
				if id := strings.TrimSpace(string(data)); id != "" {
					return id
				}
			}
		}
	case "windows":
		out, err := exec.Command("reg", "query", `HKLM\SOFTWARE\Microsoft\Cryptography`, "/v", "MachineGuid").Output()
		if err == nil {
			for _, line := range strings.Split(string(out), "\n") {
				if strings.Contains(line, "MachineGuid") {
					fields := strings.Fields(line)
					if len(fields) > 0 {
						return fields[len(fields)-1]
					}
				}
			}
		}
	}
	return ""
}
