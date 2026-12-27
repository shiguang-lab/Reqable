package adb

import (
	"bufio"
	"context"
	"crypto/md5"
	"crypto/x509"
	"encoding/binary"
	"encoding/pem"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// Device is a connected Android device reported by adb.
type Device struct {
	Serial  string `json:"serial"`
	State   string `json:"state"`
	Model   string `json:"model"`
	Product string `json:"product"`
	Device  string `json:"device"`
	Name    string `json:"name"`
	USB     string `json:"usb,omitempty"`
}

// CertStatus is the Askable CA install state on one Android device.
type CertStatus struct {
	Device           Device `json:"device"`
	AdbPath          string `json:"adbPath"`
	SubjectHash      string `json:"subjectHash"`
	SystemInstalled  bool   `json:"systemInstalled"`
	UserInstalled    bool   `json:"userInstalled"`
	SystemKnown      bool   `json:"systemKnown"`
	UserKnown        bool   `json:"userKnown"`
	Rooted           bool   `json:"rooted"`
	RootKnown        bool   `json:"rootKnown"`
	SystemMessage    string `json:"systemMessage"`
	UserMessage      string `json:"userMessage"`
}

// ResolvePath finds an adb binary. preferred is tried first when non-empty.
func ResolvePath(preferred string) (string, error) {
	candidates := make([]string, 0, 12)
	if p := strings.TrimSpace(preferred); p != "" {
		candidates = append(candidates, expandHome(p))
	}
	if p, err := exec.LookPath("adb"); err == nil {
		candidates = append(candidates, p)
	}
	if home, err := os.UserHomeDir(); err == nil {
		candidates = append(candidates,
			filepath.Join(home, "Library/Android/sdk/platform-tools/adb"),
			filepath.Join(home, "Android/Sdk/platform-tools/adb"),
		)
	}
	if runtime.GOOS == "darwin" {
		candidates = append(candidates,
			"/opt/homebrew/bin/adb",
			"/usr/local/bin/adb",
		)
	}
	if v := strings.TrimSpace(os.Getenv("ANDROID_HOME")); v != "" {
		candidates = append(candidates, filepath.Join(v, "platform-tools", "adb"))
	}
	if v := strings.TrimSpace(os.Getenv("ANDROID_SDK_ROOT")); v != "" {
		candidates = append(candidates, filepath.Join(v, "platform-tools", "adb"))
	}

	seen := map[string]struct{}{}
	for _, c := range candidates {
		c = strings.TrimSpace(c)
		if c == "" {
			continue
		}
		if _, ok := seen[c]; ok {
			continue
		}
		seen[c] = struct{}{}
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c, nil
		}
	}
	return "", fmt.Errorf("未找到 adb，请在弹窗中配置 ADB 路径")
}

// ListDevices returns attached Android devices (state=device preferred first).
func ListDevices(adbPath string) ([]Device, string, error) {
	path, err := ResolvePath(adbPath)
	if err != nil {
		return nil, "", err
	}
	out, err := run(path, nil, "devices", "-l")
	if err != nil {
		return nil, path, fmt.Errorf("adb devices 失败: %w", err)
	}
	devices := parseDevices(out)
	for i := range devices {
		if devices[i].State != "device" {
			continue
		}
		if devices[i].Model == "" {
			if model, e := run(path, nil, "-s", devices[i].Serial, "shell", "getprop", "ro.product.model"); e == nil {
				devices[i].Model = strings.TrimSpace(model)
			}
		}
		if devices[i].Product == "" {
			if product, e := run(path, nil, "-s", devices[i].Serial, "shell", "getprop", "ro.product.name"); e == nil {
				devices[i].Product = strings.TrimSpace(product)
			}
		}
		devices[i].Name = displayName(devices[i])
	}
	return devices, path, nil
}

