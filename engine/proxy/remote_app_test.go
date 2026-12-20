package proxy

import (
	"net/http"
	"testing"

	"github.com/askable/askable/platform/procinfo"
)

type stubProcResolver struct {
	info procinfo.Info
}

func (r stubProcResolver) Resolve(clientAddr string) procinfo.Info {
	return r.info
}

func TestExtractAppNameFromUserAgent(t *testing.T) {
	cases := []struct {
		name string
		ua   string
		want string
	}{
		{
			name: "native ios app",
			ua:   "MyApp/1.2.3 (iPhone; iOS 17.0; Scale/3.00)",
			want: "MyApp",
		},
		{
			name: "chinese app name",
			ua:   "钉钉/7.5.0 (iOS 17.2)",
			want: "钉钉",
		},
		{
			name: "alamofire app",
			ua:   "AskableClient/2.0.1 (com.example.askable; build:12; iOS 17.2.0) Alamofire/5.8.1",
			want: "AskableClient",
		},
		{
			name: "wechat webview",
			ua:   "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2f) NetType/WIFI Language/zh_CN",
			want: "MicroMessenger",
		},
		{
			name: "mobile chrome",
			ua:   "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
			want: "Chrome",
		},
		{
			name: "mobile safari",
			ua:   "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
			want: "Safari",
		},
		{
			name: "bare webview",
			ua:   "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
			want: "",
		},
		{
			name: "generic okhttp",
			ua:   "okhttp/4.12.0",
			want: "",
		},
		{
			name: "generic cfnetwork",
			ua:   "CFNetwork/1490.0.4 Darwin/23.2.0",
			want: "",
		},
		{
			name: "generic dalvik",
			ua:   "Dalvik/2.1.0 (Linux; U; Android 14; SM-S918B Build/UP1A.231005.007)",
			want: "",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := extractAppNameFromUserAgent(tc.ua); got != tc.want {
				t.Fatalf("extractAppNameFromUserAgent(%q) = %q, want %q", tc.ua, got, tc.want)
			}
		})
	}
}

func TestResolveProcWithHeaders(t *testing.T) {
	srv := &Server{
		procResolver: stubProcResolver{
			info: procinfo.Info{AppName: "Google Chrome", AppID: "com.google.Chrome"},
		},
	}

	// Local loopback keeps local resolver result even if headers are present.
	hdrLocal := http.Header{}
	hdrLocal.Set("appSource", "MobileApp")
	localInfo := srv.resolveProcWithHeaders("127.0.0.1:51234", hdrLocal)
	if localInfo.AppName != "Google Chrome" {
		t.Fatalf("expected local resolver result, got %#v", localInfo)
	}

	// Remote client prefers appSource header over User-Agent.
	hdrAppSource := http.Header{}
	hdrAppSource.Set("appSource", "ShopApp")
	hdrAppSource.Set("User-Agent", "OtherApp/1.0")
	appSourceInfo := srv.resolveProcWithHeaders("10.8.0.2:41234", hdrAppSource)
	if appSourceInfo.AppName != "ShopApp" || appSourceInfo.AppIcon != "text:ShopApp" || appSourceInfo.AppID != "remote:shopapp" {
		t.Fatalf("unexpected appSource info: %#v", appSourceInfo)
	}

	// Non-canonical appSource header key is also recognized.
	hdrNonCanonical := http.Header{
		"appSource": []string{"PayWallet"},
	}
	nonCanonicalInfo := srv.resolveProcWithHeaders("192.168.1.55:41234", hdrNonCanonical)
	if nonCanonicalInfo.AppName != "PayWallet" || nonCanonicalInfo.AppIcon != "text:PayWallet" {
		t.Fatalf("unexpected non-canonical appSource info: %#v", nonCanonicalInfo)
	}

	// Remote client falls back to User-Agent app name when appSource is absent.
	hdrUA := http.Header{}
	hdrUA.Set("User-Agent", "MyMobileApp/3.1.0 (iPhone; iOS 17.4)")
	uaInfo := srv.resolveProcWithHeaders("10.8.0.2:41234", hdrUA)
	if uaInfo.AppName != "MyMobileApp" || uaInfo.AppIcon != "text:MyMobileApp" || uaInfo.AppID != "remote:mymobileapp" {
		t.Fatalf("unexpected User-Agent info: %#v", uaInfo)
	}

	// Remote client falls back to 未知应用 with empty AppIcon (console logo) when neither matches.
	hdrFallback := http.Header{}
	hdrFallback.Set("User-Agent", "okhttp/4.12.0")
	fallbackInfo := srv.resolveProcWithHeaders("10.8.0.2:41234", hdrFallback)
	if fallbackInfo.AppName != "未知应用" || fallbackInfo.AppID != "unknown" || fallbackInfo.AppIcon != "" {
		t.Fatalf("unexpected fallback info: %#v", fallbackInfo)
	}
}
