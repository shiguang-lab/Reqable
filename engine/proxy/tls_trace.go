package proxy

import (
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/engine/model"
)

type connMetaCtxKey struct{}
type upstreamTraceCtxKey struct{}

// connMeta tracks the accepted frontend TCP connection across requests on that connection.
type connMeta struct {
	id            int64
	connectedAtUs int64
	localAddr     string
	remoteAddr    string
}

func withConnMeta(ctx context.Context, meta *connMeta) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	if meta == nil {
		return ctx
	}
	return context.WithValue(ctx, connMetaCtxKey{}, meta)
}

func connMetaFromContext(ctx context.Context) *connMeta {
	if ctx == nil {
		return nil
	}
	meta, _ := ctx.Value(connMetaCtxKey{}).(*connMeta)
	return meta
}

func (s *Server) newConnMeta(conn net.Conn) *connMeta {
	if s == nil {
		return nil
	}
	var localAddr, remoteAddr string
	if conn != nil {
		if conn.LocalAddr() != nil {
			localAddr = conn.LocalAddr().String()
		}
		if conn.RemoteAddr() != nil {
			remoteAddr = conn.RemoteAddr().String()
		}
	}
	return &connMeta{
		id:            s.nextConnID.Add(1),
		connectedAtUs: time.Now().UnixMicro(),
		localAddr:     localAddr,
		remoteAddr:    remoteAddr,
	}
}

func (s *Server) connContext(ctx context.Context, c net.Conn) context.Context {
	if existing := connMetaFromContext(ctx); existing != nil {
		return ctx
	}
	return withConnMeta(ctx, s.newConnMeta(c))
}

// upstreamCaptureTrace collects backend socket addresses and upstream TLS certificate state.
type upstreamCaptureTrace struct {
	mu                sync.Mutex
	backendLocalAddr  string
	backendRemoteAddr string
	tlsVersion        uint16
	cipherSuite       uint16
	alpn              string
	serverName        string
	peerCert          *x509.Certificate
}

func withUpstreamTrace(ctx context.Context, tr *upstreamCaptureTrace) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	if tr == nil {
		return ctx
	}
	return context.WithValue(ctx, upstreamTraceCtxKey{}, tr)
}

func upstreamTraceFromContext(ctx context.Context) *upstreamCaptureTrace {
	if ctx == nil {
		return nil
	}
	tr, _ := ctx.Value(upstreamTraceCtxKey{}).(*upstreamCaptureTrace)
	return tr
}

func (t *upstreamCaptureTrace) setAddrs(localAddr, remoteAddr string) {
	if t == nil {
		return
	}
	t.mu.Lock()
	if localAddr != "" {
		t.backendLocalAddr = localAddr
	}
	if remoteAddr != "" {
		t.backendRemoteAddr = remoteAddr
	}
	t.mu.Unlock()
}

func (t *upstreamCaptureTrace) setTLSState(version, cipher uint16, alpn, serverName string, certs []*x509.Certificate) {
	if t == nil {
		return
	}
	t.mu.Lock()
	if version != 0 {
		t.tlsVersion = version
	}
	if cipher != 0 {
		t.cipherSuite = cipher
	}
	if alpn != "" {
		t.alpn = alpn
	}
	if serverName != "" {
		t.serverName = serverName
	}
	if len(certs) > 0 && certs[0] != nil {
		t.peerCert = certs[0]
	}
	t.mu.Unlock()
}