// InspectDevice probes CA install status for one serial.
func InspectDevice(adbPath, serial string, caPEM []byte) (CertStatus, error) {
	devices, path, err := ListDevices(adbPath)
	if err != nil {
		return CertStatus{}, err
	}
	var device Device
	found := false
	for _, d := range devices {
		if serial != "" {
			if d.Serial == serial {
				device = d
				found = true
				break
			}
			continue
		}
		if d.State == "device" {
			device = d
			found = true
			break
		}
	}
	if !found {
		return CertStatus{AdbPath: path}, fmt.Errorf("未找到 Android 设备")
	}
	if device.State != "device" {
		return CertStatus{
			Device:  device,
			AdbPath: path,
			SystemMessage: "设备未就绪: " + device.State,
			UserMessage:   "设备未就绪: " + device.State,
		}, nil
	}

	status := CertStatus{Device: device, AdbPath: path}
	hash, err := SubjectHashOld(caPEM)
	if err != nil {
		status.SystemMessage = "无法计算证书哈希"
		status.UserMessage = "无法计算证书哈希"
		return status, nil
	}
	status.SubjectHash = hash
	file := hash + ".0"

	systemPaths := []string{
		"/apex/com.android.conscrypt/cacerts/" + file,
		"/system/etc/security/cacerts/" + file,
		"/system/etc/security/cacerts_google/" + file,
	}
	userPaths := []string{
		"/data/misc/keychain/cacerts-added/" + file,
		"/data/misc/user/0/cacerts-added/" + file,
	}

	if installed, known, msg := probePaths(path, device.Serial, systemPaths); known {
		status.SystemKnown = true
		status.SystemInstalled = installed
		if installed {
			status.SystemMessage = "系统证书已安装"
		} else {
			status.SystemMessage = "系统证书未安装"
		}
		_ = msg
	} else {
		status.SystemMessage = "未知证书安装状态"
	}

	if installed, known, msg := probePaths(path, device.Serial, userPaths); known {
		status.UserKnown = true
		status.UserInstalled = installed
		if installed {
			status.UserMessage = "用户证书已安装"
		} else {
			status.UserMessage = "用户证书未安装"
		}
		_ = msg
	} else {
		status.UserMessage = "未知证书安装状态"
	}

	if rooted, known := probeRoot(path, device.Serial); known {
		status.RootKnown = true
		status.Rooted = rooted
	}
	return status, nil
}

// InstallResult is the outcome of pushing a user CA onto a device.
type InstallResult struct {
	Device    Device `json:"device"`
	AdbPath   string `json:"adbPath"`
	RemoteCER string `json:"remoteCer"`
	Proxy     string `json:"proxy,omitempty"`
	Message   string `json:"message"`
}

// InstallUserCert pushes the Askable CA to the device and opens the system cert
// installer. It does not set a global HTTP proxy or adb reverse.
// Android still requires a one-tap confirm in CertInstaller (no silent install without root).
func InstallUserCert(adbPath, serial string, caPEM []byte, proxyPort int) (InstallResult, error) {
	devices, path, err := ListDevices(adbPath)
	if err != nil {
		return InstallResult{}, err
	}
	var device Device
	found := false
	for _, d := range devices {
		if serial != "" {
			if d.Serial == serial {
				device = d
				found = true
				break
			}
			continue
		}
		if d.State == "device" {
			device = d
			found = true
			break
		}
	}
	if !found {
		return InstallResult{AdbPath: path}, fmt.Errorf("未找到 Android 设备")
	}
	if device.State != "device" {
		return InstallResult{Device: device, AdbPath: path}, fmt.Errorf("设备未就绪: %s", device.State)
	}
	block, _ := pem.Decode(caPEM)
	if block == nil {
		return InstallResult{Device: device, AdbPath: path}, fmt.Errorf("无效的 CA 证书")
	}
	_ = proxyPort

	tmp, err := os.MkdirTemp("", "askable-android-ca-")
	if err != nil {
		return InstallResult{Device: device, AdbPath: path}, err
	}
	defer os.RemoveAll(tmp)

	pemPath := filepath.Join(tmp, "askable-ca.crt")
	cerPath := filepath.Join(tmp, "askable-ca.cer")
	if err := os.WriteFile(pemPath, caPEM, 0o644); err != nil {
		return InstallResult{Device: device, AdbPath: path}, err
	}
	if err := os.WriteFile(cerPath, block.Bytes, 0o644); err != nil {
		return InstallResult{Device: device, AdbPath: path}, err
	}

	remoteCRT := "/sdcard/Download/askable-ca.crt"
	remoteCER := "/sdcard/Download/askable-ca.cer"
	if _, err := run(path, nil, "-s", device.Serial, "push", pemPath, remoteCRT); err != nil {
		return InstallResult{Device: device, AdbPath: path}, fmt.Errorf("推送证书失败: %w", err)
	}
	if _, err := run(path, nil, "-s", device.Serial, "push", cerPath, remoteCER); err != nil {
		return InstallResult{Device: device, AdbPath: path}, fmt.Errorf("推送证书失败: %w", err)
	}

	// Prefer CertInstaller; fall back to security settings if the OEM blocks file://.
	_, _ = run(path, nil, "-s", device.Serial, "shell", "am", "start",
		"-n", "com.android.certinstaller/.CertInstallerMain",
		"-a", "android.intent.action.VIEW",
		"-t", "application/x-x509-ca-cert",
		"-d", "file://"+remoteCER,
	)
	_, _ = run(path, nil, "-s", device.Serial, "shell", "am", "start",
		"-a", "android.settings.SECURITY_SETTINGS",
	)

	return InstallResult{
		Device:    device,
		AdbPath:   path,
		RemoteCER: remoteCER,
		Message:   "证书已推送到 Download/askable-ca.cer。请在手机上打开「设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书」完成安装；不会修改手机全局代理。",
	}, nil
}

