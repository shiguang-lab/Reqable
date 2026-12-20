package service

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func applicationGet() *application.App {
	return application.Get()
}

func countSecondaryWindows(app *application.App) int {
	if app == nil {
		return 0
	}
	count := 0
	for _, w := range app.Window.GetAll() {
		name := w.Name()
		if strings.HasPrefix(name, "record-") || strings.HasPrefix(name, "tool-") {
			count++
		}
	}
	return count
}

// SaveTextFile opens the native save dialog and writes content to the chosen path.
// Returns false when the user cancels.
func (s *PlatformService) SaveTextFile(defaultName, content string) (bool, error) {
	app := applicationGet()
	if app == nil {
		return false, fmt.Errorf("application not ready")
	}
	defaultName = strings.TrimSpace(defaultName)
	if defaultName == "" {
		defaultName = "askable-export.txt"
	}
	// Use only the base name so the save panel name field fills correctly.
	defaultName = filepath.Base(defaultName)

	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(defaultName)), ".")
	filters := []application.FileFilter{{DisplayName: "所有文件", Pattern: "*"}}
	switch ext {
	case "har":
		filters = []application.FileFilter{
			{DisplayName: "HAR 文件", Pattern: "*.har"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "csv":
		filters = []application.FileFilter{
			{DisplayName: "CSV 文件", Pattern: "*.csv"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "json":
		filters = []application.FileFilter{
			{DisplayName: "JSON 文件", Pattern: "*.json"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "txt", "hex":
		filters = []application.FileFilter{
			{DisplayName: "文本文件", Pattern: "*.txt;*.hex;*.log"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "md", "markdown":
		filters = []application.FileFilter{
			{DisplayName: "Markdown 文件", Pattern: "*.md;*.markdown"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "pdf":
		filters = []application.FileFilter{
			{DisplayName: "PDF 文件", Pattern: "*.pdf"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	case "crt", "cer", "pem":
		filters = []application.FileFilter{
			{DisplayName: "证书文件", Pattern: "*.crt;*.cer;*.pem"},
			{DisplayName: "所有文件", Pattern: "*"},
		}
	}

	dlg := app.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		CanCreateDirectories:     true,
		CanSelectHiddenExtension: true,
		AllowOtherFileTypes:      true,
		Title:                    "保存",
		Filename:                 defaultName,
		Filters:                  filters,
	})
	dlg.SetFilename(defaultName)
	path, err := dlg.PromptForSingleSelection()
	if err != nil {
		return false, err
	}
	path = strings.TrimSpace(path)
	if path == "" {
		return false, nil
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return false, err
	}
	return true, nil
}

// GetDownloadsDir returns the user's Downloads directory (or home dir fallback).
func (s *PlatformService) GetDownloadsDir() string {
	home, err := os.UserHomeDir()
	if err != nil || strings.TrimSpace(home) == "" {
		return ""
	}
	downloads := filepath.Join(home, "Downloads")
	if info, err := os.Stat(downloads); err == nil && info.IsDir() {
		return downloads
	}
	return home
}

// WriteFileInDir writes content to <dir>/<filename> (sanitizing filename to base name).
func (s *PlatformService) WriteFileInDir(dir, filename, content string) (string, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		dir = s.GetDownloadsDir()
	}
	if dir == "" {
		return "", fmt.Errorf("export directory is empty")
	}
	base := filepath.Base(strings.TrimSpace(filename))
	if base == "" || base == "." || base == ".." {
		return "", fmt.Errorf("invalid filename")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	target := filepath.Join(dir, base)
	if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
		return "", err
	}
	return target, nil
}

// ShareTextFile writes content to a temp file and opens the native share UI
// (macOS NSSharingServicePicker).
// anchorX/Y/W/H are CSS pixels relative to the webview (top-left origin),
// typically the traffic row rect so the picker anchors to that row.
func (s *PlatformService) ShareTextFile(defaultName, content string, anchorX, anchorY, anchorW, anchorH float64) error {
	defaultName = strings.TrimSpace(defaultName)
	if defaultName == "" {
		defaultName = "askable-share.har"
	}
	defaultName = filepath.Base(defaultName)
	dir := filepath.Join(os.TempDir(), "askable-share")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// Avoid collisions when sharing the same host repeatedly.
	base := strings.TrimSuffix(defaultName, filepath.Ext(defaultName))
	ext := filepath.Ext(defaultName)
	if ext == "" {
		ext = ".har"
	}
	stamp := time.Now().Format("20060102_150405")
	path := filepath.Join(dir, base+ext)
	if _, err := os.Stat(path); err == nil {
		path = filepath.Join(dir, fmt.Sprintf("%s_%s%s", base, stamp, ext))
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return err
	}
	return showSystemShareFile(path, anchorX, anchorY, anchorW, anchorH)
}

func webviewWindowOptionsForRecord(id, name string) application.WebviewWindowOptions {
	q := url.Values{}
	q.Set("window", "detail")
	q.Set("id", id)
	return application.WebviewWindowOptions{
		Name:                       name,
		Title:                      "Askable — 详情",
		Width:                      980,
		Height:                     720,
		MinWidth:                   640,
		MinHeight:                  480,
		BackgroundColour:           application.NewRGB(57, 57, 57),
		URL:                        "/?" + q.Encode(),
		DefaultContextMenuDisabled: true,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropNormal,
			// Same as main window: traffic lights only; DetailWindow draws the title.
			TitleBar:                application.MacTitleBarHidden,
			InvisibleTitleBarHeight: 30,
		},
	}
}

func qrWindowURL(rawURL string) string {
	q := url.Values{}
	q.Set("window", "qrcode")
	q.Set("url", rawURL)
	return "/?" + q.Encode()
}

func webviewWindowOptionsForQr(rawURL, name string) application.WebviewWindowOptions {
	return application.WebviewWindowOptions{
		Name:                       name,
		Title:                      "二维码",
		Width:                      600,
		Height:                     500,
		MinWidth:                   480,
		MinHeight:                  420,
		BackgroundColour:           application.NewRGB(54, 54, 54),
		URL:                        qrWindowURL(rawURL),
		DefaultContextMenuDisabled: true,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropNormal,
		},
	}
}

func toolWindowName(toolID string) string {
	var b strings.Builder
	b.WriteString("tool-")
	for _, r := range strings.ToLower(toolID) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('-')
		}
	}
	return b.String()
}

var toolWindowTitles = map[string]string{
	"base64":      "Base64 编解码",
	"url":         "URL 编解码与参数解析",
	"jwt":         "JWT 解析与签名验证",
	"json-escape": "JSON 转义",
	"unicode":     "Unicode / HTML 实体",
	"radix":       "进制转换",
	"yaml-json":   "YAML ↔ JSON 互转",
	"hash":        "Hash 摘要计算",
	"hmac":        "HMAC 签名计算",
	"aes":         "AES 加解密",
	"password":    "随机强密码生成",
	"rsa-pem":     "RSA 密钥对与加解密",
	"json":        "JSON 格式化与校验",
	"xml":         "XML / HTML 格式化",
	"sql":         "SQL 格式化与压缩",
	"hex":         "Hex 十六进制视图",
	"diff":        "文本对比 Diff",
	"markdown":    "Markdown 实时预览",
	"image":       "图片与 Base64 转换",
	"color":       "色彩选择器与转换",
	"timestamp":   "时间戳转换",
	"uuid":        "UUID / ID 生成器",
	"regex":       "正则表达式测试",
	"qrcode":      "二维码生成",
	"ip":          "IP 查询与子网计算",
	"cron":        "Cron 表达式解析",
	"text-case":   "命名风格转换与文本统计",
}

func webviewWindowOptionsForTool(toolID, name string) application.WebviewWindowOptions {
	q := url.Values{}
	q.Set("window", "tool")
	q.Set("tool", toolID)
	title := toolWindowTitles[toolID]
	if title == "" {
		title = toolID
	}
	width, height := 880, 640
	if toolID == "qrcode" || toolID == "color" || toolID == "uuid" {
		width, height = 780, 580
	}
	return application.WebviewWindowOptions{
		Name:                       name,
		Title:                      title,
		Width:                      width,
		Height:                     height,
		MinWidth:                   640,
		MinHeight:                  480,
		BackgroundColour:           application.NewRGB(57, 57, 57),
		URL:                        "/?" + q.Encode(),
		DefaultContextMenuDisabled: true,
		Mac: application.MacWindow{
			Backdrop:                application.MacBackdropNormal,
			TitleBar:                application.MacTitleBarHidden,
			InvisibleTitleBarHeight: 30,
		},
	}
}

func webviewWindowOptionsForSettings(name string) application.WebviewWindowOptions {
	return application.WebviewWindowOptions{
		Name:                       name,
		Title:                      "设置",
		Width:                      840,
		Height:                     680,
		MinWidth:                   720,
		MinHeight:                  540,
		BackgroundColour:           application.NewRGB(46, 46, 48),
		URL:                        "/?window=settings",
		DefaultContextMenuDisabled: true,
		Mac: application.MacWindow{
			Backdrop:                application.MacBackdropNormal,
			TitleBar:                application.MacTitleBarHidden,
			InvisibleTitleBarHeight: 30,
		},
	}
}

// SetAlwaysOnTop toggles the always-on-top window flag for the current/main window.
func (s *PlatformService) SetAlwaysOnTop(alwaysOnTop bool) error {
	app := applicationGet()
	if app == nil {
		return fmt.Errorf("application not ready")
	}
	if win := app.Window.Current(); win != nil {
		win.SetAlwaysOnTop(alwaysOnTop)
		return nil
	}
	for _, win := range app.Window.GetAll() {
		if win != nil {
			win.SetAlwaysOnTop(alwaysOnTop)
			return nil
		}
	}
	return fmt.Errorf("no active window")
}
