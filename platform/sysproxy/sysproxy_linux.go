//go:build linux

package sysproxy

import (
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"sync"
)

type linuxManager struct {
	mu            sync.Mutex
	hadPrev       bool
	prevMode      string
	prevHTTPHost  string
	prevHTTPPort  string
	prevHTTPSHost string
	prevHTTPSPort string
	prevSocksHost string
	prevSocksPort string
	enabledHost   string
	enabledPort   int
}

// NewManager creates a Linux system proxy manager using GNOME gsettings when available.
func NewManager() Manager {
	return &linuxManager{}
}

func gsettingsAvailable() bool {
	_, err := exec.LookPath("gsettings")
	return err == nil
}

func gsettingsGet(schema, key string) string {
	out, err := exec.Command("gsettings", "get", schema, key).Output()
	if err != nil {
		return ""
	}
	return strings.Trim(strings.TrimSpace(string(out)), "'")
}

func (m *linuxManager) Enable(host string, port int) error {
	if !gsettingsAvailable() {
		return fmt.Errorf("未检测到 gsettings，请手动设置 HTTP_PROXY=http://%s:%d", host, port)
	}
	prevMode := gsettingsGet("org.gnome.system.proxy", "mode")
	prevHTTPHost := gsettingsGet("org.gnome.system.proxy.http", "host")
	prevHTTPPort := gsettingsGet("org.gnome.system.proxy.http", "port")
	prevHTTPSHost := gsettingsGet("org.gnome.system.proxy.https", "host")
	prevHTTPSPort := gsettingsGet("org.gnome.system.proxy.https", "port")
	prevSocksHost := gsettingsGet("org.gnome.system.proxy.socks", "host")
	prevSocksPort := gsettingsGet("org.gnome.system.proxy.socks", "port")
	portStr := strconv.Itoa(port)
	cmds := [][]string{
		{"gsettings", "set", "org.gnome.system.proxy.http", "host", host},
		{"gsettings", "set", "org.gnome.system.proxy.http", "port", portStr},
		{"gsettings", "set", "org.gnome.system.proxy.https", "host", host},
		{"gsettings", "set", "org.gnome.system.proxy.https", "port", portStr},
		{"gsettings", "set", "org.gnome.system.proxy.socks", "host", host},
		{"gsettings", "set", "org.gnome.system.proxy.socks", "port", portStr},
		{"gsettings", "set", "org.gnome.system.proxy", "mode", "manual"},
	}
	for _, args := range cmds {
		if out, err := exec.Command(args[0], args[1:]...).CombinedOutput(); err != nil {
			return fmt.Errorf("gsettings failed: %v (%s)", err, strings.TrimSpace(string(out)))
		}
	}
	m.mu.Lock()
	if !m.hadPrev {
		m.prevMode = prevMode
		m.prevHTTPHost = prevHTTPHost
		m.prevHTTPPort = prevHTTPPort
		m.prevHTTPSHost = prevHTTPSHost
		m.prevHTTPSPort = prevHTTPSPort
		m.prevSocksHost = prevSocksHost
		m.prevSocksPort = prevSocksPort
		m.hadPrev = true
	}
	m.enabledHost = host
	m.enabledPort = port
	m.mu.Unlock()
	return nil
}

func (m *linuxManager) Disable() error {
	if !gsettingsAvailable() {
		return nil
	}
	m.mu.Lock()
	host := m.enabledHost
	port := m.enabledPort
	hadPrev := m.hadPrev
	prevMode := m.prevMode
	prevHTTPHost := m.prevHTTPHost
	prevHTTPPort := m.prevHTTPPort
	prevHTTPSHost := m.prevHTTPSHost
	prevHTTPSPort := m.prevHTTPSPort
	prevSocksHost := m.prevSocksHost
	prevSocksPort := m.prevSocksPort
	m.hadPrev = false
	m.enabledHost = ""
	m.enabledPort = 0
	m.mu.Unlock()
	if host == "" || port <= 0 || !m.IsEnabled(host, port) {
		return nil
	}
	if hadPrev && prevMode == "manual" {
		if prevHTTPHost != "" && prevHTTPPort != "" {
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.http", "host", prevHTTPHost).Run()
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.http", "port", prevHTTPPort).Run()
		}
		if prevHTTPSHost != "" && prevHTTPSPort != "" {
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.https", "host", prevHTTPSHost).Run()
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.https", "port", prevHTTPSPort).Run()
		}
		if prevSocksHost != "" && prevSocksPort != "" {
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.socks", "host", prevSocksHost).Run()
			_ = exec.Command("gsettings", "set", "org.gnome.system.proxy.socks", "port", prevSocksPort).Run()
		}
		return nil
	}
	if prevMode == "" || prevMode == "manual" {
		prevMode = "none"
	}
	return exec.Command("gsettings", "set", "org.gnome.system.proxy", "mode", prevMode).Run()
}

func (m *linuxManager) IsEnabled(host string, port int) bool {
	if !gsettingsAvailable() {
		return false
	}
	if gsettingsGet("org.gnome.system.proxy", "mode") != "manual" {
		return false
	}
	return gsettingsGet("org.gnome.system.proxy.http", "host") == host &&
		gsettingsGet("org.gnome.system.proxy.http", "port") == strconv.Itoa(port)
}