// SubjectHashOld returns OpenSSL subject_hash_old used by Android CA filenames.
func SubjectHashOld(caPEM []byte) (string, error) {
	block, _ := pem.Decode(caPEM)
	if block == nil {
		return "", fmt.Errorf("invalid CA PEM")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return "", err
	}
	sum := md5.Sum(cert.RawSubject)
	h := binary.LittleEndian.Uint32(sum[:4])
	return fmt.Sprintf("%08x", h), nil
}

func probePaths(adbPath, serial string, paths []string) (installed bool, known bool, msg string) {
	for _, p := range paths {
		out, err := run(adbPath, nil, "-s", serial, "shell", "ls", p)
		text := strings.TrimSpace(out)
		if err == nil && text != "" && !strings.Contains(strings.ToLower(text), "no such file") && !strings.Contains(text, "Permission denied") {
			return true, true, text
		}
		if strings.Contains(text, "Permission denied") {
			// Unreadable directory means installation status is unknown (do not report false negative).
			if msg == "" {
				msg = "permission denied"
			}
			continue
		}
		if err == nil && (text == "" || strings.Contains(strings.ToLower(text), "no such file")) {
			known = true
			continue
		}
		// adb failure — keep probing other paths
		if err != nil {
			continue
		}
	}
	return false, known, msg
}

func probeRoot(adbPath, serial string) (rooted bool, known bool) {
	out, err := run(adbPath, nil, "-s", serial, "shell", "su", "-c", "id")
	text := strings.ToLower(strings.TrimSpace(out))
	if err == nil && strings.Contains(text, "uid=0") {
		return true, true
	}
	if strings.Contains(text, "not found") || strings.Contains(text, "permission denied") || err != nil {
		return false, true
	}
	return false, false
}

func parseDevices(out string) []Device {
	var devices []Device
	sc := bufio.NewScanner(strings.NewReader(out))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "List of devices") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		d := Device{
			Serial: fields[0],
			State:  fields[1],
		}
		for _, f := range fields[2:] {
			key, val, ok := strings.Cut(f, ":")
			if !ok {
				continue
			}
			switch key {
			case "model":
				d.Model = strings.ReplaceAll(val, "_", " ")
			case "product":
				d.Product = val
			case "device":
				d.Device = val
			case "usb":
				d.USB = val
			}
		}
		d.Name = displayName(d)
		devices = append(devices, d)
	}
	return devices
}

func displayName(d Device) string {
	label := d.Model
	if label == "" {
		label = d.Product
	}
	if label == "" {
		label = d.Device
	}
	if label == "" {
		label = "Android"
	}
	return fmt.Sprintf("%s (%s)", label, d.Serial)
}

func expandHome(p string) string {
	if strings.HasPrefix(p, "~/") {
		if home, err := os.UserHomeDir(); err == nil {
			return filepath.Join(home, p[2:])
		}
	}
	return p
}

func run(adbPath string, env []string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, adbPath, args...)
	if len(env) > 0 {
		cmd.Env = env
	}
	out, err := cmd.CombinedOutput()
	text := string(out)
	if ctx.Err() == context.DeadlineExceeded {
		return text, fmt.Errorf("adb 超时")
	}
	if err != nil {
		return text, fmt.Errorf("%v: %s", err, strings.TrimSpace(text))
	}
	return text, nil
}
