package cert

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Manager manages the Root CA and dynamically issues leaf TLS certificates per host.
type Manager struct {
	mu       sync.RWMutex
	caDir    string
	caCert   *x509.Certificate
	caKey    *rsa.PrivateKey
	caPEM    []byte
	leafKey  *rsa.PrivateKey
	cache    map[string]*tls.Certificate
	maxCache int
}

// NewManager initializes or loads a Root CA from caDir.
func NewManager(caDir string) (*Manager, error) {
	if err := os.MkdirAll(caDir, 0o755); err != nil {
		return nil, err
	}
	m := &Manager{
		caDir:    caDir,
		cache:    make(map[string]*tls.Certificate),
		maxCache: 512,
	}
	if err := m.loadOrCreateCA(); err != nil {
		return nil, err
	}
	leafKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, err
	}
	m.leafKey = leafKey
	return m, nil
}

// CACertPath returns the PEM file path of the Root CA certificate.
func (m *Manager) CACertPath() string {
	return filepath.Join(m.caDir, "askable-ca.crt")
}

// CACertPEM returns the PEM-encoded Root CA certificate bytes.
func (m *Manager) CACertPEM() []byte {
	return m.caPEM
}

// ExportCA copies the Root CA certificate PEM to destPath.
func (m *Manager) ExportCA(destPath string) error {
	return os.WriteFile(destPath, m.caPEM, 0o644)
}

// ExportCAData returns CA certificate bytes for the requested format and suggested file name.
func (m *Manager) ExportCAData(format string) ([]byte, string, error) {
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "crt", "pem", "0", "":
		ext := strings.ToLower(strings.TrimSpace(format))
		if ext == "" || ext == "0" {
			ext = "crt"
		}
		return append([]byte(nil), m.caPEM...), "askable-ca." + ext, nil
	case "p12":
		dir, err := os.MkdirTemp("", "askable-ca-export-")
		if err != nil {
			return nil, "", err
		}
		defer os.RemoveAll(dir)
		certPath := filepath.Join(dir, "ca.crt")
		keyPath := filepath.Join(dir, "ca.key")
		p12Path := filepath.Join(dir, "ca.p12")
		if err := os.WriteFile(certPath, m.caPEM, 0o644); err != nil {
			return nil, "", err
		}
		keyPEM, err := os.ReadFile(filepath.Join(m.caDir, "askable-ca.key"))
		if err != nil {
			return nil, "", err
		}
		if err := os.WriteFile(keyPath, keyPEM, 0o600); err != nil {
			return nil, "", err
		}
		cmd := exec.Command("openssl", "pkcs12", "-export", "-inkey", keyPath, "-in", certPath,
			"-passout", "pass:", "-out", p12Path)
		if out, err := cmd.CombinedOutput(); err != nil {
			return nil, "", fmt.Errorf("export p12 failed: %s: %w", strings.TrimSpace(string(out)), err)
		}
		data, err := os.ReadFile(p12Path)
		return data, "askable-ca.p12", err
	default:
		return nil, "", fmt.Errorf("unsupported certificate format: %s", format)
	}
}

func (m *Manager) loadOrCreateCA() error {
	certPath := filepath.Join(m.caDir, "askable-ca.crt")
	keyPath := filepath.Join(m.caDir, "askable-ca.key")
	legacyCert := filepath.Join(m.caDir, "reqable-go-ca.crt")
	legacyKey := filepath.Join(m.caDir, "reqable-go-ca.key")

	certPEM, errCert := os.ReadFile(certPath)
	keyPEM, errKey := os.ReadFile(keyPath)
	if errCert != nil || errKey != nil {
		if legacyPEM, e1 := os.ReadFile(legacyCert); e1 == nil {
			if legacyKeyPEM, e2 := os.ReadFile(legacyKey); e2 == nil {
				_ = os.WriteFile(certPath, legacyPEM, 0o644)
				_ = os.WriteFile(keyPath, legacyKeyPEM, 0o600)
				certPEM, keyPEM = legacyPEM, legacyKeyPEM
				errCert, errKey = nil, nil
			}
		}
	}
	if errCert == nil && errKey == nil {
		block, _ := pem.Decode(certPEM)
		keyBlock, _ := pem.Decode(keyPEM)
		if block != nil && keyBlock != nil {
			cert, err1 := x509.ParseCertificate(block.Bytes)
			key, err2 := x509.ParsePKCS1PrivateKey(keyBlock.Bytes)
			if err1 == nil && err2 == nil && time.Now().Before(cert.NotAfter) {
				m.caCert = cert
				m.caKey = key
				m.caPEM = certPEM
				return nil
			}
		}
	}

	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   "Askable Root CA",
			Organization: []string{"Askable"},
		},
		NotBefore:             now.Add(-24 * time.Hour),
		NotAfter:              now.AddDate(10, 0, 0),
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
		BasicConstraintsValid: true,
		IsCA:                  true,
		MaxPathLen:            1,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
	if err != nil {
		return err
	}
	parsedCert, err := x509.ParseCertificate(der)
	if err != nil {
		return err
	}

	certOut := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyOut := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(priv)})
	if err := os.WriteFile(certPath, certOut, 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(keyPath, keyOut, 0o600); err != nil {
		return err
	}
	m.caCert = parsedCert
	m.caKey = priv
	m.caPEM = certOut
	return nil
}

// GetCertificateForHost returns a cached or newly signed TLS leaf certificate for host.
func (m *Manager) GetCertificateForHost(host string) (*tls.Certificate, error) {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if host == "" {
		return nil, errors.New("empty host for TLS certificate")
	}

	m.mu.RLock()
	if cached, ok := m.cache[host]; ok {
		m.mu.RUnlock()
		return cached, nil
	}
	m.mu.RUnlock()

	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return nil, err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   host,
			Organization: []string{"Askable"},
		},
		NotBefore:   now.Add(-24 * time.Hour),
		NotAfter:    now.AddDate(1, 0, 0),
		KeyUsage:    x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	if ip := net.ParseIP(host); ip != nil {
		tmpl.IPAddresses = []net.IP{ip}
	} else {
		tmpl.DNSNames = []string{host}
	}

	der, err := x509.CreateCertificate(rand.Reader, tmpl, m.caCert, &m.leafKey.PublicKey, m.caKey)
	if err != nil {
		return nil, fmt.Errorf("sign leaf cert for %s: %w", host, err)
	}
	leafCert, err := x509.ParseCertificate(der)
	if err != nil {
		return nil, err
	}
	tlsCert := &tls.Certificate{
		Certificate: [][]byte{der, m.caCert.Raw},
		PrivateKey:  m.leafKey,
		Leaf:        leafCert,
	}

	m.mu.Lock()
	if len(m.cache) >= m.maxCache {
		// Evict a single entry to bound memory usage.
		for k := range m.cache {
			delete(m.cache, k)
			break
		}
	}
	m.cache[host] = tlsCert
	m.mu.Unlock()
	return tlsCert, nil
}
