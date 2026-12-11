package proxy

import (
	"crypto/tls"
	"crypto/x509"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
)

func TestProxyHTTPAndHTTPSMITMWithRewrite(t *testing.T) {
	tempDir := t.TempDir()
	certMgr, err := cert.NewManager(tempDir)
	if err != nil {
		t.Fatalf("cert.NewManager: %v", err)
	}

	// Upstream HTTP server echoing headers & query
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"path":"`+r.URL.Path+`","tag":"`+r.URL.Query().Get("tag")+`","hdr":"`+r.Header.Get("X-Test")+`"}`)
	}))
	defer upstream.Close()

	// Upstream HTTPS server for MITM verification
	upstreamTLS := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"secure":true,"msg":"hello"}`)
	}))
	defer upstreamTLS.Close()

	capMgr := capture.NewManager(100)
	rwEng := rules.NewRewriteEngine(model.RewriteConfig{
		GlobalEnabled: true,
		Rules: []model.RewriteRule{
			{
				ID:        "rw_req",
				Name:      "Inject Tag & Header",
				IsEnabled: true,
				Order:     1,
				URL:       upstream.URL + "/*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type: model.RewriteModifyRequest,
					Modifies: []model.RewriteModifyItem{
						{ID: "m1", Type: model.ModifyAddQuery, IsEnabled: true, Modify: model.RewriteModifyPayload{Name: "tag", Value: "rewritten"}},
						{ID: "m2", Type: model.ModifyAddHeader, IsEnabled: true, Modify: model.RewriteModifyPayload{Name: "X-Test", Value: "from-rewrite"}},
					},
				},
			},
			{
				ID:        "rw_mock",
				Name:      "Mock Endpoint",
				IsEnabled: true,
				Order:     2,
				URL:       "http://mock.local/hello",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type:              model.RewriteReplaceResponse,
					StatusLineEnabled: true,
					Code:              418,
					BodyEnabled:       true,
					Body:              model.RewriteReplaceBody{Type: model.RewriteBodyText, Payload: `{"mock":true}`},
				},
			},
			{
				ID:        "rw_tls_resp",
				Name:      "Modify HTTPS Response",
				IsEnabled: true,
				Order:     3,
				URL:       upstreamTLS.URL + "/*",
				Wildcard:  true,
				Action: model.RewriteAction{
					Type: model.RewriteModifyResponse,
					Modifies: []model.RewriteModifyItem{
						{ID: "m3", Type: model.ModifyBody, IsEnabled: true, Modify: model.RewriteModifyPayload{Pattern: "hello", Replacement: "mitm-ok"}},
					},
				},
			},
		},
	})

	srv := NewServer(Config{
		CertManager:   certMgr,
		CaptureMgr:    capMgr,
		RewriteEngine: rwEng,
	})
	// Allow upstream self-signed TLS server in test environment
	srv.transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}

	if err := srv.Start("127.0.0.1:0"); err != nil {
		t.Fatalf("proxy Start: %v", err)
	}
	defer srv.Stop()

	proxyURL, _ := url.Parse("http://" + srv.Addr())
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(certMgr.CACertPEM())

	client := &http.Client{
		Transport: &http.Transport{
			Proxy: http.ProxyURL(proxyURL),
			TLSClientConfig: &tls.Config{
				RootCAs: pool,
			},
		},
	}

	// 1. Test HTTP + ModifyRequest rewrite
	resp1, err := client.Get(upstream.URL + "/items")
	if err != nil {
		t.Fatalf("HTTP GET via proxy failed: %v", err)
	}
	b1, _ := io.ReadAll(resp1.Body)
	resp1.Body.Close()
	if !strings.Contains(string(b1), `"tag":"rewritten"`) || !strings.Contains(string(b1), `"hdr":"from-rewrite"`) {
		t.Fatalf("expected rewritten request reflected in upstream response, got: %s", string(b1))
	}

	// 2. Test Mock short-circuit ReplaceResponse
	resp2, err := client.Get("http://mock.local/hello")
	if err != nil {
		t.Fatalf("Mock GET via proxy failed: %v", err)
	}
	b2, _ := io.ReadAll(resp2.Body)
	resp2.Body.Close()
	if resp2.StatusCode != 418 || string(b2) != `{"mock":true}` {
		t.Fatalf("expected 418 mocked response, got %d %s", resp2.StatusCode, string(b2))
	}

	// 3. Test HTTPS MITM + ModifyResponse rewrite
	resp3, err := client.Get(upstreamTLS.URL + "/secure")
	if err != nil {
		t.Fatalf("HTTPS GET via MITM proxy failed: %v", err)
	}
	b3, _ := io.ReadAll(resp3.Body)
	resp3.Body.Close()
	if string(b3) != `{"secure":true,"msg":"mitm-ok"}` {
		t.Fatalf("expected MITM modified response body, got: %s", string(b3))
	}

	// 4. Verify Capture + Workbench aggregation
	items, total := capMgr.FilterSummaries(model.FilterQuery{})
	if total != 3 || len(items) != 3 {
		t.Fatalf("expected 3 captured items, got total=%d len=%d", total, len(items))
	}
	for _, it := range items {
		if !it.HasRewriteHit {
			t.Fatalf("expected item %s (%s) to have HasRewriteHit=true", it.ID, it.URL)
		}
	}
	wb := capMgr.BuildWorkbench(model.FilterQuery{})
	if len(wb.Domains) != 2 {
		t.Fatalf("expected 2 domains in workbench (127.0.0.1 and mock.local), got %d: %#v", len(wb.Domains), wb.Domains)
	}
}
