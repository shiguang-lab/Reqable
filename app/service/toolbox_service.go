package service

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/md5"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/sha512"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"hash"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/askable/askable/app/entitlement"
)

// ToolboxResult is the standardized output of a toolbox operation.
type ToolboxResult struct {
	Output string `json:"output"`
	Error  string `json:"error,omitempty"`
	Meta   string `json:"meta,omitempty"`
}

// ToolboxService implements local encoding, hashing, encryption and generator utilities.
type ToolboxService struct {
	entitlement *entitlement.Manager
}

// NewToolboxService constructs a ToolboxService.
func NewToolboxService() *ToolboxService { return &ToolboxService{} }

// SetEntitlement attaches the entitlement manager for advanced crypto tool gating.
func (s *ToolboxService) SetEntitlement(mgr *entitlement.Manager) {
	s.entitlement = mgr
}

// Hash computes a digest for the requested algorithm.
func (s *ToolboxService) Hash(algorithm, input string) ToolboxResult {
	h, err := newHash(algorithm)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	_, _ = h.Write([]byte(input))
	sum := h.Sum(nil)
	return ToolboxResult{Output: hex.EncodeToString(sum), Meta: fmt.Sprintf("%s · %d bits", algorithm, len(sum)*8)}
}

// Hmac computes an HMAC digest for the requested algorithm.
func (s *ToolboxService) Hmac(algorithm, key, input string) ToolboxResult {
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureToolboxAdvanced); err != nil {
			return ToolboxResult{Error: err.Error()}
		}
	}
	fn, err := newHashFunc(algorithm)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	mac := hmac.New(fn, []byte(key))
	_, _ = mac.Write([]byte(input))
	sum := mac.Sum(nil)
	return ToolboxResult{Output: hex.EncodeToString(sum), Meta: fmt.Sprintf("HMAC-%s · %d bits", algorithm, len(sum)*8)}
}

// Transform encodes or decodes Base64, URL, JSON escape sequences, and Unicode escapes.
func (s *ToolboxService) Transform(operation, algorithm, input string) ToolboxResult {
	op := strings.ToLower(strings.TrimSpace(operation))
	alg := strings.ToLower(strings.TrimSpace(algorithm))
	var out string
	var err error
	switch alg {
	case "base64":
		if op == "encode" {
			out = base64.StdEncoding.EncodeToString([]byte(input))
		} else {
			var data []byte
			data, err = base64.StdEncoding.DecodeString(strings.TrimSpace(input))
			out = string(data)
		}
	case "base64url":
		if op == "encode" {
			out = base64.RawURLEncoding.EncodeToString([]byte(input))
		} else {
			var data []byte
			sTrim := strings.TrimSpace(input)
			data, err = base64.RawURLEncoding.DecodeString(sTrim)
			if err != nil {
				data, err = base64.URLEncoding.DecodeString(sTrim)
			}
			out = string(data)
		}
	case "hex":
		if op == "encode" {
			out = hex.EncodeToString([]byte(input))
		} else {
			var data []byte
			data, err = hex.DecodeString(strings.TrimSpace(input))
			out = string(data)
		}
	case "url":
		if op == "encode" {
			out = url.QueryEscape(input)
		} else {
			out, err = url.QueryUnescape(strings.TrimSpace(input))
		}
	case "json转义", "json":
		if op == "encode" {
			quoted := strconv.Quote(input)
			out = strings.TrimSuffix(strings.TrimPrefix(quoted, "\""), "\"")
		} else {
			out, err = strconv.Unquote("\"" + input + "\"")
		}
	case "unicode":
		if op == "encode" {
			out = encodeUnicodeEscapes(input)
		} else {
			out, err = strconv.Unquote("\"" + strings.ReplaceAll(input, "\\U", "\\u") + "\"")
		}
	default:
		err = fmt.Errorf("unknown transform: %s", algorithm)
	}
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	return ToolboxResult{Output: out, Meta: algorithm + " · " + op}
}

