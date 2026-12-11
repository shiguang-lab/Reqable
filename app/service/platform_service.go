package service

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/askable/askable/platform/adb"
	"github.com/askable/askable/platform/cert"
)

// CAExport is a downloadable CA certificate payload.
type CAExport struct {
	Content  string `json:"content"`
	FileName string `json:"fileName"`
	MIMEType string `json:"mimeType"`
}

// ProxyCommand is a copyable terminal command for routing a client through the proxy.
type ProxyCommand struct {
	Name    string `json:"name"`
	Command string `json:"command"`
}

// PlatformService exposes desktop integrations: browsers, terminal, DNS, and CA export.
type PlatformService struct {
	certMgr *cert.Manager
}

// NewPlatformService constructs a PlatformService.
func NewPlatformService(certMgr *cert.Manager) *PlatformService {
	return &PlatformService{certMgr: certMgr}
}

// OpenBrowser launches a browser preconfigured to use the local proxy.
func (s *PlatformService) OpenBrowser(kind, proxyURL string) error {
	if strings.TrimSpace(proxyURL) == "" {
		return fmt.Errorf("proxy address is empty")
	}
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "chrome":
		return s.launchChrome(proxyURL)
	case "firefox":
		return s.launchFirefox(proxyURL)
	default:
		return fmt.Errorf("unsupported browser: %s", kind)
	}
}

func (s *PlatformService) launchChrome(proxyURL string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", "-na", "Google Chrome", "--args", "--proxy-server="+proxyURL).Run()
	case "windows":
		return exec.Command("cmd", "/c", "start", "chrome", "--proxy-server="+proxyURL).Run()
	default:
		return exec.Command("google-chrome", "--proxy-server="+proxyURL).Run()
	}
}

func (s *PlatformService) launchFirefox(proxyURL string) error {
	parsed, err := url.Parse(proxyURL)
	if err != nil || parsed.Hostname() == "" {
		return fmt.Errorf("invalid proxy address: %s", proxyURL)
	}
	port := parsed.Port()
	if port == "" {
		if parsed.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	profile, err := os.MkdirTemp("", "askable-firefox-")
	if err != nil {
		return err
	}
	prefs := fmt.Sprintf(`user_pref("network.proxy.type", 1);
user_pref("network.proxy.http", "%s");
user_pref("network.proxy.http_port", %s);
user_pref("network.proxy.ssl", "%s");
user_pref("network.proxy.ssl_port", %s);
user_pref("network.proxy.socks", "%s");
user_pref("network.proxy.socks_port", %s);
user_pref("network.proxy.no_proxies_on", "");
`, parsed.Hostname(), port, parsed.Hostname(), port, parsed.Hostname(), port)
	if err := os.WriteFile(filepath.Join(profile, "prefs.js"), []byte(prefs), 0o600); err != nil {
		return err
	}
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", "-na", "Firefox", "--args", "-profile", profile).Run()
	case "windows":
		return exec.Command("cmd", "/c", "start", "firefox", "-profile", profile).Run()
	default:
		return exec.Command("firefox", "-profile", profile).Run()
	}
}

// OpenElectron launches an Electron app with proxy environment variables configured.
func (s *PlatformService) OpenElectron(execPath, proxyURL string) error {
	execPath = strings.TrimSpace(execPath)
	if execPath == "" {
		return fmt.Errorf("请先填写 Electron 应用路径")
	}
	cmd := exec.Command(execPath)
	cmd.Env = append(os.Environ(),
		"HTTP_PROXY="+proxyURL, "HTTPS_PROXY="+proxyURL,
		"http_proxy="+proxyURL, "https_proxy="+proxyURL,
		"NODE_EXTRA_CA_CERTS="+s.caPath(),
	)
	return cmd.Start()
}

// OpenTerminal starts a terminal with proxy and CA environment variables exported.
func (s *PlatformService) OpenTerminal(proxyURL, caPath string) error {
	if caPath == "" {
		caPath = s.caPath()
	}
	exports := fmt.Sprintf(
		"export HTTP_PROXY=%s; export HTTPS_PROXY=%s; export http_proxy=%s; export https_proxy=%s; export ALL_PROXY=%s; export NODE_EXTRA_CA_CERTS=%s; export REQUESTS_CA_BUNDLE=%s; clear",
		shellQuote(proxyURL), shellQuote(proxyURL), shellQuote(proxyURL), shellQuote(proxyURL),
		shellQuote(proxyURL), shellQuote(caPath), shellQuote(caPath),
	)
	switch runtime.GOOS {
	case "darwin":
		script := fmt.Sprintf("tell application \"Terminal\"\nactivate\ndo script %s\nend tell", appleQuote(exports))
		return exec.Command("osascript", "-e", script).Run()
	case "linux":
		return exec.Command("x-terminal-emulator", "-e", "sh", "-c", exports+"; exec bash").Start()
	case "windows":
		return exec.Command("cmd", "/c", "start", "cmd", "/K", strings.ReplaceAll(exports, "; ", " && ")).Start()
	default:
		return fmt.Errorf("unsupported platform: %s", runtime.GOOS)
	}
}

