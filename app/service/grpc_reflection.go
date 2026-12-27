package service

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/proxy"
	"golang.org/x/net/http2"
)

const (
	grpcReflectV1      = "/grpc.reflection.v1.ServerReflection/ServerReflectionInfo"
	grpcReflectV1Alpha = "/grpc.reflection.v1alpha.ServerReflection/ServerReflectionInfo"
	grpcStatusUnimpl   = 12
	grpcMaxMessage     = 8 << 20
)

// GrpcReflectInput is the target used to pull a proto via server reflection.
type GrpcReflectInput struct {
	URL       string `json:"url"`
	ProxyMode string `json:"proxyMode,omitempty"`
	SSLVerify *bool  `json:"sslVerify,omitempty"`
}

// GrpcReflectMethod is one RPC with optional streaming flags.
// Unary / bidi → both arrows; client-stream → input only; server-stream → output only.
type GrpcReflectMethod struct {
	Name              string `json:"name"`
	ClientStreaming   bool   `json:"clientStreaming,omitempty"`
	ServerStreaming   bool   `json:"serverStreaming,omitempty"`
}

// GrpcReflectService is one reflected service and its methods.
type GrpcReflectService struct {
	Name    string               `json:"name"`
	Methods []GrpcReflectMethod  `json:"methods"`
}

// GrpcReflectOutput is the reflection result. Ok is false when the target
// yields no business services; the UI shows a single empty state for that.
type GrpcReflectOutput struct {
	OK       bool                 `json:"ok"`
	Services []GrpcReflectService `json:"services,omitempty"`
	Error    string               `json:"error,omitempty"`
}

type grpcTarget struct {
	addr   string
	host   string
	useTLS bool
}

// ReflectGrpc lists services on the gRPC URL using Server Reflection.
// It tries v1, then v1alpha when the server does not implement v1.
func (s *RestService) ReflectGrpc(input GrpcReflectInput) GrpcReflectOutput {
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureGrpcReflection); err != nil {
			return GrpcReflectOutput{Error: err.Error()}
		}
	}
	target, err := parseGrpcTarget(input.URL)
	if err != nil {
		return GrpcReflectOutput{Error: err.Error()}
	}
	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	services, err := s.reflectServices(ctx, target, input.ProxyMode, sslVerify, grpcReflectV1)
	if err != nil && reflectionUnsupported(err) {
		services, err = s.reflectServices(ctx, target, input.ProxyMode, sslVerify, grpcReflectV1Alpha)
	}
	if err != nil || len(services) == 0 {
		if err == nil {
			err = errors.New("no services")
		}
		return GrpcReflectOutput{Error: err.Error()}
	}
	return GrpcReflectOutput{OK: true, Services: services}
}

func parseGrpcTarget(raw string) (grpcTarget, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return grpcTarget{}, errors.New("empty grpc url")
	}
	if !strings.Contains(raw, "://") {
		raw = "grpc://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return grpcTarget{}, err
	}
	scheme := strings.ToLower(u.Scheme)
	var useTLS bool
	switch scheme {
	case "https", "grpcs":
		useTLS = true
	case "http", "grpc":
		useTLS = false
	default:
		return grpcTarget{}, fmt.Errorf("unsupported grpc scheme %q", u.Scheme)
	}
	host := u.Hostname()
	if host == "" {
		return grpcTarget{}, errors.New("missing grpc host")
	}
	port := u.Port()
	if port == "" {
		if useTLS {
			port = "443"
		} else if scheme == "http" {
			port = "80"
		} else {
			port = "80"
		}
	}
	return grpcTarget{addr: net.JoinHostPort(host, port), host: host, useTLS: useTLS}, nil
}

type reflectionStatusError struct {
	code int
	msg  string
}

func (e *reflectionStatusError) Error() string {
	if e.msg != "" {
		return e.msg
	}
	return fmt.Sprintf("grpc status %d", e.code)
}