func (t *upstreamCaptureTrace) snapshot() (localAddr, remoteAddr string, cert *x509.Certificate) {
	if t == nil {
		return "", "", nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.backendLocalAddr, t.backendRemoteAddr, t.peerCert
}

func frontendServerAddrFromReq(r *http.Request, meta *connMeta) string {
	if meta != nil && meta.localAddr != "" {
		return meta.localAddr
	}
	if r != nil {
		if la, ok := r.Context().Value(http.LocalAddrContextKey).(net.Addr); ok && la != nil {
			return la.String()
		}
	}
	return ""
}

func isGREASE(id uint16) bool {
	return (id&0x0f0f) == 0x0a0a && (id>>8) == (id&0xff)
}

func formatCipherSuiteName(id uint16) string {
	if id == 0 {
		return ""
	}
	raw := tls.CipherSuiteName(id)
	if strings.HasPrefix(raw, "0x") {
		return raw
	}
	// TLS 1.3 cipher suites keep TLS_* naming; TLS 1.2 suites convert to OpenSSL-style dashes.
	if strings.HasPrefix(raw, "TLS_AES_") || strings.HasPrefix(raw, "TLS_CHACHA20_") {
		return raw
	}
	s := strings.TrimPrefix(raw, "TLS_")
	s = strings.ReplaceAll(s, "_WITH_", "-")
	s = strings.ReplaceAll(s, "AES_128", "AES128")
	s = strings.ReplaceAll(s, "AES_256", "AES256")
	s = strings.ReplaceAll(s, "_", "-")
	return s
}

func cipherSuiteNames(ids []uint16) []string {
	if len(ids) == 0 {
		return nil
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if isGREASE(id) {
			continue
		}
		if name := formatCipherSuiteName(id); name != "" {
			out = append(out, name)
		}
	}
	return out
}

func buildCertNameInfo(name pkix.Name) model.CertNameInfo {
	return model.CertNameInfo{
		CommonName:         name.CommonName,
		Country:            strings.Join(name.Country, ", "),
		Province:           strings.Join(name.Province, ", "),
		Locality:           strings.Join(name.Locality, ", "),
		Organization:       strings.Join(name.Organization, ", "),
		OrganizationalUnit: strings.Join(name.OrganizationalUnit, ", "),
	}
}

func formatColonHex(sum []byte) string {
	parts := make([]string, len(sum))
	for i, b := range sum {
		parts[i] = fmt.Sprintf("%02X", b)
	}
	return strings.Join(parts, ":")
}

func formatSignatureAlgorithm(alg x509.SignatureAlgorithm) string {
	switch alg {
	case x509.MD5WithRSA:
		return "md5WithRSAEncryption"
	case x509.SHA1WithRSA:
		return "sha1WithRSAEncryption"
	case x509.SHA256WithRSA:
		return "sha256WithRSAEncryption"
	case x509.SHA384WithRSA:
		return "sha384WithRSAEncryption"
	case x509.SHA512WithRSA:
		return "sha512WithRSAEncryption"
	case x509.SHA256WithRSAPSS, x509.SHA384WithRSAPSS, x509.SHA512WithRSAPSS:
		return "rsassaPss"
	case x509.ECDSAWithSHA1:
		return "ecdsa-with-SHA1"
	case x509.ECDSAWithSHA256:
		return "ecdsa-with-SHA256"
	case x509.ECDSAWithSHA384:
		return "ecdsa-with-SHA384"
	case x509.ECDSAWithSHA512:
		return "ecdsa-with-SHA512"
	case x509.PureEd25519:
		return "PureEd25519"
	default:
		if alg == x509.UnknownSignatureAlgorithm {
			return ""
		}
		return alg.String()
	}
}

// BackfillServerCertInfo populates Version and SignatureAlgorithm from PEM for legacy persisted records.
func BackfillServerCertInfo(info *model.ServerCertInfo) {
	if info == nil || (info.Version > 0 && info.SignatureAlgorithm != "") || info.PEM == "" {
		return
	}
	block, _ := pem.Decode([]byte(info.PEM))
	if block == nil {
		return
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return
	}
	if info.Version == 0 {
		info.Version = cert.Version
	}
	if info.SignatureAlgorithm == "" {
		info.SignatureAlgorithm = formatSignatureAlgorithm(cert.SignatureAlgorithm)
	}
}

func buildServerCertInfo(cert *x509.Certificate) *model.ServerCertInfo {
	if cert == nil {
		return nil
	}
	s1 := sha1.Sum(cert.Raw)
	s256 := sha256.Sum256(cert.Raw)
	serial := ""
	if cert.SerialNumber != nil {
		serial = strings.ToUpper(cert.SerialNumber.Text(16))
	}
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: cert.Raw})
	return &model.ServerCertInfo{
		Subject:            buildCertNameInfo(cert.Subject),
		Issuer:             buildCertNameInfo(cert.Issuer),
		Version:            cert.Version,
		SignatureAlgorithm: formatSignatureAlgorithm(cert.SignatureAlgorithm),
		NotBeforeMs:        cert.NotBefore.UnixMilli(),
		NotAfterMs:         cert.NotAfter.UnixMilli(),
		FingerprintSHA1:    formatColonHex(s1[:]),
		FingerprintSHA256:  formatColonHex(s256[:]),
		SerialNumber:       serial,
		DNSNames:           append([]string(nil), cert.DNSNames...),
		PEM:                string(pemBytes),
	}
}
