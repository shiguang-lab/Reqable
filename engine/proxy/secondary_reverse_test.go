package proxy

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestSecondaryProxyRulesMatchHost(t *testing.T) {
	srv, _, _, _ := startTestProxy(t)
	if err := srv.SetSecondaryProxy("http://127.0.0.1:18080"); err != nil {
		t.Fatal(err)
	}
	if err := srv.SetSecondaryProxyRules([]model.SecondaryProxyRule{
		{Enabled: true, Pattern: "*.example.com", URL: "http://127.0.0.1:18081"},
		{Enabled: true, Pattern: "api.test", URL: "socks5://127.0.0.1:1080"},
	}); err != nil {
		t.Fatal(err)
	}
	if got := srv.SelectSecondaryProxy("cdn.example.com"); got == nil || got.Host != "127.0.0.1:18081" {
		t.Fatalf("example host proxy = %v", got)
	}
	if got := srv.SelectSecondaryProxy("api.test"); got == nil || got.Scheme != "socks5" {
		t.Fatalf("api host proxy = %v", got)
	}
	if got := srv.SelectSecondaryProxy("other.test"); got == nil || got.Host != "127.0.0.1:18080" {
		t.Fatalf("fallback proxy = %v", got)
	}
}

func TestReverseProxyForwardsAndCaptures(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/hello" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = io.WriteString(w, "reverse-ok")
	}))
	defer upstream.Close()

	srv, capMgr, _, _ := startTestProxy(t)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	status := srv.ApplyReverseProxies(true, "127.0.0.1", []model.ReverseProxyRule{{
		ID: "rp1", Name: "local", Enabled: true, ListenPort: port, TargetURL: upstream.URL + "/v1",
	}})
	if len(status) != 1 || !status[0].Running {
		t.Fatalf("reverse status = %+v", status)
	}
	defer srv.StopReverseProxies()

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + strconv.Itoa(port) + "/hello")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if string(body) != "reverse-ok" {
		t.Fatalf("body = %q", body)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if capMgr.Count() > 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("reverse proxy request was not captured")
}
