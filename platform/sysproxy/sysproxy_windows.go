//go:build windows

package sysproxy

import (
	"fmt"
	"net"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

const (
	winInetSettingsKey             = `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings`
	internetOptionSettingsChanged  = 39
	internetOptionRefresh          = 37
)

var (
	wininetDLL        = syscall.NewLazyDLL("wininet.dll")
	internetSetOption = wininetDLL.NewProc("InternetSetOptionW")
)

func notifyWinInetProxyChanged() {
	_, _, _ = internetSetOption.Call(0, internetOptionSettingsChanged, 0, 0)
	_, _, _ = internetSetOption.Call(0, internetOptionRefresh, 0, 0)
}

func hiddenCmd(name string, args ...string) *exec.Cmd {
	cmd := exec.Command(name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd
}

type windowsManager struct {
	mu           sync.Mutex
	hadPrev      bool
	prevEnabled  string
	prevServer   string
	prevOverride string
	enabledHost  string
	enabledPort  int
}

// NewManager creates a Windows system proxy manager backed by HKCU Internet Settings.
func NewManager() Manager {
	return &windowsManager{}
}

func queryRegValue(name string) string {
	out, err := hiddenCmd("reg", "query", winInetSettingsKey, "/v", name).Output()
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(out), "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 3 && strings.EqualFold(fields[0], name) {
			return strings.Join(fields[2:], " ")
		}
	}
	return ""
}

func (m *windowsManager) Enable(host string, port int) error {
	addr := net.JoinHostPort(host, strconv.Itoa(port))
	prevEnabled := queryRegValue("ProxyEnable")
	prevServer := queryRegValue("ProxyServer")
	prevOverride := queryRegValue("ProxyOverride")

	cmds := [][]string{
		{"reg", "add", winInetSettingsKey, "/v", "ProxyServer", "/t", "REG_SZ", "/d", addr, "/f"},
		{"reg", "add", winInetSettingsKey, "/v", "ProxyOverride", "/t", "REG_SZ", "/d", "localhost;127.*;10.*;172.16.*;192.168.*;<local>", "/f"},
		{"reg", "add", winInetSettingsKey, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "1", "/f"},
	}
	for _, args := range cmds {
		if out, err := hiddenCmd(args[0], args[1:]...).CombinedOutput(); err != nil {
			return fmt.Errorf("windows sysproxy enable failed: %v (%s)", err, strings.TrimSpace(string(out)))
		}
	}
	notifyWinInetProxyChanged()
	m.mu.Lock()
	if !m.hadPrev {
		m.prevEnabled = prevEnabled
		m.prevServer = prevServer
		m.prevOverride = prevOverride
		m.hadPrev = true
	}
	m.enabledHost = host
	m.enabledPort = port
	m.mu.Unlock()
	return nil
}

func (m *windowsManager) Disable() error {
	m.mu.Lock()
	host := m.enabledHost
	port := m.enabledPort
	hadPrev := m.hadPrev
	prevEnabled := m.prevEnabled
	prevServer := m.prevServer
	prevOverride := m.prevOverride
	m.hadPrev = false
	m.enabledHost = ""
	m.enabledPort = 0
	m.mu.Unlock()

	if host == "" || port <= 0 || !m.IsEnabled(host, port) {
		return nil
	}
	var err error
	if hadPrev && (strings.EqualFold(prevEnabled, "0x1") || prevEnabled == "1") && prevServer != "" {
		_ = hiddenCmd("reg", "add", winInetSettingsKey, "/v", "ProxyServer", "/t", "REG_SZ", "/d", prevServer, "/f").Run()
		if prevOverride != "" {
			_ = hiddenCmd("reg", "add", winInetSettingsKey, "/v", "ProxyOverride", "/t", "REG_SZ", "/d", prevOverride, "/f").Run()
		}
		err = hiddenCmd("reg", "add", winInetSettingsKey, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "1", "/f").Run()
	} else {
		err = hiddenCmd("reg", "add", winInetSettingsKey, "/v", "ProxyEnable", "/t", "REG_DWORD", "/d", "0", "/f").Run()
	}
	notifyWinInetProxyChanged()
	return err
}

func (m *windowsManager) IsEnabled(host string, port int) bool {
	en := queryRegValue("ProxyEnable")
	if !strings.EqualFold(en, "0x1") && en != "1" {
		return false
	}
	want := net.JoinHostPort(host, strconv.Itoa(port))
	return strings.EqualFold(strings.TrimSpace(queryRegValue("ProxyServer")), want)
}
