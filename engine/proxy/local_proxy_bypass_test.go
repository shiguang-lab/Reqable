package proxy

import (
	"crypto/tls"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/platform/procinfo"
)

func TestIsLocalProxyProcess(t *testing.T) {
	tests := []struct {
		name string
		info procinfo.Info
		want bool
	}{
		{
			name: "clash verge app name",
			info: procinfo.Info{AppName: "Clash Verge", AppPath: "/Applications/Clash Verge.app/Contents/MacOS/clash-verge"},
			want: true,
		},
		{
			name: "verge mihomo binary",
			info: procinfo.Info{AppName: "verge-mihomo", AppPath: "/Applications/Clash Verge.app/Contents/MacOS/verge-mihomo"},
			want: true,
		},
		{
			name: "bundle id match",
			info: procinfo.Info{AppName: "Surge", AppID: "com.nssurge.surge-mac"},
			want: true,
		},
		{
			name: "sing-box binary",
			info: procinfo.Info{AppPath: "/usr/local/bin/sing-box"},
			want: true,
		},
		{
			name: "substring false positive avoided",
			info: procinfo.Info{AppName: "Balloon", AppID: "com.example.balloon", AppPath: "/Applications/Balloon.app"},
			want: false,
		},
		{
			name: "chrome browser",
			info: procinfo.Info{AppName: "Google Chrome", AppID: "com.google.Chrome"},
			want: false,
		},
		{
			name: "askable app",
			info: procinfo.Info{AppName: "Askable", AppID: "com.shiguang.askable"},
			want: false,
		},
		{
			name: "empty info",
			info: procinfo.Info{},
			want: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isLocalProxyProcess(tc.info); got != tc.want {
				t.Fatalf("isLocalProxyProcess(%+v) = %v, want %v", tc.info, got, tc.want)
			}
		})
	}
}

func TestIsSystemBackgroundProcess(t *testing.T) {
	tests := []struct {
		name string
		info procinfo.Info
		want bool
	}{
		{
			name: "macOS geod daemon",
			info: procinfo.Info{
				AppName: "com.apple.geod",
				AppID:   "com.apple.geod",
				AppPath: "/System/Library/PrivateFrameworks/GeoServices.framework/Versions/A/XPCServices/com.apple.geod.xpc/Contents/MacOS/com.apple.geod",
			},
			want: true,
		},
		{
			name: "macOS nsurlsessiond without path",
			info: procinfo.Info{AppName: "nsurlsessiond", AppID: "nsurlsessiond"},
			want: true,
		},
		{
			name: "macOS trustd under usr libexec",
			info: procinfo.Info{AppName: "trustd", AppID: "trustd", AppPath: "/usr/libexec/trustd"},
			want: true,
		},
		{
			name: "windows svchost",
			info: procinfo.Info{AppName: "svchost.exe", AppID: "svchost.exe", AppPath: `C:\Windows\System32\svchost.exe`},
			want: true,
		},
		{
			name: "windows defender service",
			info: procinfo.Info{AppName: "MsMpEng.exe", AppID: "msmpeng.exe", AppPath: `C:\ProgramData\Microsoft\Windows Defender\Platform\4.18\MsMpEng.exe`},
			want: true,
		},
		{
			name: "windows system pid 4",
			info: procinfo.Info{AppName: "System", AppID: "system", PID: 4},
			want: true,
		},
		{
			name: "linux systemd resolved",
			info: procinfo.Info{AppName: "systemd-resolved", AppID: "systemd-resolved", AppPath: "/lib/systemd/systemd-resolved"},
			want: true,
		},
		{
			name: "macOS webkit networking stays capturable",
			info: procinfo.Info{
				AppName: "com.apple.WebKit.Networking",
				AppID:   "com.apple.WebKit.Networking",
				AppPath: "/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.Networking.xpc/Contents/MacOS/com.apple.WebKit.Networking",
			},
			want: false,
		},
		{
			name: "macOS Weather GUI app stays capturable",
			info: procinfo.Info{AppName: "天气", AppID: "com.apple.weather", AppPath: "/System/Applications/Weather.app"},
			want: false,
		},
		{
			name: "macOS Safari GUI app stays capturable",
			info: procinfo.Info{AppName: "Safari浏览器", AppID: "com.apple.Safari", AppPath: "/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app"},
			want: false,
		},
		{
			name: "windows curl cli stays capturable",
			info: procinfo.Info{AppName: "curl.exe", AppID: "curl.exe", AppPath: `C:\Windows\System32\curl.exe`},
			want: false,
		},
		{
			name: "macOS curl cli stays capturable",
			info: procinfo.Info{AppName: "curl", AppID: "curl", AppPath: "/usr/bin/curl"},
			want: false,
		},
		{
			name: "local process fallback stays capturable",
			info: procinfo.Info{AppName: "Local Process", AppID: "local"},
			want: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isSystemBackgroundProcess(tc.info); got != tc.want {
				t.Fatalf("isSystemBackgroundProcess(%+v) = %v, want %v", tc.info, got, tc.want)
			}
			if got := shouldSilentBypassProcess(tc.info); got != tc.want {
				t.Fatalf("shouldSilentBypassProcess(%+v) = %v, want %v", tc.info, got, tc.want)
			}
		})
	}
}