// AES encrypts or decrypts using the AES modes exposed in the Askable menu.
func (s *ToolboxService) AES(operation, algorithm, key, iv, input, outputEncoding string) ToolboxResult {
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureToolboxAdvanced); err != nil {
			return ToolboxResult{Error: err.Error()}
		}
	}
	op := strings.ToLower(strings.TrimSpace(operation))
	alg := strings.ToUpper(strings.TrimSpace(algorithm))
	alg = strings.TrimPrefix(alg, "AES - ")
	alg = strings.TrimSpace(alg)
	if alg == "SIC" {
		alg = "CTR"
	}
	keyBytes, derived := deriveAESKey(key)
	meta := fmt.Sprintf("AES-%s · key %d bits", alg, len(keyBytes)*8)
	if derived {
		meta += "（口令经 SHA-256 派生）"
	}

	var data []byte
	var err error
	if op == "decrypt" {
		data, err = decodeToolboxInput(input, outputEncoding)
	} else {
		data = []byte(input)
	}
	if err != nil {
		return ToolboxResult{Error: err.Error(), Meta: meta}
	}

	var out []byte
	switch alg {
	case "GCM":
		out, err = aesGCM(op, keyBytes, []byte(iv), data)
	case "ECB":
		out, err = aesECB(op, keyBytes, data)
	case "CBC", "CFB", "CTR", "OFB":
		out, err = aesMode(op, alg, keyBytes, []byte(iv), data)
	default:
		return ToolboxResult{Error: "不支持的 AES 模式: " + alg, Meta: meta}
	}
	if err != nil {
		return ToolboxResult{Error: err.Error(), Meta: meta}
	}
	if op == "encrypt" {
		return ToolboxResult{Output: encodeToolboxOutput(out, outputEncoding), Meta: meta}
	}
	if !utf8.Valid(out) {
		return ToolboxResult{Output: hex.EncodeToString(out), Meta: meta + " · 二进制结果以 HEX 显示"}
	}
	return ToolboxResult{Output: string(out), Meta: meta}
}

func (s *ToolboxService) requireAdvanced() error {
	if s.entitlement == nil {
		return nil
	}
	return s.entitlement.RequireFeature(entitlement.FeatureToolboxAdvanced)
}

// GenerateRSA creates an RSA key pair as PEM text.
func (s *ToolboxService) GenerateRSA(bits int) ToolboxResult {
	if err := s.requireAdvanced(); err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	if bits != 2048 && bits != 4096 {
		return ToolboxResult{Error: "RSA 位数仅支持 2048 或 4096"}
	}
	key, err := rsa.GenerateKey(rand.Reader, bits)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	priv, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	pub, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	out := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pub})) +
		string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: priv}))
	return ToolboxResult{Output: out, Meta: fmt.Sprintf("RSA %d", bits)}
}

// RSACrypt encrypts with a public PEM or decrypts with a private PEM using RSA-OAEP SHA-256.
func (s *ToolboxService) RSACrypt(operation, pemText, input string) ToolboxResult {
	if err := s.requireAdvanced(); err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	block, _ := pem.Decode([]byte(pemText))
	if block == nil {
		return ToolboxResult{Error: "PEM 解析失败"}
	}
	op := strings.ToLower(strings.TrimSpace(operation))
	if op == "encrypt" {
		pubAny, err := x509.ParsePKIXPublicKey(block.Bytes)
		if err != nil {
			return ToolboxResult{Error: err.Error()}
		}
		pub, ok := pubAny.(*rsa.PublicKey)
		if !ok {
			return ToolboxResult{Error: "不是 RSA 公钥"}
		}
		out, err := rsa.EncryptOAEP(sha256.New(), rand.Reader, pub, []byte(input), nil)
		if err != nil {
			return ToolboxResult{Error: err.Error()}
		}
		return ToolboxResult{Output: base64.StdEncoding.EncodeToString(out), Meta: "RSA-OAEP"}
	}
	privAny, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	priv, ok := privAny.(*rsa.PrivateKey)
	if !ok {
		return ToolboxResult{Error: "不是 RSA 私钥"}
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(input))
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	out, err := rsa.DecryptOAEP(sha256.New(), rand.Reader, priv, raw, nil)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	return ToolboxResult{Output: string(out), Meta: "RSA-OAEP"}
}

