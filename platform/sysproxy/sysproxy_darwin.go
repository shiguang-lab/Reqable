//go:build darwin

package sysproxy

import (
	"fmt"
	"os/exec"
	"strconv"
	"strings"
)

type darwinManager struct{}

// NewManager creates a macOS system proxy manager backed by networksetup.
func NewManager() Manager {
	return &darwinManager{}
}

func listActiveServices() ([]string, error) {
	out, err := exec.Command("networksetup", "-listallnetworkservices").Output()
	if err != nil {
		return nil, err
	}
	var services []string
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "An asterisk") || strings.HasPrefix(line, "*") {
			continue
		}
		services = append(services, line)
	}
	return services, nil
}

func (m *darwinManager) Enable(host string, port int) error {
	services, err := listActiveServices()
	if err != nil {
		return err
	}
	portStr := strconv.Itoa(port)
	var firstErr error
	anyOK := false
	for _, svc := range services {
		svcOK := true
		for _, sub := range [][]string{
			{"-setwebproxy", svc, host, portStr},
			{"-setwebproxystate", svc, "on"},
			{"-setsecurewebproxy", svc, host, portStr},
			{"-setsecurewebproxystate", svc, "on"},
			{"-setsocksfirewallproxy", svc, host, portStr},
			{"-setsocksfirewallproxystate", svc, "on"},
		} {
			if out, err := exec.Command("networksetup", sub...).CombinedOutput(); err != nil {
				svcOK = false
				if firstErr == nil {
					firstErr = fmt.Errorf("networksetup %v: %v (%s)", sub, err, string(out))
				}
			}
		}
		if svcOK {
			anyOK = true
		}
	}
	if anyOK {
		return nil
	}
	return firstErr
}

func (m *darwinManager) Disable() error {
	services, err := listActiveServices()
	if err != nil {
		return err
	}
	var firstErr error
	for _, svc := range services {
		for _, sub := range [][]string{
			{"-setwebproxystate", svc, "off"},
			{"-setsecurewebproxystate", svc, "off"},
			{"-setsocksfirewallproxystate", svc, "off"},
		} {
			if out, err := exec.Command("networksetup", sub...).CombinedOutput(); err != nil && firstErr == nil {
				firstErr = fmt.Errorf("networksetup %v: %v (%s)", sub, err, string(out))
			}
		}
	}
	return firstErr
}

func (m *darwinManager) IsEnabled(host string, port int) bool {
	services, err := listActiveServices()
	if err != nil {
		return false
	}
	portStr := strconv.Itoa(port)
	for _, svc := range services {
		out, err := exec.Command("networksetup", "-getwebproxy", svc).Output()
		if err != nil {
			continue
		}
		text := string(out)
		if strings.Contains(text, "Enabled: Yes") &&
			strings.Contains(text, "Server: "+host) &&
			strings.Contains(text, "Port: "+portStr) {
			return true
		}
	}
	return false
}
