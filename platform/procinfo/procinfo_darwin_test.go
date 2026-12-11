//go:build darwin && cgo

package procinfo

import (
	"os"
	"strings"
	"testing"
)

func TestEnrichDarwinProcessInfoSelf(t *testing.T) {
	info := enrichDarwinProcessInfo(os.Getpid(), "procinfo.test")
	if info.AppName == "" || info.AppID == "" {
		t.Fatalf("expected non-empty AppName and AppID, got %#v", info)
	}
	if info.AppPath == "" {
		t.Fatalf("expected executable AppPath from proc_pidpath, got %#v", info)
	}
}

func TestAppBundleIconExtraction(t *testing.T) {
	candidates := []string{
		"/Applications/DingTalk.app/Contents/MacOS/DingTalk",
		"/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal",
	}
	var target string
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			target = p
			break
		}
	}
	if target == "" {
		t.Skip("no sample .app binary found")
	}

	// Verify bundle extraction for DingTalk or Terminal via direct helper.
	info := enrichBundlePathForTest(target)
	if !strings.HasPrefix(info.AppIcon, "data:image/png;base64,") {
		t.Fatalf("expected base64 PNG app icon, got %q", info.AppIcon)
	}
	if info.AppName == "" || strings.HasSuffix(info.AppName, ".app") {
		t.Fatalf("expected clean localized AppName, got %q", info.AppName)
	}
	if strings.Contains(target, "DingTalk.app") && info.AppName != "钉钉" {
		t.Logf("DingTalk localized AppName=%q (system locale dependent)", info.AppName)
	}
}