func reflectionUnsupported(err error) bool {
	var st *reflectionStatusError
	if errors.As(err, &st) {
		return st.code == grpcStatusUnimpl || st.code == 5
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unimplemented") || strings.Contains(msg, "status 404") || strings.Contains(msg, "status 415")
}

func (s *RestService) reflectServices(ctx context.Context, target grpcTarget, proxyMode string, sslVerify bool, path string) ([]GrpcReflectService, error) {
	tr := &http2.Transport{
		AllowHTTP: true,
		DialTLSContext: func(ctx context.Context, network, addr string, _ *tls.Config) (net.Conn, error) {
			raw, err := s.dialGrpc(ctx, addr, proxyMode)
			if err != nil {
				return nil, err
			}
			if !target.useTLS {
				return h2cConn{Conn: raw}, nil
			}
			serverName := target.host
			if net.ParseIP(serverName) != nil {
				serverName = ""
			}
			tc := tls.Client(raw, &tls.Config{
				ServerName:         serverName,
				NextProtos:         []string{http2.NextProtoTLS},
				InsecureSkipVerify: !sslVerify,
			})
			if err := tc.HandshakeContext(ctx); err != nil {
				_ = raw.Close()
				return nil, err
			}
			return tc, nil
		},
	}
	defer tr.CloseIdleConnections()

	scheme := "http"
	if target.useTLS {
		scheme = "https"
	}
	pr, pw := io.Pipe()
	reqURL := scheme + "://" + target.addr + path
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, pr)
	if err != nil {
		_ = pw.Close()
		return nil, err
	}
	req.Header.Set("Content-Type", "application/grpc")
	req.Header.Set("TE", "trailers")
	req.Header.Set("User-Agent", "Askable/1.0")

	done := make(chan roundTripResult, 1)
	go func() {
		resp, rtErr := tr.RoundTrip(req)
		done <- roundTripResult{resp: resp, err: rtErr}
	}()

	stream := &reflectStream{pw: pw, done: done, ctx: ctx}
	defer stream.close()

	if err := stream.send(encodeStringField(7, "")); err != nil {
		return nil, err
	}
	frame, err := stream.recv()
	if err != nil {
		return nil, err
	}
	names, status, err := decodeListServices(frame)
	if err != nil {
		return nil, err
	}
	if status != nil {
		return nil, status
	}

	var services []GrpcReflectService
	index := map[string]int{}
	for _, name := range names {
		if isReflectionService(name) || name == "" {
			continue
		}
		if _, ok := index[name]; ok {
			continue
		}
		index[name] = len(services)
		services = append(services, GrpcReflectService{Name: name})
	}
	if len(services) == 0 {
		return nil, errors.New("no services")
	}

	for _, name := range append([]string(nil), names...) {
		if isReflectionService(name) || name == "" {
			continue
		}
		if err := stream.send(encodeStringField(4, name)); err != nil {
			return services, nil
		}
		descFrame, err := stream.recv()
		if err != nil {
			return services, nil
		}
		files, status, err := decodeFileDescriptors(descFrame)
		if err != nil || status != nil {
			continue
		}
		for _, file := range files {
			pkg, svcs := decodeFileDescriptorServices(file)
			for _, svc := range svcs {
				full := qualifyService(pkg, svc.name)
				if isReflectionService(full) {
					continue
				}
				at, ok := index[full]
				if !ok {
					index[full] = len(services)
					services = append(services, GrpcReflectService{Name: full, Methods: svc.methods})
					continue
				}
				services[at].Methods = dedupeReflectMethods(append(services[at].Methods, svc.methods...))
			}
		}
	}
	return services, nil
}

func isReflectionService(name string) bool {
	return strings.Contains(name, "grpc.reflection.")
}

func qualifyService(pkg, name string) string {
	if name == "" {
		return pkg
	}
	if pkg == "" || strings.Contains(name, ".") {
		return name
	}
	return pkg + "." + name
}

func dedupeReflectMethods(in []GrpcReflectMethod) []GrpcReflectMethod {
	seen := map[string]struct{}{}
	out := make([]GrpcReflectMethod, 0, len(in))
	for _, m := range in {
		if m.Name == "" {
			continue
		}
		if _, ok := seen[m.Name]; ok {
			continue
		}
		seen[m.Name] = struct{}{}
		out = append(out, m)
	}
	return out
}

func (s *RestService) dialGrpc(ctx context.Context, addr, proxyMode string) (net.Conn, error) {
	var proxyURL *url.URL
	switch strings.ToLower(strings.TrimSpace(proxyMode)) {
	case "debug":
		if s != nil && s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
			proxyURL = localProxyURL(s.proxySrv.Addr())
		}
	case "system":
		probe, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+addr, nil)
		if err == nil {
			proxyURL, _ = http.ProxyFromEnvironment(probe)
		}
	}
	return proxy.DialThroughProxy(ctx, addr, proxyURL)
}

