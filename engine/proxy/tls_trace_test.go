package proxy

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/cert"
)

func TestCipherSuiteNamesSkipsGreaseAndFormats(t *testing.T) {
	got := cipherSuiteNames([]uint16{
		0x0a0a, // GREASE
		tls.TLS_AES_128_GCM_SHA256,
		tls.TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,
		0xfafa, // GREASE
	})
	if len(got) != 2 {
		t.Fatalf("expected 2 non-GREASE cipher suites, got %v", got)
	}
	if got[0] != "TLS_AES_128_GCM_SHA256" {
		t.Fatalf("unexpected TLS 1.3 cipher format: %s", got[0])
	}
	if got[1] != "ECDHE-RSA-AES128-GCM-SHA256" {
		t.Fatalf("unexpected TLS 1.2 cipher format: %s", got[1])
	}
}

func TestBuildServerCertInfo(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(0x1234AB),
		Subject: pkix.Name{
			CommonName:   "*.example.com",
			Country:      []string{"CN"},
			Province:     []string{"Zhejiang"},
			Locality:     []string{"Hangzhou"},
			Organization: []string{"Example Org"},
		},
		NotBefore: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC),
		NotAfter:  time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC),
		DNSNames:  []string{"*.example.com"},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	info := buildServerCertInfo(parsed)
	if info == nil {
		t.Fatal("expected non-nil cert info")
	}
	if info.Subject.CommonName != "*.example.com" || info.Subject.Country != "CN" || info.Subject.Organization != "Example Org" {
		t.Fatalf("unexpected subject: %+v", info.Subject)
	}
	if info.SerialNumber != "1234AB" {
		t.Fatalf("unexpected serial: %s", info.SerialNumber)
	}
	if info.Version != 3 {
		t.Fatalf("unexpected version: %d", info.Version)
	}
	if info.SignatureAlgorithm != "sha256WithRSAEncryption" {
		t.Fatalf("unexpected signature algorithm: %q", info.SignatureAlgorithm)
	}
	if !strings.Contains(info.PEM, "BEGIN CERTIFICATE") || info.FingerprintSHA1 == "" || info.FingerprintSHA256 == "" {
		t.Fatalf("missing PEM or fingerprints: %+v", info)
	}

	legacy := &model.ServerCertInfo{PEM: info.PEM}
	BackfillServerCertInfo(legacy)
	if legacy.Version != 3 || legacy.SignatureAlgorithm != "sha256WithRSAEncryption" {
		t.Fatalf("unexpected backfilled cert info: %+v", legacy)
	}
}

func TestMITMCapturePopulatesConnectionTLSAndCert(t *testing.T) {
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)
	}))
	defer upstream.Close()

	cm, err := cert.NewManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	capMgr := capture.NewManager(50)
	srv := NewServer(Config{
		CertManager:   cm,
		CaptureMgr:    capMgr,
		RewriteEngine: rules.NewRewriteEngine(model.RewriteConfig{}),
	})
	srv.mu.Lock()
	srv.transport.TLSClientConfig.InsecureSkipVerify = true
	srv.mu.Unlock()

	if err := srv.Start("127.0.0.1:0"); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = srv.Stop() }()

	proxyURL, _ := url.Parse("http://" + srv.Addr())
	client := &http.Client{
		Transport: &http.Transport{
			Proxy:           http.ProxyURL(proxyURL),
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
		},
	}
	resp, err := client.Post(upstream.URL+"/upload", "application/x-www-form-urlencoded", strings.NewReader("a=1"))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.ReadAll(resp.Body)
	_ = resp.Body.Close()

	items, total := capMgr.FilterSummaries(model.FilterQuery{})
	if total != 1 || len(items) != 1 {
		t.Fatalf("expected 1 captured record, got total=%d len=%d", total, len(items))
	}
	rec, ok := capMgr.GetByID(items[0].ID)
	if !ok {
		t.Fatal("failed to load captured record")
	}
	if rec.Connection == nil || rec.Connection.FrontendClientAddr == "" || rec.Connection.FrontendServerAddr == "" || rec.Connection.BackendServerAddr == "" {
		t.Fatalf("expected frontend and backend connection info, got %+v", rec.Connection)
	}
	if rec.TLS == nil || rec.TLS.Version == "" || len(rec.TLS.ClientCipherSuites) == 0 {
		t.Fatalf("expected TLS metadata with client cipher suites, got %+v", rec.TLS)
	}
	if rec.TLS.Certificate == nil || rec.TLS.Certificate.FingerprintSHA1 == "" {
		t.Fatalf("expected upstream server certificate metadata, got %+v", rec.TLS)
	}
	if rec.Timing.ReqStartUs == 0 || rec.Timing.ReqEndUs == 0 || rec.Timing.RespStartUs == 0 || rec.Timing.RespEndUs == 0 {
		t.Fatalf("expected lifecycle microsecond timestamps, got %+v", rec.Timing)
	}
}
