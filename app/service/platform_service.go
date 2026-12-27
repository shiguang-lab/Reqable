package service

import (
	"encoding/base64"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/platform/adb"
	"github.com/askable/askable/platform/cert"
)

// CAExport is a downloadable CA certificate payload.
type CAExport struct {
	Content  string `json:"content"`
	FileName string `json:"fileName"`
	MIMEType string `json:"mimeType"`
	IsBase64 bool   `json:"isBase64,omitempty"`
}

// ProxyCommand is a copyable terminal command for routing a client through the proxy.
type ProxyCommand struct {
	Name    string `json:"name"`
	Command string `json:"command"`
}

// PlatformService exposes desktop integrations: browsers, terminal, DNS, and CA export.
type PlatformService struct {
	certMgr     *cert.Manager
	entitlement *entitlement.Manager
	cloud       *CloudService
}

// NewPlatformService constructs a PlatformService.
func NewPlatformService(certMgr *cert.Manager) *PlatformService {
	return &PlatformService{certMgr: certMgr}
}

// SetEntitlement attaches the entitlement manager for ADB and window quota checks.
func (s *PlatformService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// SetCloud attaches the release-feed client used by update checks.
func (s *PlatformService) SetCloud(cloud *CloudService) {
	s.cloud = cloud
}

// OpenInVSCode writes content to a temp file and opens it with VS Code / Cursor / default editor.
func (s *PlatformService) OpenInVSCode(content string, fileName string) (string, error) {
	fileName = strings.TrimSpace(fileName)
	if fileName == "" {
		fileName = "script.py"
	}
	fileName = filepath.Base(fileName)
	dir := filepath.Join(os.TempDir(), "askable-editor")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	path := filepath.Join(dir, fileName)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return "", err
	}
	if err := openWithCodeEditor(path); err != nil {
		return path, err
	}
	return path, nil
}

func openWithCodeEditor(path string) error {
	candidates := [][]string{
		{"code", path},
		{"code-insiders", path},
		{"cursor", path},
	}
	for _, c := range candidates {
		if p, err := exec.LookPath(c[0]); err == nil && p != "" {
			cmd := exec.Command(p, c[1:]...)
			if err := cmd.Start(); err == nil {
				_ = cmd.Process.Release()
				return nil
			}
		}
	}
	switch runtime.GOOS {
	case "darwin":
		for _, app := range []string{"Visual Studio Code", "Cursor", "Visual Studio Code - Insiders"} {
			cmd := exec.Command("open", "-a", app, path)
			if err := cmd.Start(); err == nil {
				_ = cmd.Process.Release()
				return nil
			}
		}
		return exec.Command("open", path).Run()
	case "windows":
		cmd := exec.Command("cmd", "/c", "start", "", path)
		return cmd.Start()
	default:
		if p, err := exec.LookPath("xdg-open"); err == nil {
			return exec.Command(p, path).Start()
		}
		return fmt.Errorf("未找到 VS Code / Cursor，已写入: %s", path)
	}
}

// RevealInFinder opens the system file manager and selects the given path.
// Unsupported on Linux (matches official Reqable).
func (s *PlatformService) RevealInFinder(path string) error {
	path = strings.TrimSpace(path)
	if path == "" {
		return fmt.Errorf("应用路径不可用")
	}
	if _, err := os.Stat(path); err != nil {
		return fmt.Errorf("应用路径不存在: %s", path)
	}
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", "-R", path).Run()
	case "windows":
		return exec.Command("explorer", "/select,", filepath.Clean(path)).Run()
	default:
		return fmt.Errorf("此功能暂不支持当前平台")
	}
}

// OpenRecordWindow opens a native secondary window showing the traffic record detail.
func (s *PlatformService) OpenRecordWindow(id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return fmt.Errorf("record id is empty")
	}
	app := applicationGet()
	if app == nil {
		return fmt.Errorf("application not ready")
	}
	name := "record-" + id
	if win, ok := app.Window.GetByName(name); ok {
		win.Focus()
		return nil
	}
	if s.entitlement != nil {
		if err := s.entitlement.CheckQuota(entitlement.QuotaWindowMaxOpen, countSecondaryWindows(app)+1); err != nil {
			return err
		}
	}
	_ = app.Window.NewWithOptions(webviewWindowOptionsForRecord(id, name))
	return nil
}

// OpenQrWindow opens a native secondary window for URL QR generation (official「二维码」).
func (s *PlatformService) OpenQrWindow(rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return fmt.Errorf("url is empty")
	}
	app := applicationGet()
	if app == nil {
		return fmt.Errorf("application not ready")
	}
	name := "qrcode"
	if win, ok := app.Window.GetByName(name); ok {
		win.SetURL(qrWindowURL(rawURL))
		win.Focus()
		return nil
	}
	_ = app.Window.NewWithOptions(webviewWindowOptionsForQr(rawURL, name))
	return nil
}

