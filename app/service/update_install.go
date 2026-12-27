package service

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const (
	maxUpdateBytes          = 200 << 20
	maxUpdateExtractedFile  = 512 << 20
	maxUpdateExtractedTotal = 1 << 30
)

var safeVersionRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$`)

func safeUpdateVersion(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if !safeVersionRe.MatchString(v) || strings.Contains(v, "..") {
		return "", fmt.Errorf("更新版本号无效")
	}
	return v, nil
}

func safeUpdateSubdir(base, latest string) (string, error) {
	v, err := safeUpdateVersion(latest)
	if err != nil {
		return "", err
	}
	absBase, err := filepath.Abs(base)
	if err != nil {
		return "", err
	}
	dir := filepath.Join(absBase, v)
	rel, err := filepath.Rel(absBase, dir)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("更新目录无效")
	}
	return dir, nil
}

func allowedUpdateURL(raw string) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return fmt.Errorf("更新地址无效")
	}
	host := strings.ToLower(parsed.Hostname())
	switch host {
	case "github.com":
		cleanPath := path.Clean(parsed.Path)
		if strings.Contains(parsed.Path, "..") || !strings.HasPrefix(cleanPath, "/shiguang-lab/Reqable/releases/download/") {
			return fmt.Errorf("更新地址不受信任")
		}
	case "objects.githubusercontent.com", "release-assets.githubusercontent.com":
		if strings.Contains(parsed.Path, "..") {
			return fmt.Errorf("更新地址不受信任")
		}
	default:
		return fmt.Errorf("更新地址不受信任")
	}
	return nil
}

func downloadUpdateFile(client *http.Client, rawURL, dest string, onProgress func(percent int)) error {
	if err := allowedUpdateURL(rawURL); err != nil {
		return err
	}
	baseClient := client
	if baseClient == nil {
		baseClient = &http.Client{Timeout: 10 * time.Minute}
	}
	checked := *baseClient
	prevRedirect := baseClient.CheckRedirect
	checked.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return fmt.Errorf("更新重定向次数过多")
		}
		if err := allowedUpdateURL(req.URL.String()); err != nil {
			return err
		}
		if prevRedirect != nil {
			return prevRedirect(req, via)
		}
		return nil
	}
	return fetchUpdateFile(&checked, rawURL, dest, onProgress)
}

func fetchUpdateFile(client *http.Client, rawURL, dest string, onProgress func(percent int)) error {
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Minute}
	}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("下载更新失败：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("下载更新失败：HTTP %d", resp.StatusCode)
	}
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	tmp := dest + ".part"
	file, err := os.Create(tmp)
	if err != nil {
		return err
	}
	reader := io.LimitReader(resp.Body, maxUpdateBytes+1)
	var written int64
	buf := make([]byte, 32*1024)
	lastPercent := -1
	for {
		n, readErr := reader.Read(buf)
		if n > 0 {
			written += int64(n)
			if written > maxUpdateBytes {
				file.Close()
				os.Remove(tmp)
				return fmt.Errorf("更新包过大")
			}
			if _, err := file.Write(buf[:n]); err != nil {
				file.Close()
				os.Remove(tmp)
				return err
			}
			if onProgress != nil && resp.ContentLength > 0 {
				percent := int(written * 100 / resp.ContentLength)
				if percent > 100 {
					percent = 100
				}
				if percent != lastPercent {
					lastPercent = percent
					onProgress(percent)
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			file.Close()
			os.Remove(tmp)
			return fmt.Errorf("下载更新失败：%w", readErr)
		}
	}
	if err := file.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, dest); err != nil {
		os.Remove(tmp)
		return err
	}
	if onProgress != nil {
		onProgress(100)
	}
	return nil
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	sum := sha256.New()
	if _, err := io.Copy(sum, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(sum.Sum(nil)), nil
}

// DefaultUpdatePublicKeys maps signatureKid -> base64url Ed25519 public key for release verification.
var DefaultUpdatePublicKeys = map[string]string{
	"askable-release-ed25519-v1": "tO38bEtp2eCyv7Xuk9eJb0M7aJIB6A7p47M8W1cDx78",
}

func verifyUpdateSignature(version, plat, arch, sha256Hex, sigB64, kid string) error {
	if len(DefaultUpdatePublicKeys) == 0 && strings.TrimSpace(sigB64) == "" {
		return nil
	}
	if len(DefaultUpdatePublicKeys) == 0 {
		// Signature provided by server, no local public key pinned yet.
		return nil
	}
	sigB64 = strings.TrimSpace(sigB64)
	if sigB64 == "" {
		return fmt.Errorf("更新包缺少数字签名")
	}
	rawPub, ok := DefaultUpdatePublicKeys[strings.TrimSpace(kid)]
	if !ok {
		return fmt.Errorf("未知的更新签名密钥")
	}
	pubBytes, err := base64.RawURLEncoding.DecodeString(rawPub)
	if err != nil || len(pubBytes) != ed25519.PublicKeySize {
		return fmt.Errorf("更新签名公钥无效")
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(sigB64)
	if err != nil || len(sigBytes) != ed25519.SignatureSize {
		return fmt.Errorf("更新包签名格式无效")
	}
	msg := version + "|" + plat + "|" + arch + "|" + strings.ToLower(strings.TrimSpace(sha256Hex))
	if !ed25519.Verify(ed25519.PublicKey(pubBytes), []byte(msg), sigBytes) {
		return fmt.Errorf("更新包签名验证失败")
	}
	return nil
}

func verifyUpdateSHA256(path, want string) error {
	want = strings.ToLower(strings.TrimSpace(want))
	if want == "" {
		return fmt.Errorf("更新包缺少校验值")
	}
	got, err := fileSHA256(path)
	if err != nil {
		return err
	}
	if got != want {
		return fmt.Errorf("更新包校验失败")
	}
	return nil
}

func extractUpdateArchive(archive, dest string) error {
	if err := os.RemoveAll(dest); err != nil {
		return err
	}
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return err
	}
	lower := strings.ToLower(archive)
	switch {
	case strings.HasSuffix(lower, ".zip"):
		return extractZip(archive, dest)
	case strings.HasSuffix(lower, ".tar.gz") || strings.HasSuffix(lower, ".tgz"):
		return extractTarGz(archive, dest)
	default:
		return fmt.Errorf("不支持的更新包格式")
	}
}

func extractZip(archive, dest string) error {
	reader, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer reader.Close()
	var total int64
	for _, file := range reader.File {
		target, err := safeExtractPath(dest, file.Name)
		if err != nil {
			return err
		}
		if file.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		n, err := writeExtractedFile(target, file.Mode(), maxUpdateExtractedTotal-total, func() (io.ReadCloser, error) { return file.Open() })
		if err != nil {
			return err
		}
		total += n
	}
	return nil
}

func extractTarGz(archive, dest string) error {
	file, err := os.Open(archive)
	if err != nil {
		return err
	}
	defer file.Close()
	gz, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	defer gz.Close()
	reader := tar.NewReader(gz)
	var total int64
	for {
		header, err := reader.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		target, err := safeExtractPath(dest, header.Name)
		if err != nil {
			return err
		}
		switch header.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			mode := header.FileInfo().Mode()
			n, err := writeExtractedFile(target, mode, maxUpdateExtractedTotal-total, func() (io.ReadCloser, error) {
				return io.NopCloser(reader), nil
			})
			if err != nil {
				return err
			}
			total += n
		}
	}
}

func safeExtractPath(dest, name string) (string, error) {
	cleaned := filepath.Clean(name)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) || filepath.IsAbs(cleaned) {
		return "", fmt.Errorf("更新包路径无效")
	}
	target := filepath.Join(dest, cleaned)
	rel, err := filepath.Rel(dest, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("更新包路径无效")
	}
	return target, nil
}

func writeExtractedFile(target string, mode os.FileMode, remainingTotal int64, open func() (io.ReadCloser, error)) (int64, error) {
	if remainingTotal <= 0 {
		return 0, fmt.Errorf("更新包解压体积超限")
	}
	limit := int64(maxUpdateExtractedFile)
	if remainingTotal < limit {
		limit = remainingTotal
	}
	src, err := open()
	if err != nil {
		return 0, err
	}
	defer src.Close()
	perm := mode.Perm()
	if perm == 0 {
		perm = 0o644
	}
	out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, perm)
	if err != nil {
		return 0, err
	}
	written, copyErr := io.Copy(out, io.LimitReader(src, limit+1))
	closeErr := out.Close()
	if copyErr != nil {
		_ = os.Remove(target)
		return 0, copyErr
	}
	if written > limit {
		_ = os.Remove(target)
		return 0, fmt.Errorf("更新包解压体积超限")
	}
	if closeErr != nil {
		return 0, closeErr
	}
	return written, nil
}

func stagedUpdatePayload(staging string) (string, error) {
	switch runtime.GOOS {
	case "darwin":
		app := filepath.Join(staging, "Askable.app")
		if info, err := os.Stat(app); err == nil && info.IsDir() {
			bin := filepath.Join(app, "Contents", "MacOS", "Askable")
			if err := os.Chmod(bin, 0o755); err != nil {
				return "", fmt.Errorf("更新包缺少 Askable")
			}
			return app, nil
		}
		return "", fmt.Errorf("更新包缺少 Askable.app")
	case "windows":
		exe := filepath.Join(staging, "Askable.exe")
		if _, err := os.Stat(exe); err != nil {
			return "", fmt.Errorf("更新包缺少 Askable.exe")
		}
		return exe, nil
	default:
		bin := filepath.Join(staging, "askable")
		if _, err := os.Stat(bin); err != nil {
			return "", fmt.Errorf("更新包缺少 askable")
		}
		if err := os.Chmod(bin, 0o755); err != nil {
			return "", err
		}
		return bin, nil
	}
}

func currentInstallTarget() (string, string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", "", err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return "", "", err
	}
	if runtime.GOOS == "darwin" {
		marker := ".app" + string(os.PathSeparator) + "Contents" + string(os.PathSeparator) + "MacOS" + string(os.PathSeparator)
		idx := strings.Index(exe, marker)
		if idx < 0 {
			return "", "", fmt.Errorf("当前不是安装版，无法在应用内替换")
		}
		app := exe[:idx+len(".app")]
		if !dirWritable(filepath.Dir(app)) {
			return "", "", fmt.Errorf("没有权限替换当前应用")
		}
		return app, "app", nil
	}
	if strings.Contains(exe, "go-build") || strings.HasPrefix(exe, os.TempDir()) {
		return "", "", fmt.Errorf("当前不是安装版，无法在应用内替换")
	}
	if !dirWritable(filepath.Dir(exe)) {
		return "", "", fmt.Errorf("没有权限替换当前应用")
	}
	return exe, "file", nil
}

func dirWritable(dir string) bool {
	file, err := os.CreateTemp(dir, ".askable-update-*")
	if err != nil {
		return false
	}
	name := file.Name()
	_ = file.Close()
	_ = os.Remove(name)
	return true
}

func writeInstallHelper(dir, target, payload, kind string, pid int) (string, []string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", nil, err
	}
	if runtime.GOOS == "windows" {
		script := filepath.Join(dir, "install-update.cmd")
		body := "@echo off\r\n" +
			"setlocal\r\n" +
			"set PID=%~1\r\n" +
			"set TARGET=%~2\r\n" +
			"set NEW=%~3\r\n" +
			":wait\r\n" +
			"tasklist /FI \"PID eq %PID%\" /FO CSV /NH | findstr /C:\",\\\"%PID%\\\",\" >nul\r\n" +
			"if not errorlevel 1 (\r\n" +
			"  timeout /t 1 /nobreak >nul\r\n" +
			"  goto wait\r\n" +
			")\r\n" +
			"set TRIES=0\r\n" +
			":replace\r\n" +
			"set /a TRIES+=1\r\n" +
			"if exist \"%TARGET%.previous-update\" del /f /q \"%TARGET%.previous-update\"\r\n" +
			"if exist \"%TARGET%\" move /y \"%TARGET%\" \"%TARGET%.previous-update\" >nul\r\n" +
			"move /y \"%NEW%\" \"%TARGET%\" >nul\r\n" +
			"if errorlevel 1 (\r\n" +
			"  if %TRIES% LSS 30 (\r\n" +
			"    timeout /t 1 /nobreak >nul\r\n" +
			"    goto replace\r\n" +
			"  )\r\n" +
			"  if exist \"%TARGET%.previous-update\" move /y \"%TARGET%.previous-update\" \"%TARGET%\" >nul\r\n" +
			"  exit /b 1\r\n" +
			")\r\n" +
			"if exist \"%TARGET%.previous-update\" del /f /q \"%TARGET%.previous-update\"\r\n" +
			"start \"\" \"%TARGET%\"\r\n"
		if err := os.WriteFile(script, []byte(body), 0o644); err != nil {
			return "", nil, err
		}
		return script, []string{fmt.Sprintf("%d", pid), target, payload}, nil
	}
	script := filepath.Join(dir, "install-update.sh")
	body := `#!/bin/sh
set -eu
PID="$1"
TARGET="$2"
NEW="$3"
KIND="$4"
i=0
while kill -0 "$PID" 2>/dev/null; do
  i=$((i+1))
  if [ "$i" -gt 200 ]; then
    echo "timeout waiting for Askable to quit" >&2
    exit 1
  fi
  sleep 0.2
done
sleep 0.4
BACKUP="${TARGET}.previous-update"
rm -rf "$BACKUP"
if [ -e "$TARGET" ]; then
  mv "$TARGET" "$BACKUP"
fi
if ! mv "$NEW" "$TARGET"; then
  if [ -e "$BACKUP" ]; then
    mv "$BACKUP" "$TARGET"
  fi
  exit 1
fi
if [ "$KIND" = "app" ]; then
  xattr -dr com.apple.quarantine "$TARGET" >/dev/null 2>&1 || true
  rm -rf "$BACKUP"
  open "$TARGET"
else
  chmod +x "$TARGET"
  rm -f "$BACKUP"
  "$TARGET" >/dev/null 2>&1 &
fi
`
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		return "", nil, err
	}
	return script, []string{fmt.Sprintf("%d", pid), target, payload, kind}, nil
}