// h2cConn lets http2.Transport treat a plaintext conn as already negotiated.
type h2cConn struct{ net.Conn }

func (h2cConn) ConnectionState() tls.ConnectionState {
	return tls.ConnectionState{
		Version:                    tls.VersionTLS12,
		NegotiatedProtocol:         http2.NextProtoTLS,
		NegotiatedProtocolIsMutual: true,
	}
}

type roundTripResult struct {
	resp *http.Response
	err  error
}

type reflectStream struct {
	pw    *io.PipeWriter
	body  io.ReadCloser
	done  <-chan roundTripResult
	ctx   context.Context
	ready bool
}

func (st *reflectStream) close() {
	if st.pw != nil {
		_ = st.pw.Close()
	}
	if st.body != nil {
		_ = st.body.Close()
	}
}

func (st *reflectStream) send(msg []byte) error {
	return writeGRPCFrame(st.pw, msg)
}

func (st *reflectStream) recv() ([]byte, error) {
	if !st.ready {
		select {
		case res := <-st.done:
			if res.err != nil {
				return nil, res.err
			}
			if res.resp == nil {
				return nil, errors.New("empty reflection response")
			}
			if res.resp.StatusCode != http.StatusOK {
				_ = res.resp.Body.Close()
				return nil, &reflectionStatusError{code: res.resp.StatusCode, msg: fmt.Sprintf("status %d", res.resp.StatusCode)}
			}
			if code, ok := grpcStatusOf(res.resp.Header); ok && code != 0 {
				_ = res.resp.Body.Close()
				return nil, &reflectionStatusError{code: code, msg: res.resp.Header.Get("grpc-message")}
			}
			st.body = res.resp.Body
			st.ready = true
		case <-st.ctx.Done():
			return nil, st.ctx.Err()
		}
	}
	frame, err := readGRPCFrame(st.body)
	if err != nil {
		return nil, err
	}
	return frame, nil
}

func grpcStatusOf(h http.Header) (int, bool) {
	raw := strings.TrimSpace(h.Get("grpc-status"))
	if raw == "" {
		return 0, false
	}
	var code int
	_, err := fmt.Sscan(raw, &code)
	if err != nil {
		return 0, false
	}
	return code, true
}

func writeGRPCFrame(w io.Writer, msg []byte) error {
	var hdr [5]byte
	binary.BigEndian.PutUint32(hdr[1:], uint32(len(msg)))
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	_, err := w.Write(msg)
	return err
}

func readGRPCFrame(r io.Reader) ([]byte, error) {
	var hdr [5]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err
	}
	if hdr[0] != 0 {
		return nil, errors.New("compressed grpc frame")
	}
	n := binary.BigEndian.Uint32(hdr[1:])
	if n > grpcMaxMessage {
		return nil, errors.New("grpc frame too large")
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	return buf, nil
}

func encodeStringField(field int, val string) []byte {
	out := appendVarint(nil, uint64(field<<3|2))
	out = appendVarint(out, uint64(len(val)))
	out = append(out, val...)
	return out
}

func encodeBytesField(field int, val []byte) []byte {
	out := appendVarint(nil, uint64(field<<3|2))
	out = appendVarint(out, uint64(len(val)))
	out = append(out, val...)
	return out
}

func appendVarint(dst []byte, v uint64) []byte {
	for v >= 0x80 {
		dst = append(dst, byte(v)|0x80)
		v >>= 7
	}
	return append(dst, byte(v))
}

func decodeListServices(msg []byte) ([]string, *reflectionStatusError, error) {
	var names []string
	var status *reflectionStatusError
	err := walkProto(msg, func(num int, wt byte, val []byte) error {
		switch {
		case num == 6 && wt == 2:
			return walkProto(val, func(n2 int, wt2 byte, v2 []byte) error {
				if n2 == 1 && wt2 == 2 {
					name, nerr := protoStringField(v2, 1)
					if nerr != nil {
						return nerr
					}
					names = append(names, name)
				}
				return nil
			})
		case num == 7 && wt == 2:
			status = decodeReflectionError(val)
		}
		return nil
	})
	return names, status, err
}

