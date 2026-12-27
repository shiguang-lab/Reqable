package entitlement

import (
	"crypto"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	expectedIssuer   = "https://shiguanglab.com"
	expectedAudience = "askable-desktop"
	oauthAudience    = "askable"
	defaultJWKSURL   = "https://shiguanglab.com/.well-known/sg-identity-jwks.json"
	clockSkewGrace   = 5 * time.Minute
)

// DefaultPublicKeys maps kid -> base64url-encoded Ed25519 public key (for billing-service license_token).
var DefaultPublicKeys = map[string]string{
	"sg-billing-ed25519-v1": "jfyLxIqM2B3Xk2DkPMJJMvd7Rn-lcLkISGvGlQfzbPA",
}

// DefaultRSAPublicJWK is the live production RSA public key from https://shiguanglab.com/.well-known/sg-identity-jwks.json.
const DefaultRSAPublicJWK = `{"alg":"RS256","e":"AQAB","kid":"sg-auth-2026-01","kty":"RSA","n":"oilY6k8PNLkDIAtApyKSu7m7TXhnbdS81lfE6jtgoS1Syqzf8e9BOwLtxDl1VuKqV2fdFCW1-RNCWoAzFj7NN2hLu5XVPoAdfjgMN2iXODWwyMhSiCpIHa6M98A7UkRHezy5tJIkttcqNVD5Sziv1kJyKzVYKfADnnY1w65mHt12JKeJtx7ze9G57B_HcXzDWe21gxkc1QOyUpJVIl_su-v3MR3puxdDYD5M0UNCSryfUia4w80Hq8aN4A5FVpyHn-42VJ2B6XxO0KjfU2eELkb2jk1B9P75Qnd64HEwbSp_GjiIzZD1dTPlvQVcyjXqK8KkqnGcjH0dDYUr6qbRewpt7SrneCBq1AQ6Svc9jiyyrEVfcTH90VWsZEluKdrXrmKzz8VtvD5fiFfMSkHq-Ur6S92Knb8lEdItAatqaLNo5NA4hKhUIh7tNOHnEaaeVsqVVQL6QTzesSAgePylrIk0ijTFekyhScOoJUrdU2hTgEtUWCwPK7G1xYX0VGaL","use":"sig"}`

// LicenseClaims represents the verified payload of a server-signed license_token or OAuth access_token.
type LicenseClaims struct {
	Issuer        string          `json:"iss"`
	Audience      any             `json:"aud"`
	Subject       string          `json:"sub"`
	DeviceID      string          `json:"device_id,omitempty"`
	Plan          string          `json:"plan,omitempty"`
	Source        string          `json:"source,omitempty"`
	PlanExpiresAt int64           `json:"plan_expires_at,omitempty"`
	Entitlements  []string        `json:"entitlements,omitempty"`
	Roles         []string        `json:"roles,omitempty"`
	Features      map[string]bool `json:"features,omitempty"`
	Quotas        map[string]int  `json:"quotas,omitempty"`
	IssuedAt      int64           `json:"iat"`
	ExpiresAt     int64           `json:"exp"`
}

type tokenHeader struct {
	Alg string `json:"alg"`
	Typ string `json:"typ,omitempty"`
	Kid string `json:"kid"`
}

type jwkItem struct {
	Kty string `json:"kty"`
	Alg string `json:"alg"`
	Kid string `json:"kid"`
	Use string `json:"use"`
	N   string `json:"n"`
	E   string `json:"e"`
}

type jwksPayload struct {
	Keys []jwkItem `json:"keys"`
}

// Verifier verifies EdDSA (Ed25519) or RS256-signed tokens against built-in and JWKS-refreshed keys,
// and guards against system clock rollback.
type Verifier struct {
	mu       sync.RWMutex
	edKeys   map[string]ed25519.PublicKey
	rsaKeys  map[string]*rsa.PublicKey
	jwksURL  string
	deviceID string
	dataDir  string
	now      func() time.Time
}

