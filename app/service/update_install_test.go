package service

import (
	"archive/zip"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestAllowedUpdateURL(t *testing.T) {
	if err := allowedUpdateURL("https://github.com/shiguang-lab/Reqable/releases/download/v1.0.3/Askable-1.0.3-darwin-arm64.zip"); err != nil {
		t.Fatal(err)
	}
	if err := allowedUpdateURL("https://example.com/Askable.zip"); err == nil {
		t.Fatal("expected untrusted host to be rejected")
	}
	if err := allowedUpdateURL("http://github.com/shiguang-lab/Reqable/releases/download/v1.0.3/Askable.zip"); err == nil {
		t.Fatal("expected http update URL to be rejected")
	}
	if err := allowedUpdateURL("https://evil.githubusercontent.com/Askable.zip"); err == nil {
		t.Fatal("expected arbitrary githubusercontent subdomain to be rejected")
	}
	if err := allowedUpdateURL("https://github.com/shiguang-lab/Reqable/releases/download/../../evil/Askable.zip"); err == nil {
		t.Fatal("expected path traversal in update URL to be rejected")
	}
	if _, err := safeUpdateSubdir(t.TempDir(), "../../etc"); err == nil {
		t.Fatal("expected path traversal in update version to be rejected")
	}
}

func TestDownloadAndVerifyUpdate(t *testing.T) {
	body := []byte("askable-update-bytes")
	sum := sha256.Sum256(body)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(body)
	}))
	defer server.Close()

	dir := t.TempDir()
	dest := filepath.Join(dir, "Askable.zip")
	if err := downloadUpdateFile(server.Client(), server.URL, dest, nil); err == nil {
		t.Fatal("expected non-GitHub test URL to be rejected before download")
	}
	if err := fetchUpdateFile(server.Client(), server.URL, dest, nil); err != nil {
		t.Fatal(err)
	}
	if err := verifyUpdateSHA256(dest, hex.EncodeToString(sum[:])); err != nil {
		t.Fatal(err)
	}
	if err := verifyUpdateSHA256(dest, "00"); err == nil {
		t.Fatal("expected checksum mismatch")
	}
	if err := verifyUpdateSHA256(dest, ""); err == nil {
		t.Fatal("expected missing checksum to fail")
	}
}

func TestExtractUpdateArchiveRejectsZipSlip(t *testing.T) {
	dir := t.TempDir()
	archive := filepath.Join(dir, "bad.zip")
	file, err := os.Create(archive)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	entry, err := writer.Create("../escape.txt")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write([]byte("nope")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	if err := extractUpdateArchive(archive, filepath.Join(dir, "staging")); err == nil {
		t.Fatal("expected zip slip to be rejected")
	}
}

func TestExtractDarwinAppArchive(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("darwin archive layout")
	}
	dir := t.TempDir()
	archive := filepath.Join(dir, "Askable.zip")
	file, err := os.Create(archive)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	entry, err := writer.Create("Askable.app/Contents/MacOS/Askable")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write([]byte("binary")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	staging := filepath.Join(dir, "staging")
	if err := extractUpdateArchive(archive, staging); err != nil {
		t.Fatal(err)
	}
	payload, err := stagedUpdatePayload(staging)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(payload) != "Askable.app" {
		t.Fatalf("payload = %s", payload)
	}
}

func TestVerifyUpdateSignature(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	prev := DefaultUpdatePublicKeys
	DefaultUpdatePublicKeys = map[string]string{"k1": base64.RawURLEncoding.EncodeToString(pub)}
	t.Cleanup(func() { DefaultUpdatePublicKeys = prev })

	sha := "abcdef1234"
	sig := base64.RawURLEncoding.EncodeToString(ed25519.Sign(priv, []byte("1.2.0|darwin|arm64|"+sha)))
	if err := verifyUpdateSignature("1.2.0", "darwin", "arm64", sha, sig, "k1"); err != nil {
		t.Fatalf("expected valid signature, got %v", err)
	}
	if err := verifyUpdateSignature("1.2.0", "darwin", "arm64", "tampered", sig, "k1"); err == nil {
		t.Fatal("expected tampered hash to fail signature verification")
	}
	if err := verifyUpdateSignature("1.2.0", "darwin", "arm64", sha, "", "k1"); err == nil {
		t.Fatal("expected missing signature to fail when public keys are pinned")
	}
}