func decodeFileDescriptors(msg []byte) ([][]byte, *reflectionStatusError, error) {
	var files [][]byte
	var status *reflectionStatusError
	err := walkProto(msg, func(num int, wt byte, val []byte) error {
		switch {
		case num == 4 && wt == 2:
			return walkProto(val, func(n2 int, wt2 byte, v2 []byte) error {
				if n2 == 1 && wt2 == 2 {
					files = append(files, append([]byte(nil), v2...))
				}
				return nil
			})
		case num == 7 && wt == 2:
			status = decodeReflectionError(val)
		}
		return nil
	})
	return files, status, err
}

func decodeReflectionError(msg []byte) *reflectionStatusError {
	st := &reflectionStatusError{}
	_ = walkProto(msg, func(num int, wt byte, val []byte) error {
		switch {
		case num == 1 && wt == 0:
			code, _ := decodeVarint(val)
			st.code = int(code)
		case num == 2 && wt == 2:
			st.msg = string(val)
		}
		return nil
	})
	return st
}

type reflectedMethodList struct {
	name    string
	methods []GrpcReflectMethod
}

func decodeFileDescriptorServices(file []byte) (string, []reflectedMethodList) {
	var pkg string
	var svcs []reflectedMethodList
	_ = walkProto(file, func(num int, wt byte, val []byte) error {
		switch {
		case num == 2 && wt == 2:
			pkg = string(val)
		case num == 6 && wt == 2:
			var svc reflectedMethodList
			_ = walkProto(val, func(n2 int, wt2 byte, v2 []byte) error {
				switch {
				case n2 == 1 && wt2 == 2:
					svc.name = string(v2)
				case n2 == 2 && wt2 == 2:
					method := decodeReflectMethod(v2)
					if method.Name != "" {
						svc.methods = append(svc.methods, method)
					}
				}
				return nil
			})
			if svc.name != "" {
				svcs = append(svcs, svc)
			}
		}
		return nil
	})
	return pkg, svcs
}

// MethodDescriptorProto: name=1, client_streaming=5, server_streaming=6.
func decodeReflectMethod(msg []byte) GrpcReflectMethod {
	var out GrpcReflectMethod
	_ = walkProto(msg, func(num int, wt byte, val []byte) error {
		switch {
		case num == 1 && wt == 2:
			out.Name = string(val)
		case num == 5 && wt == 0:
			v, _ := decodeVarint(val)
			out.ClientStreaming = v != 0
		case num == 6 && wt == 0:
			v, _ := decodeVarint(val)
			out.ServerStreaming = v != 0
		}
		return nil
	})
	return out
}

func protoStringField(msg []byte, field int) (string, error) {
	var out string
	err := walkProto(msg, func(num int, wt byte, val []byte) error {
		if num == field && wt == 2 {
			out = string(val)
		}
		return nil
	})
	return out, err
}

func walkProto(b []byte, fn func(num int, wt byte, val []byte) error) error {
	i := 0
	for i < len(b) {
		key, n := decodeVarint(b[i:])
		if n <= 0 {
			return errors.New("bad protobuf key")
		}
		i += n
		num := int(key >> 3)
		wt := byte(key & 7)
		switch wt {
		case 0:
			_, n = decodeVarint(b[i:])
			if n <= 0 {
				return errors.New("bad protobuf varint")
			}
			if err := fn(num, wt, b[i:i+n]); err != nil {
				return err
			}
			i += n
		case 1:
			if i+8 > len(b) {
				return errors.New("bad protobuf fixed64")
			}
			if err := fn(num, wt, b[i:i+8]); err != nil {
				return err
			}
			i += 8
		case 2:
			ln, n := decodeVarint(b[i:])
			if n <= 0 {
				return errors.New("bad protobuf length")
			}
			i += n
			if uint64(i)+ln > uint64(len(b)) {
				return errors.New("protobuf length out of range")
			}
			if err := fn(num, wt, b[i:i+int(ln)]); err != nil {
				return err
			}
			i += int(ln)
		case 5:
			if i+4 > len(b) {
				return errors.New("bad protobuf fixed32")
			}
			if err := fn(num, wt, b[i:i+4]); err != nil {
				return err
			}
			i += 4
		default:
			return fmt.Errorf("unsupported protobuf wire type %d", wt)
		}
	}
	return nil
}

func decodeVarint(b []byte) (uint64, int) {
	var x uint64
	for i := 0; i < len(b) && i < 10; i++ {
		x |= uint64(b[i]&0x7f) << (7 * uint(i))
		if b[i] < 0x80 {
			return x, i + 1
		}
	}
	return 0, -1
}
