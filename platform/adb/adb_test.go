package adb

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"strings"
	"testing"
	"time"
)

func TestParseDevices(t *testing.T) {
	out := `List of devices attached
582QUGHQ224P2          device usb:17825792X product:Meizu_22_CN model:MEIZU_22 device:Meizu22 transport_id:2
emulator-5554          offline
`
	devices := parseDevices(out)
	if len(devices) != 2 {
		t.Fatalf("want 2 devices, got %d", len(devices))
	}
	if devices[0].Serial != "582QUGHQ224P2" || devices[0].State != "device" {
		t.Fatalf("unexpected first device: %+v", devices[0])
	}
	if !strings.Contains(devices[0].Name, "582QUGHQ224P2") {
		t.Fatalf("name should include serial: %s", devices[0].Name)
	}
	if devices[1].State != "offline" {
		t.Fatalf("want offline, got %s", devices[1].State)
	}
}

func TestSubjectHashOld(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 1024)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "Askable Test CA"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		IsCA:         true,
		KeyUsage:     x509.KeyUsageCertSign,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	hash, err := SubjectHashOld(pemBytes)
	if err != nil {
		t.Fatal(err)
	}
	if len(hash) != 8 {
		t.Fatalf("hash length want 8, got %q", hash)
	}
}