func TestSystemBackgroundProcessBypassesGatewayMITMAndCapture(t *testing.T) {
	upHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "daemon-http-ok")
	}))
	defer upHTTP.Close()

	upTLS := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "daemon-tls-ok")
	}))
	defer upTLS.Close()

	capMgr := capture.NewManager(50)
	srv := NewServer(Config{
		CaptureMgr: capMgr,
		ProcResolver: stubProcResolver{
			info: procinfo.Info{
				AppName: "com.apple.geod",
				AppID:   "com.apple.geod",
				AppPath: "/System/Library/PrivateFrameworks/GeoServices.framework/Versions/A/XPCServices/com.apple.geod.xpc/Contents/MacOS/com.apple.geod",
			},
		},
	})
	// Even with a wildcard Gateway block rule, OS background daemon traffic must pass untouched.
	srv.Interception().SetConfig(model.InterceptionConfig{
		SSLProxyingEnabled: true,
		GatewayEnabled:     true,
		GatewayRules: []model.GatewayRule{
			{ID: "g-block-all", Name: "Block All", Enabled: true, URL: "*", Wildcard: true, Action: "block"},
		},
	})
	if err := srv.Start("127.0.0.1:0"); err != nil {
		t.Fatalf("proxy.Start: %v", err)
	}
	defer srv.Stop()

	proxyURL, _ := url.Parse("http://" + srv.Addr())
	client := &http.Client{
		Transport: &http.Transport{
			Proxy:           http.ProxyURL(proxyURL),
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
		},
	}

	respHTTP, err := client.Get(upHTTP.URL + "/ping")
	if err != nil {
		t.Fatalf("HTTP via proxy failed: %v", err)
	}
	bHTTP, _ := io.ReadAll(respHTTP.Body)
	respHTTP.Body.Close()
	if string(bHTTP) != "daemon-http-ok" {
		t.Fatalf("unexpected HTTP body: %q", string(bHTTP))
	}

	respTLS, err := client.Get(upTLS.URL + "/tls-ping")
	if err != nil {
		t.Fatalf("HTTPS CONNECT via proxy failed: %v", err)
	}
	bTLS, _ := io.ReadAll(respTLS.Body)
	respTLS.Body.Close()
	if string(bTLS) != "daemon-tls-ok" {
		t.Fatalf("unexpected HTTPS body: %q", string(bTLS))
	}

	items, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(items) != 0 {
		t.Fatalf("expected 0 captured records for OS daemon traffic, got %d: %+v", len(items), items)
	}
}