// JWTSign creates an HMAC JWT.
func (s *ToolboxService) JWTSign(alg, secret, headerJSON, payloadJSON string) ToolboxResult {
	if err := s.requireAdvanced(); err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	header := base64.RawURLEncoding.EncodeToString([]byte(headerJSON))
	payload := base64.RawURLEncoding.EncodeToString([]byte(payloadJSON))
	sig, err := jwtHMAC(alg, secret, header+"."+payload)
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	return ToolboxResult{Output: header + "." + payload + "." + sig, Meta: alg}
}

// JWTVerify checks an HMAC JWT signature.
func (s *ToolboxService) JWTVerify(token, secret string) ToolboxResult {
	if err := s.requireAdvanced(); err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	token = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(token), "Bearer "))
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return ToolboxResult{Error: "JWT 必须包含 3 段"}
	}
	headerRaw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return ToolboxResult{Error: "JWT header 无法解码"}
	}
	alg := "HS256"
	var header struct {
		Alg string `json:"alg"`
	}
	if json.Unmarshal(headerRaw, &header) == nil && header.Alg != "" {
		alg = header.Alg
	}
	sig, err := jwtHMAC(alg, secret, parts[0]+"."+parts[1])
	if err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	if hmac.Equal([]byte(sig), []byte(parts[2])) {
		return ToolboxResult{Output: "valid", Meta: alg}
	}
	return ToolboxResult{Output: "invalid", Meta: alg}
}