// NewVerifier creates a Verifier preloaded with the production shiguanglab.com RS256 public key.
func NewVerifier(dataDir string) *Verifier {
	edKeys := make(map[string]ed25519.PublicKey, len(DefaultPublicKeys))
	for kid, raw := range DefaultPublicKeys {
		if b, err := base64.RawURLEncoding.DecodeString(raw); err == nil && len(b) == ed25519.PublicKeySize {
			edKeys[kid] = ed25519.PublicKey(b)
		}
	}
	rsaKeys := make(map[string]*rsa.PublicKey)
	var item jwkItem
	if err := json.Unmarshal([]byte(DefaultRSAPublicJWK), &item); err == nil {
		if pub, err := parseRSAJWK(item); err == nil && item.Kid != "" {
			rsaKeys[item.Kid] = pub
		}
	}
	return &Verifier{
		edKeys:   edKeys,
		rsaKeys:  rsaKeys,
		jwksURL:  defaultJWKSURL,
		deviceID: DeviceID(),
		dataDir:  dataDir,
		now:      time.Now,
	}
}

// SetPublicKeys overrides the trusted Ed25519 public keys (primarily for tests/key rotation).
func (v *Verifier) SetPublicKeys(keys map[string]ed25519.PublicKey) {
	v.mu.Lock()
	v.edKeys = keys
	v.mu.Unlock()
}

// SetRSAPublicKeys overrides the trusted RS256 public keys (primarily for tests/key rotation).
func (v *Verifier) SetRSAPublicKeys(keys map[string]*rsa.PublicKey) {
	v.mu.Lock()
	v.rsaKeys = keys
	v.mu.Unlock()
}

// RefreshJWKS fetches the latest public keys from shiguanglab.com/.well-known/sg-identity-jwks.json.
func (v *Verifier) RefreshJWKS() error {
	if v.jwksURL == "" {
		return nil
	}
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Get(v.jwksURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("jwks HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if err != nil {
		return err
	}
	var set jwksPayload
	if err := json.Unmarshal(body, &set); err != nil {
		return err
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	for _, k := range set.Keys {
		if k.Kty == "RSA" && k.Kid != "" {
			if pub, err := parseRSAJWK(k); err == nil {
				v.rsaKeys[k.Kid] = pub
			}
		}
	}
	return nil
}

// Verify parses and validates an EdDSA or RS256-signed compact JWT token.
func (v *Verifier) Verify(token string) (LicenseClaims, error) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 3 {
		return LicenseClaims{}, errors.New("invalid license token format")
	}
	hdrRaw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return LicenseClaims{}, fmt.Errorf("invalid header: %w", err)
	}
	var hdr tokenHeader
	if err := json.Unmarshal(hdrRaw, &hdr); err != nil {
		return LicenseClaims{}, fmt.Errorf("invalid header json: %w", err)
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return LicenseClaims{}, fmt.Errorf("invalid signature encoding: %w", err)
	}
	signingInput := []byte(parts[0] + "." + parts[1])

	switch strings.ToUpper(hdr.Alg) {
	case "EDDSA":
		v.mu.RLock()
		pub, ok := v.edKeys[hdr.Kid]
		v.mu.RUnlock()
		if !ok || len(pub) != ed25519.PublicKeySize {
			return LicenseClaims{}, fmt.Errorf("unknown ed25519 kid: %s", hdr.Kid)
		}
		if !ed25519.Verify(pub, signingInput, sig) {
			return LicenseClaims{}, errors.New("license signature verification failed")
		}
	case "RS256":
		v.mu.RLock()
		pub, ok := v.rsaKeys[hdr.Kid]
		v.mu.RUnlock()
		if !ok || pub == nil {
			return LicenseClaims{}, fmt.Errorf("unknown rsa kid: %s", hdr.Kid)
		}
		digest := sha256.Sum256(signingInput)
		if err := rsa.VerifyPKCS1v15(pub, crypto.SHA256, digest[:], sig); err != nil {
			return LicenseClaims{}, errors.New("rsa signature verification failed")
		}
	default:
		return LicenseClaims{}, fmt.Errorf("unsupported alg: %s", hdr.Alg)
	}

	payloadRaw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return LicenseClaims{}, fmt.Errorf("invalid payload encoding: %w", err)
	}
	var claims LicenseClaims
	if err := json.Unmarshal(payloadRaw, &claims); err != nil {
		return LicenseClaims{}, fmt.Errorf("invalid payload json: %w", err)
	}
	if claims.Issuer != expectedIssuer {
		return LicenseClaims{}, fmt.Errorf("unexpected issuer: %s", claims.Issuer)
	}
	if !audienceMatches(claims.Audience, expectedAudience, oauthAudience) {
		return LicenseClaims{}, fmt.Errorf("unexpected audience: %v", claims.Audience)
	}
	if claims.Subject == "" {
		return LicenseClaims{}, errors.New("missing subject")
	}
	if claims.DeviceID != "" && claims.DeviceID != v.deviceID {
		return LicenseClaims{}, errors.New("device fingerprint mismatch")
	}

	nowUnix := v.now().Unix()
	if claims.ExpiresAt <= 0 || nowUnix > claims.ExpiresAt {
		return LicenseClaims{}, errors.New("license token expired")
	}
	if claims.IssuedAt > nowUnix+int64(clockSkewGrace.Seconds()) {
		return LicenseClaims{}, errors.New("license token issued in the future")
	}
	if err := v.checkAndAdvanceClock(nowUnix); err != nil {
		return LicenseClaims{}, err
	}
	return claims, nil
}

