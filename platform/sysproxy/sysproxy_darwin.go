//go:build darwin

package sysproxy

import (
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"sync"
)

type darwinManager struct {
	mu          sync.Mutex
	enabledHost string
	enabledPort string
}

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

var defaultBypassDomains = []string{
	"127.0.0.1",
	"localhost",
	"::1",
	"*.local",
	"169.254/16",
}

func mergeBypassDomains(existing []string) []string {
	seen := make(map[string]struct{}, len(existing)+len(defaultBypassDomains))
	out := make([]string, 0, len(existing)+len(defaultBypassDomains))
	for _, d := range append(append([]string(nil), defaultBypassDomains...), existing...) {
		trimmed := strings.TrimSpace(d)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(trimmed)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func getBypassDomains(svc string) []string {
	out, err := exec.Command("networksetup", "-getproxybypassdomains", svc).Output()
	if err != nil {
		return nil
	}
	var domains []string
	for _, line := range strings.Split(string(out), "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "There aren't any bypass domains") {
			continue
		}
		domains = append(domains, trimmed)
	}
	return domains
}

func hasAllDefaultBypassDomains(existing []string) bool {
	if len(existing) == 0 {
		return false
	}
	have := make(map[string]struct{}, len(existing))
	for _, d := range existing {
		if k := strings.ToLower(strings.TrimSpace(d)); k != "" {
			have[k] = struct{}{}
		}
	}
	for _, req := range defaultBypassDomains {
		if _, ok := have[strings.ToLower(req)]; !ok {
			return false
		}
	}
	return true
}

func parseNetworksetupProxyFields(text string) (enabled bool, server string, port string, parsed bool) {
	for _, line := range strings.Split(text, "\n") {
		k, v, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key := strings.ToLower(strings.TrimSpace(k))
		val := strings.TrimSpace(v)
		switch key {
		case "enabled":
			enabled = strings.EqualFold(val, "yes")
			parsed = true
		case "server":
			server = val
		case "port":
			port = val
		}
	}
	return enabled, server, port, parsed
}

func isServiceProxyMatching(svc, getFlag, wantHost, wantPort string) bool {
	out, err := exec.Command("networksetup", getFlag, svc).Output()
	if err != nil {
		return false
	}
	enabled, server, port, parsed := parseNetworksetupProxyFields(string(out))
	return parsed && enabled && strings.EqualFold(server, wantHost) && port == wantPort
}

func isServiceProxyDisabled(svc, getFlag string) bool {
	out, err := exec.Command("networksetup", getFlag, svc).Output()
	if err != nil {
		return false
	}
	enabled, _, _, parsed := parseNetworksetupProxyFields(string(out))
	return parsed && !enabled
}

type proxyProtoSpec struct {
	getFlag   string
	setFlag   string
	stateFlag string
}

var darwinProxySpecs = []proxyProtoSpec{
	{getFlag: "-getwebproxy", setFlag: "-setwebproxy", stateFlag: "-setwebproxystate"},
	{getFlag: "-getsecurewebproxy", setFlag: "-setsecurewebproxy", stateFlag: "-setsecurewebproxystate"},
	{getFlag: "-getsocksfirewallproxy", setFlag: "-setsocksfirewallproxy", stateFlag: "-setsocksfirewallproxystate"},
}

func (m *darwinManager) Enable(host string, port int) error {
	services, err := listActiveServices()
	if err != nil {
		return err
	}
	portStr := strconv.Itoa(port)
	var mu sync.Mutex
	var firstErr error
	anyOK := false

	var wg sync.WaitGroup
	for _, svc := range services {
		svc := svc
		wg.Add(1)
		go func() {
			defer wg.Done()
			svcOK := true
			var cmds [][]string
			for _, spec := range darwinProxySpecs {
				if isServiceProxyMatching(svc, spec.getFlag, host, portStr) {
					continue
				}
				cmds = append(cmds,
					[]string{spec.setFlag, svc, host, portStr},
					[]string{spec.stateFlag, svc, "on"},
				)
			}
			existingBypass := getBypassDomains(svc)
			if !hasAllDefaultBypassDomains(existingBypass) {
				cmds = append(cmds, append([]string{"-setproxybypassdomains", svc}, mergeBypassDomains(existingBypass)...))
			}
			for _, sub := range cmds {
				if out, err := exec.Command("networksetup", sub...).CombinedOutput(); err != nil {
					svcOK = false
					mu.Lock()
					if firstErr == nil {
						firstErr = fmt.Errorf("networksetup %v: %v (%s)", sub, err, string(out))
					}
					mu.Unlock()
				}
			}
			if svcOK {
				mu.Lock()
				anyOK = true
				mu.Unlock()
			}
		}()
	}
	wg.Wait()

	if anyOK {
		m.mu.Lock()
		m.enabledHost = host
		m.enabledPort = portStr
		m.mu.Unlock()
		return nil
	}
	return firstErr
}

func (m *darwinManager) Disable() error {
	m.mu.Lock()
	host := m.enabledHost
	portStr := m.enabledPort
	m.enabledHost = ""
	m.enabledPort = ""
	m.mu.Unlock()

	services, err := listActiveServices()
	if err != nil {
		return err
	}
	var mu sync.Mutex
	var firstErr error
	var wg sync.WaitGroup
	for _, svc := range services {
		svc := svc
		wg.Add(1)
		go func() {
			defer wg.Done()
			for _, spec := range darwinProxySpecs {
				if isServiceProxyDisabled(svc, spec.getFlag) {
					continue
				}
				if host != "" && portStr != "" && !isServiceProxyMatching(svc, spec.getFlag, host, portStr) {
					continue
				}
				sub := []string{spec.stateFlag, svc, "off"}
				if out, err := exec.Command("networksetup", sub...).CombinedOutput(); err != nil {
					mu.Lock()
					if firstErr == nil {
						firstErr = fmt.Errorf("networksetup %v: %v (%s)", sub, err, string(out))
					}
					mu.Unlock()
				}
			}
		}()
	}
	wg.Wait()
	return firstErr
}

func (m *darwinManager) IsEnabled(host string, port int) bool {
	services, err := listActiveServices()
	if err != nil {
		return false
	}
	portStr := strconv.Itoa(port)
	for _, svc := range services {
		if isServiceProxyMatching(svc, "-getwebproxy", host, portStr) {
			return true
		}
	}
	return false
}