// OpenToolWindow opens an independent native window for a specific toolbox utility.
func (s *PlatformService) OpenToolWindow(toolID string) error {
	toolID = strings.TrimSpace(toolID)
	if toolID == "" {
		toolID = "base64"
	}
	app := applicationGet()
	if app == nil {
		return fmt.Errorf("application not ready")
	}
	name := toolWindowName(toolID)
	if win, ok := app.Window.GetByName(name); ok {
		win.Focus()
		return nil
	}
	if s.entitlement != nil {
		if err := s.entitlement.CheckQuota(entitlement.QuotaWindowMaxOpen, countSecondaryWindows(app)+1); err != nil {
			return err
		}
	}
	_ = app.Window.NewWithOptions(webviewWindowOptionsForTool(toolID, name))
	return nil
}

// OpenSettingsWindow opens or focuses the independent native Settings window.
func (s *PlatformService) OpenSettingsWindow() error {
	app := applicationGet()
	if app == nil {
		return fmt.Errorf("application not ready")
	}
	const name = "settings-window"
	if win, ok := app.Window.GetByName(name); ok {
		win.Focus()
		return nil
	}
	_ = app.Window.NewWithOptions(webviewWindowOptionsForSettings(name))
	return nil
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
user_pref("network.proxy.http", %q);
user_pref("network.proxy.http_port", %s);
user_pref("network.proxy.ssl", %q);
user_pref("network.proxy.ssl_port", %s);
user_pref("network.proxy.socks", %q);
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
		cmd := exec.Command("cmd", "/c", "start", "cmd.exe")
		cmd.Env = append(os.Environ(),
			"HTTP_PROXY="+proxyURL, "HTTPS_PROXY="+proxyURL,
			"http_proxy="+proxyURL, "https_proxy="+proxyURL,
			"ALL_PROXY="+proxyURL,
			"NODE_EXTRA_CA_CERTS="+caPath,
			"REQUESTS_CA_BUNDLE="+caPath,
		)
		return cmd.Start()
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

// AndroidUserCertInstall is the result of pushing a user CA onto a device.
type AndroidUserCertInstall = adb.InstallResult

// InstallAndroidUserCert pushes the Askable CA and opens the cert installer.
// It does not configure a device HTTP proxy.
func (s *PlatformService) InstallAndroidUserCert(adbPath, serial string, proxyPort int) (AndroidUserCertInstall, error) {
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureAdbAutoInstall); err != nil {
			return AndroidUserCertInstall{}, err
		}
	}
	var pem []byte
	if s.certMgr != nil {
		pem = s.certMgr.CACertPEM()
	}
	if len(pem) == 0 {
		return AndroidUserCertInstall{}, fmt.Errorf("CA 证书不可用")
	}
	return adb.InstallUserCert(adbPath, serial, pem, proxyPort)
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
		return CAExport{
			Content:  base64.StdEncoding.EncodeToString(data),
			FileName: name,
			MIMEType: mime,
			IsBase64: true,
		}, nil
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

// AppVersion returns the desktop version shown by the update check.
func (s *PlatformService) AppVersion() string {
	if s.cloud != nil {
		return s.cloud.AppInfo().Version
	}
	return "1.0.0"
}

// CheckUpdate compares the installed version with the Askable release feed.
func (s *PlatformService) CheckUpdate() map[string]string {
	if s.cloud == nil {
		return map[string]string{
			"current":         s.AppVersion(),
			"download":        "",
			"message":         "当前版本 " + s.AppVersion() + "。",
			"updateAvailable": "false",
		}
	}
	info := s.cloud.CheckUpdate()
	available := "false"
	if info.UpdateAvailable {
		available = "true"
	}
	return map[string]string{
		"current":         info.Current,
		"latest":          info.Latest,
		"download":        info.Download,
		"message":         info.Message,
		"updateAvailable": available,
		"sha256":          info.SHA256,
		"notes":           info.Notes,
	}
}

// GetUpdateStatus returns the in-app update state.
func (s *PlatformService) GetUpdateStatus() UpdateStatus {
	if s.cloud == nil {
		return UpdateStatus{Phase: "idle", Current: s.AppVersion()}
	}
	return s.cloud.GetUpdateStatus()
}

// DownloadUpdate downloads and verifies the newer desktop package.
func (s *PlatformService) DownloadUpdate() UpdateStatus {
	if s.cloud == nil {
		return UpdateStatus{Phase: "error", Current: s.AppVersion(), Message: "更新服务不可用。"}
	}
	return s.cloud.DownloadUpdate()
}

// InstallUpdate replaces the installed app and relaunches it.
func (s *PlatformService) InstallUpdate() (UpdateStatus, error) {
	if s.cloud == nil {
		return UpdateStatus{Phase: "error", Current: s.AppVersion(), Message: "更新服务不可用。"}, fmt.Errorf("更新服务不可用")
	}
	return s.cloud.InstallUpdate()
}

// DismissUpdatePrompt hides the automatic update dialog for this version.
func (s *PlatformService) DismissUpdatePrompt() UpdateStatus {
	if s.cloud == nil {
		return UpdateStatus{Phase: "idle", Current: s.AppVersion()}
	}
	return s.cloud.DismissUpdatePrompt()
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