func jwtHMAC(alg, secret, signingInput string) (string, error) {
	var fn func() hash.Hash
	switch strings.ToUpper(strings.TrimSpace(alg)) {
	case "HS256":
		fn = sha256.New
	case "HS384":
		fn = sha512.New384
	case "HS512":
		fn = sha512.New
	default:
		return "", fmt.Errorf("unsupported jwt alg: %s", alg)
	}
	mac := hmac.New(fn, []byte(secret))
	_, _ = mac.Write([]byte(signingInput))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

// UUID generates a random RFC 4122 version 4 UUID.
func (s *ToolboxService) UUID() ToolboxResult {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return ToolboxResult{Error: err.Error()}
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	hexText := hex.EncodeToString(b[:])
	id := fmt.Sprintf("%s-%s-%s-%s-%s", hexText[0:8], hexText[8:12], hexText[12:16], hexText[16:20], hexText[20:32])
	return ToolboxResult{Output: id, Meta: "UUID v4"}
}

// ParseTimestamp converts between Unix timestamps and human-readable dates.
func (s *ToolboxService) ParseTimestamp(value string) ToolboxResult {
	value = strings.TrimSpace(value)
	if value == "" {
		return ToolboxResult{Error: "请输入时间戳或日期"}
	}
	seconds, err := strconv.ParseInt(value, 10, 64)
	if err == nil {
		unit := "秒"
		switch {
		case seconds > 1e17:
			seconds /= 1e9
			unit = "纳秒"
		case seconds > 1e14:
			seconds /= 1e6
			unit = "微秒"
		case seconds > 1e11:
			seconds /= 1e3
			unit = "毫秒"
		}
		t := time.Unix(seconds, 0)
		return ToolboxResult{
			Output: t.Local().Format("2006-01-02 15:04:05") + "\n" + t.UTC().Format("2006-01-02T15:04:05Z"),
			Meta:   fmt.Sprintf("识别为 Unix %s时间戳：%d", unit, seconds),
		}
	}
	layouts := []string{
		time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05", "2006-01-02",
		"2006/01/02 15:04:05", "2006-01-02T15:04:05",
	}
	for _, layout := range layouts {
		if t, pErr := time.ParseInLocation(layout, value, time.Local); pErr == nil {
			return ToolboxResult{
				Output: fmt.Sprintf("秒: %d\n毫秒: %d\n微秒: %d\nUTC: %s", t.Unix(), t.UnixMilli(), t.UnixMicro(), t.UTC().Format(time.RFC3339)),
				Meta:   "日期已解析为 Unix 时间戳",
			}
		}
	}
	return ToolboxResult{Error: "无法识别时间戳或日期格式"}
}

func newHashFunc(algorithm string) (func() hash.Hash, error) {
	switch strings.ToUpper(strings.TrimSpace(algorithm)) {
	case "MD5":
		return md5.New, nil
	case "SHA-1", "SHA1":
		return sha1.New, nil
	case "SHA-224", "SHA224":
		return func() hash.Hash { return sha256.New224() }, nil
	case "SHA-256", "SHA256":
		return sha256.New, nil
	case "SHA-384", "SHA384":
		return sha512.New384, nil
	case "SHA-512", "SHA512":
		return sha512.New, nil
	case "SHA-512/224", "SHA512/224":
		return func() hash.Hash { return sha512.New512_224() }, nil
	case "SHA-512/256", "SHA512/256":
		return func() hash.Hash { return sha512.New512_256() }, nil
	default:
		return nil, fmt.Errorf("unsupported algorithm: %s", algorithm)
	}
}

func newHash(algorithm string) (hash.Hash, error) {
	fn, err := newHashFunc(algorithm)
	if err != nil {
		return nil, err
	}
	return fn(), nil
}

func deriveAESKey(raw string) ([]byte, bool) {
	key := []byte(raw)
	if len(key) == 16 || len(key) == 24 || len(key) == 32 {
		return key, false
	}
	sum := sha256.Sum256(key)
	return sum[:], true
}

func aesIV(raw string) []byte {
	if raw == "" {
		return make([]byte, aes.BlockSize)
	}
	sum := sha256.Sum256([]byte(raw))
	return sum[:aes.BlockSize]
}

func aesMode(op, alg string, key, rawIV, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	explicitIV := strings.TrimSpace(string(rawIV)) != ""
	iv := aesIV(string(rawIV))
	if op == "encrypt" && !explicitIV {
		if _, err := rand.Read(iv); err != nil {
			return nil, err
		}
	}
	if op == "decrypt" {
		if !explicitIV {
			if len(data) < aes.BlockSize {
				return nil, fmt.Errorf("密文缺少 IV")
			}
			iv = data[:aes.BlockSize]
			data = data[aes.BlockSize:]
		}
		if len(data) == 0 || (alg == "CBC" && len(data)%aes.BlockSize != 0) {
			return nil, fmt.Errorf("密文长度不合法")
		}
	}

	var out []byte
	switch alg {
	case "CBC":
		out = make([]byte, len(data))
		if op == "encrypt" {
			plain := pkcs7Pad(data, aes.BlockSize)
			out = make([]byte, len(plain))
			cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, plain)
		} else {
			cipher.NewCBCDecrypter(block, iv).CryptBlocks(out, data)
			return pkcs7Unpad(out, aes.BlockSize)
		}
	case "CFB":
		out = make([]byte, len(data))
		if op == "encrypt" {
			cipher.NewCFBEncrypter(block, iv).XORKeyStream(out, data)
		} else {
			cipher.NewCFBDecrypter(block, iv).XORKeyStream(out, data)
			return out, nil
		}
	case "CTR":
		out = make([]byte, len(data))
		cipher.NewCTR(block, iv).XORKeyStream(out, data)
		if op == "decrypt" {
			return out, nil
		}
	case "OFB":
		out = make([]byte, len(data))
		cipher.NewOFB(block, iv).XORKeyStream(out, data)
		if op == "decrypt" {
			return out, nil
		}
	default:
		return nil, fmt.Errorf("unsupported AES mode: %s", alg)
	}
	if !explicitIV {
		return append(append([]byte(nil), iv...), out...), nil
	}
	return out, nil
}