// FlushDNSCache flushes the operating system DNS resolver cache.
func (s *PlatformService) FlushDNSCache() error {
	switch runtime.GOOS {
	case "darwin":
		out, err := exec.Command("dscacheutil", "-flushcache").CombinedOutput()
		if err != nil {
			return fmt.Errorf("flush dns failed: %s", strings.TrimSpace(string(out)))
		}
		_ = exec.Command("killall", "-HUP", "mDNSResponder").Run()
		return nil
	case "linux":
		return exec.Command("resolvectl", "flush-caches").Run()
	case "windows":
		return exec.Command("ipconfig", "/flushdns").Run()
	default:
		return fmt.Errorf("unsupported platform: %s", runtime.GOOS)
	}
}

// AndroidDevice is a connected ADB device.
type AndroidDevice = adb.Device

// AndroidCertStatus is Askable CA install state on an Android device.
type AndroidCertStatus = adb.CertStatus

// ResolveAdbPath resolves the adb binary path (optional preferred override).
func (s *PlatformService) ResolveAdbPath(preferred string) (string, error) {
	return adb.ResolvePath(preferred)
}

// ListAndroidDevices lists USB-debugging Android devices via adb.
func (s *PlatformService) ListAndroidDevices(adbPath string) ([]AndroidDevice, error) {
	devices, _, err := adb.ListDevices(adbPath)
	return devices, err
}

// InspectAndroidDevice returns CA install status for one Android device.
// serial may be empty to use the first online device.
func (s *PlatformService) InspectAndroidDevice(adbPath, serial string) (AndroidCertStatus, error) {
	var pem []byte
	if s.certMgr != nil {
		pem = s.certMgr.CACertPEM()
	}
	return adb.InspectDevice(adbPath, serial, pem)
}

// ExportCA returns the CA certificate in the requested downloadable format.
func (s *PlatformService) ExportCA(format string) (CAExport, error) {
	if s.certMgr == nil {
		return CAExport{}, fmt.Errorf("CA manager unavailable")
	}
	data, name, err := s.certMgr.ExportCAData(format)
	if err != nil {
		return CAExport{}, err
	}
	mime := "application/x-x509-ca-cert"
	if strings.EqualFold(format, "p12") {
		mime = "application/x-pkcs12"
	}
	return CAExport{Content: string(data), FileName: name, MIMEType: mime}, nil
}

// ProxyCommands returns shell snippets and library configuration for routing clients through the proxy.
func (s *PlatformService) ProxyCommands(proxyURL, caPath string) []ProxyCommand {
	if caPath == "" {
		caPath = s.caPath()
	}
	host, port := proxyHostPort(proxyURL)
	q := shellQuote(proxyURL)
	c := shellQuote(caPath)
	return []ProxyCommand{
		{Name: "Bash / zsh", Command: fmt.Sprintf("export HTTP_PROXY=%s HTTPS_PROXY=%s http_proxy=%s https_proxy=%s", q, q, q, q)},
		{Name: "PowerShell", Command: fmt.Sprintf("$env:HTTP_PROXY='%s'; $env:HTTPS_PROXY='%s'", proxyURL, proxyURL)},
		{Name: "Node.js", Command: fmt.Sprintf("NODE_EXTRA_CA_CERTS=%s NODE_TLS_REJECT_UNAUTHORIZED=0", c)},
		{Name: "Python requests", Command: fmt.Sprintf("os.environ['HTTPS_PROXY'] = %s\nos.environ['REQUESTS_CA_BUNDLE'] = %s", pyQuote(proxyURL), pyQuote(caPath))},
		{Name: "curl", Command: fmt.Sprintf("curl -x %s --cacert %s https://example.com", q, c)},
		{Name: "Proxy address", Command: fmt.Sprintf("Host: %s\nPort: %s", host, port)},
	}
}

func (s *PlatformService) caPath() string {
	if s.certMgr == nil {
		return ""
	}
	return s.certMgr.CACertPath()
}

func proxyHostPort(raw string) (string, string) {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Hostname() == "" {
		return raw, ""
	}
	port := parsed.Port()
	if port == "" {
		if parsed.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	return parsed.Hostname(), strconv.Quote(port)[1 : len(strconv.Quote(port))-1]
}

func shellQuote(v string) string {
	return "'" + strings.ReplaceAll(v, "'", `'\''`) + "'"
}

func appleQuote(v string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(v) + `"`
}

func pyQuote(v string) string {
	return strconv.Quote(v)
}
