//go:build darwin && cgo

package procinfo

import (
	"net"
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

func TestRemoteFallbackUnknownApp(t *testing.T) {
	res := NewResolver()
	info := res.Resolve("192.168.1.88:54321")
	if info.AppName != "未知应用" {
		t.Fatalf("expected AppName 未知应用, got %q", info.AppName)
	}
	if info.AppID != "unknown" {
		t.Fatalf("expected AppID unknown, got %q", info.AppID)
	}
	if info.AppIcon != "" {
		t.Fatalf("expected empty AppIcon for fallback console icon, got %q", info.AppIcon)
	}
}

func TestParseLsofDarwinOutputAvoidsSelfMisattribution(t *testing.T) {
	// Only Askable's server-side accepted socket is visible (external client already closed)
	serverOnly := "p100\ncAskable\nn127.0.0.1:9000->127.0.0.1:62345\n"
	if pid, cmd := parseLsofDarwinOutput(serverOnly, "62345", 100); pid != 0 || cmd != "" {
		t.Fatalf("expected (0, \"\"), got (%d, %q)", pid, cmd)
	}

	// Askable itself initiated the client socket (both sides belong to selfPID)
	selfClient := "p100\ncAskable\nn127.0.0.1:9000->127.0.0.1:62345\nn127.0.0.1:62345->127.0.0.1:9000\n"
	if pid, cmd := parseLsofDarwinOutput(selfClient, "62345", 100); pid != 100 || cmd != "Askable" {
		t.Fatalf("expected (100, Askable), got (%d, %q)", pid, cmd)
	}

	// External peer process present alongside Askable server socket
	peerPresent := "p100\ncAskable\nn127.0.0.1:9000->127.0.0.1:62345\np200\ncclash-verge\nn127.0.0.1:62345->127.0.0.1:9000\n"
	if pid, cmd := parseLsofDarwinOutput(peerPresent, "62345", 100); pid != 200 || cmd != "clash-verge" {
		t.Fatalf("expected (200, clash-verge), got (%d, %q)", pid, cmd)
	}

	// Concurrent forked lsof child inheriting server-side socket must not shadow real client
	forkedChildShadow := "p100\ncAskable\nn127.0.0.1:9000->127.0.0.1:63530\np150\nclsof\nn127.0.0.1:9000->127.0.0.1:63530\np200\ncPlasmic Helper\nn127.0.0.1:63530->127.0.0.1:9000\n"
	if pid, cmd := parseLsofDarwinOutput(forkedChildShadow, "63530", 100); pid != 200 || cmd != "Plasmic Helper" {
		t.Fatalf("expected (200, Plasmic Helper), got (%d, %q)", pid, cmd)
	}
}

func TestLibprocSocketLookupLiveTCP(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen failed: %v", err)
	}
	defer ln.Close()

	done := make(chan net.Conn, 1)
	go func() {
		c, _ := ln.Accept()
		done <- c
	}()

	client, err := net.Dial("tcp", ln.Addr().String())
	if err != nil {
		t.Fatalf("dial failed: %v", err)
	}
	defer client.Close()

	srvConn := <-done
	if srvConn != nil {
		defer srvConn.Close()
	}

	res := NewResolver()
	info := res.Resolve(client.LocalAddr().String())
	if info.PID != os.Getpid() {
		t.Fatalf("expected PID %d for live client socket %s, got %#v", os.Getpid(), client.LocalAddr().String(), info)
	}
}