func parseRSAJWK(item jwkItem) (*rsa.PublicKey, error) {
	nBytes, err := base64.RawURLEncoding.DecodeString(item.N)
	if err != nil || len(nBytes) == 0 {
		return nil, errors.New("invalid rsa modulus")
	}
	eBytes, err := base64.RawURLEncoding.DecodeString(item.E)
	if err != nil || len(eBytes) == 0 {
		return nil, errors.New("invalid rsa exponent")
	}
	var e int
	for _, b := range eBytes {
		e = (e << 8) | int(b)
	}
	if e <= 1 {
		return nil, errors.New("invalid rsa exponent value")
	}
	return &rsa.PublicKey{
		N: new(big.Int).SetBytes(nBytes),
		E: e,
	}, nil
}

func audienceMatches(raw any, allowed ...string) bool {
	has := func(s string) bool {
		for _, a := range allowed {
			if s == a {
				return true
			}
		}
		return false
	}
	switch v := raw.(type) {
	case string:
		return has(v)
	case []any:
		for _, item := range v {
			if s, ok := item.(string); ok && has(s) {
				return true
			}
		}
	}
	return false
}

// ObserveServerTime advances the local monotonic entitlement clock from an authoritative server timestamp.
func (v *Verifier) ObserveServerTime(serverUnix int64) {
	if v == nil || serverUnix <= 0 || v.dataDir == "" {
		return
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	clockPath := filepath.Join(v.dataDir, ".entitlement_clock")
	if data, err := os.ReadFile(clockPath); err == nil {
		if lastUnix, ok := v.parseSignedTimestamp(string(data)); ok && serverUnix <= lastUnix {
			return
		}
	}
	_ = os.WriteFile(clockPath, []byte(v.formatSignedTimestamp(serverUnix)), 0o600)
}

// LastObservedUnix returns the highest trusted timestamp previously recorded (0 if unavailable).
func (v *Verifier) LastObservedUnix() int64 {
	if v == nil || v.dataDir == "" {
		return 0
	}
	v.mu.Lock()
	defer v.mu.Unlock()
	clockPath := filepath.Join(v.dataDir, ".entitlement_clock")
	data, err := os.ReadFile(clockPath)
	if err != nil {
		return 0
	}
	lastUnix, ok := v.parseSignedTimestamp(string(data))
	if !ok || lastUnix <= 0 {
		return 0
	}
	return lastUnix
}

// checkAndAdvanceClock detects system clock rollback against an HMAC-protected timestamp file.
func (v *Verifier) checkAndAdvanceClock(nowUnix int64) error {
	if v.dataDir == "" {
		return nil
	}
	clockPath := filepath.Join(v.dataDir, ".entitlement_clock")
	if data, err := os.ReadFile(clockPath); err == nil {
		if lastUnix, ok := v.parseSignedTimestamp(string(data)); ok {
			if nowUnix < lastUnix-int64(clockSkewGrace.Seconds()) {
				return errors.New("system clock rollback detected")
			}
			if nowUnix <= lastUnix {
				return nil
			}
		}
	}
	_ = os.WriteFile(clockPath, []byte(v.formatSignedTimestamp(nowUnix)), 0o600)
	return nil
}

func (v *Verifier) formatSignedTimestamp(ts int64) string {
	msg := strconv.FormatInt(ts, 10)
	mac := hmac.New(sha256.New, []byte(v.deviceID))
	mac.Write([]byte(msg))
	return msg + "." + hex.EncodeToString(mac.Sum(nil))
}

func (v *Verifier) parseSignedTimestamp(raw string) (int64, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ".")
	if len(parts) != 2 {
		return 0, false
	}
	ts, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil {
		return 0, false
	}
	mac := hmac.New(sha256.New, []byte(v.deviceID))
	mac.Write([]byte(parts[0]))
	expected := hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return 0, false
	}
	return ts, true
}