func aesECB(op string, key, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	if op == "encrypt" {
		data = pkcs7Pad(data, aes.BlockSize)
		out := make([]byte, len(data))
		for i := 0; i < len(data); i += aes.BlockSize {
			block.Encrypt(out[i:i+aes.BlockSize], data[i:i+aes.BlockSize])
		}
		return out, nil
	}
	if len(data)%aes.BlockSize != 0 || len(data) == 0 {
		return nil, fmt.Errorf("密文长度必须是 16 字节的倍数")
	}
	out := make([]byte, len(data))
	for i := 0; i < len(data); i += aes.BlockSize {
		block.Decrypt(out[i:i+aes.BlockSize], data[i:i+aes.BlockSize])
	}
	return pkcs7Unpad(out, aes.BlockSize)
}

func aesGCM(op string, key, rawIV, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize())
	if len(rawIV) >= aead.NonceSize() {
		copy(nonce, rawIV[:aead.NonceSize()])
	} else if len(rawIV) > 0 {
		copy(nonce, aesIV(string(rawIV))[:aead.NonceSize()])
	} else if op == "encrypt" {
		if _, err := rand.Read(nonce); err != nil {
			return nil, err
		}
	}
	if op == "encrypt" {
		if len(rawIV) > 0 {
			return aead.Seal(nil, nonce, data, nil), nil
		}
		return aead.Seal(append([]byte(nil), nonce...), nonce, data, nil), nil
	}
	if len(rawIV) > 0 {
		return aead.Open(nil, nonce, data, nil)
	}
	if len(data) < aead.NonceSize() {
		return nil, fmt.Errorf("密文长度不足")
	}
	return aead.Open(nil, data[:aead.NonceSize()], data[aead.NonceSize():], nil)
}

func pkcs7Pad(data []byte, blockSize int) []byte {
	padding := blockSize - len(data)%blockSize
	for i := 0; i < padding; i++ {
		data = append(data, byte(padding))
	}
	return data
}

func pkcs7Unpad(data []byte, blockSize int) ([]byte, error) {
	if len(data) == 0 || len(data)%blockSize != 0 {
		return nil, fmt.Errorf("密文长度不合法")
	}
	padding := int(data[len(data)-1])
	if padding <= 0 || padding > blockSize || padding > len(data) {
		return nil, fmt.Errorf("PKCS#7 填充不合法")
	}
	for _, b := range data[len(data)-padding:] {
		if int(b) != padding {
			return nil, fmt.Errorf("PKCS#7 填充不合法")
		}
	}
	return data[:len(data)-padding], nil
}

func encodeToolboxOutput(data []byte, encoding string) string {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "hex":
		return hex.EncodeToString(data)
	case "raw":
		return string(data)
	default:
		return base64.StdEncoding.EncodeToString(data)
	}
}

func decodeToolboxInput(input, encoding string) ([]byte, error) {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "raw":
		return []byte(input), nil
	case "hex":
		return hex.DecodeString(strings.TrimSpace(input))
	default:
		value := strings.TrimSpace(input)
		if decoded, err := base64.StdEncoding.DecodeString(value); err == nil {
			return decoded, nil
		}
		return hex.DecodeString(value)
	}
}

func encodeUnicodeEscapes(input string) string {
	var b strings.Builder
	for _, r := range input {
		if r < 128 {
			b.WriteRune(r)
			continue
		}
		if r <= 0xffff {
			fmt.Fprintf(&b, "\\u%04x", r)
			continue
		}
		v := r - 0x10000
		high := uint16(0xd800 + (v >> 10))
		low := uint16(0xdc00 + (v & 0x3ff))
		fmt.Fprintf(&b, "\\u%04x\\u%04x", high, low)
	}
	return b.String()
}
