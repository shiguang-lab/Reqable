package service

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/engine/rules"
	"github.com/askable/askable/platform/procinfo"
	"github.com/jhump/protoreflect/desc"
	"github.com/jhump/protoreflect/desc/protoparse"
	"golang.org/x/net/http2"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protodesc"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"
	"google.golang.org/protobuf/types/descriptorpb"
	"google.golang.org/protobuf/types/dynamicpb"
)

// GrpcInvokeInput is a gRPC call from the workbench.
type GrpcInvokeInput struct {
	URL             string              `json:"url"`
	Method          string              `json:"method"` // package.Service/Method
	Body            string              `json:"body"`
	Messages        []string            `json:"messages,omitempty"` // extra client-stream / bidi payloads
	Headers         []model.HeaderEntry `json:"headers,omitempty"`
	ProxyMode       string              `json:"proxyMode,omitempty"`
	SSLVerify       *bool               `json:"sslVerify,omitempty"`
	FollowDebug     bool                `json:"followDebug,omitempty"`
	BytesBase64     *bool               `json:"bytesBase64,omitempty"`
	ProtoSource     string              `json:"protoSource,omitempty"` // reflection|local|spec
	ProtoPath       string              `json:"protoPath,omitempty"`
	ImportPaths     []string            `json:"importPaths,omitempty"`
	ClientStreaming bool                `json:"clientStreaming,omitempty"`
	ServerStreaming bool                `json:"serverStreaming,omitempty"`
	ScriptEnabled   bool                `json:"scriptEnabled,omitempty"`
	Script          string              `json:"script,omitempty"`
}

// GrpcInvokeOutput is the call result (one or more JSON messages).
type GrpcInvokeOutput struct {
	OK            bool                   `json:"ok"`
	StatusCode    int                    `json:"statusCode"`
	StatusMessage string                 `json:"statusMessage,omitempty"`
	Messages      []string               `json:"messages,omitempty"`
	Error         string                 `json:"error,omitempty"`
	ScriptError   string                 `json:"scriptError,omitempty"`
	ScriptLogs    []model.ScriptLogEntry `json:"scriptLogs,omitempty"`
}

// GrpcExampleInput builds a JSON request skeleton for a method.
type GrpcExampleInput struct {
	Method      string   `json:"method"`
	ProtoSource string   `json:"protoSource,omitempty"`
	ProtoPath   string   `json:"protoPath,omitempty"`
	ImportPaths []string `json:"importPaths,omitempty"`
	URL         string   `json:"url,omitempty"`
	ProxyMode   string   `json:"proxyMode,omitempty"`
	SSLVerify   *bool    `json:"sslVerify,omitempty"`
	BytesBase64 *bool    `json:"bytesBase64,omitempty"`
}

// GrpcExampleOutput is a pretty JSON body for the request editor.
type GrpcExampleOutput struct {
	OK    bool   `json:"ok"`
	Body  string `json:"body,omitempty"`
	Error string `json:"error,omitempty"`
}

// InvokeGrpc performs a unary or streaming gRPC call.
func (s *RestService) InvokeGrpc(input GrpcInvokeInput) GrpcInvokeOutput {
	method := strings.TrimSpace(input.Method)
	if method == "" {
		return GrpcInvokeOutput{Error: "未选择方法"}
	}
	target, err := parseGrpcTarget(input.URL)
	if err != nil {
		return GrpcInvokeOutput{Error: err.Error()}
	}
	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	bytesB64 := true
	if input.BytesBase64 != nil {
		bytesB64 = *input.BytesBase64
	}
	proxyMode := effectiveGrpcProxyMode(input.FollowDebug, input.ProxyMode)
	start := time.Now()

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	md, files, err := s.resolveGrpcMethod(ctx, target, proxyMode, sslVerify, input)
	if err != nil {
		return GrpcInvokeOutput{Error: err.Error()}
	}
	if (md.ClientStreaming || md.ServerStreaming) && s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureGrpcStream); err != nil {
			return GrpcInvokeOutput{Error: err.Error()}
		}
	}
	_ = files

	path := "/" + strings.TrimPrefix(method, "/")
	headers := append([]model.HeaderEntry(nil), input.Headers...)
	bodyText := strings.TrimSpace(input.Body)
	if bodyText == "" {
		bodyText = "{}"
	}
	var scriptErrs []string
	var scriptLogs []model.ScriptLogEntry
	var reqLogs []model.ScriptLogEntry
	headers, bodyText, scriptErrs, reqLogs = s.applyGrpcScripts("request", target, path, headers, bodyText, nil, 0, input)
	scriptLogs = append(scriptLogs, reqLogs...)

	payloads := collectGrpcPayloads(bodyText, input.Messages)
	if md.ClientStreaming {
		payloads = expandClientStreamPayloads(payloads)
	}
	if len(payloads) == 0 {
		payloads = []string{"{}"}
	}
	if !md.ClientStreaming && len(payloads) > 1 {
		payloads = payloads[:1]
	}

	var wire [][]byte
	for _, p := range payloads {
		b, encErr := encodeGrpcJSON(md.Input, p, bytesB64)
		if encErr != nil {
			return GrpcInvokeOutput{Error: "请求体无效: " + encErr.Error()}
		}
		wire = append(wire, b)
	}

	reqCapture := strings.Join(payloads, "\n")
	msgs, code, msg, callErr := s.callGrpc(ctx, target, proxyMode, sslVerify, path, headers, wire, md.ClientStreaming, md.ServerStreaming)
	if callErr != nil && len(msgs) == 0 {
		s.injectGrpcCapture(target, path, headers, reqCapture, "", code, msg, start, callErr)
		return GrpcInvokeOutput{
			Error:         callErr.Error(),
			StatusCode:    code,
			StatusMessage: msg,
			ScriptError:   strings.Join(scriptErrs, "\n"),
			ScriptLogs:    scriptLogs,
		}
	}

	outMsgs := make([]string, 0, len(msgs))
	for _, raw := range msgs {
		js, jerr := decodeGrpcJSON(md.Output, raw, bytesB64)
		if jerr != nil {
			outMsgs = append(outMsgs, base64.StdEncoding.EncodeToString(raw))
			continue
		}
		outMsgs = append(outMsgs, js)
	}

	respText := strings.Join(outMsgs, "\n")
	if input.ScriptEnabled && strings.TrimSpace(input.Script) != "" {
		var nextHeaders []model.HeaderEntry
		var nextBody string
		var moreErrs []string
		var moreLogs []model.ScriptLogEntry
		nextHeaders, nextBody, moreErrs, moreLogs = s.applyGrpcScripts("response", target, path, headers, respText, outMsgs, code, input)
		_ = nextHeaders
		scriptErrs = append(scriptErrs, moreErrs...)
		scriptLogs = append(scriptLogs, moreLogs...)
		if nextBody != "" && nextBody != respText {
			respText = nextBody
			if parts := splitGrpcScriptMessages(nextBody); len(parts) > 0 {
				outMsgs = parts
			}
		}
	}

	ok := code == 0 && callErr == nil
	s.injectGrpcCapture(target, path, headers, reqCapture, respText, code, msg, start, callErr)
	return GrpcInvokeOutput{
		OK:            ok,
		StatusCode:    code,
		StatusMessage: msg,
		Messages:      outMsgs,
		Error:         errString(callErr),
		ScriptError:   strings.Join(scriptErrs, "\n"),
		ScriptLogs:    scriptLogs,
	}
}

func splitGrpcScriptMessages(body string) []string {
	body = strings.TrimSpace(body)
	if body == "" {
		return nil
	}
	if strings.HasPrefix(body, "[") {
		var arr []json.RawMessage
		if err := json.Unmarshal([]byte(body), &arr); err == nil && len(arr) > 0 {
			out := make([]string, 0, len(arr))
			for _, item := range arr {
				out = append(out, string(item))
			}
			return out
		}
	}
	parts := strings.Split(body, "\n")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	if len(out) == 0 {
		return []string{body}
	}
	return out
}

func (s *RestService) applyGrpcScripts(
	stage string,
	target grpcTarget,
	path string,
	headers []model.HeaderEntry,
	body string,
	_ []string,
	statusCode int,
	input GrpcInvokeInput,
) ([]model.HeaderEntry, string, []string, []model.ScriptLogEntry) {
	var errs []string
	if !input.ScriptEnabled || strings.TrimSpace(input.Script) == "" {
		return headers, body, errs, nil
	}
	scheme := "http"
	if target.useTLS {
		scheme = "https"
	}
	reqURL := scheme + "://" + target.addr + path
	req, err := http.NewRequest(http.MethodPost, reqURL, nil)
	if err != nil {
		errs = append(errs, stage+": "+err.Error())
		return headers, body, errs, nil
	}
	req.Header.Set("Content-Type", "application/grpc")
	for _, h := range headers {
		key := strings.TrimSpace(h.Key)
		if key == "" || h.Disabled {
			continue
		}
		req.Header.Add(key, h.Value)
	}
	bodyBytes := []byte(body)
	var resp *http.Response
	if stage == "response" {
		resp = &http.Response{
			StatusCode: 200,
			Header:     http.Header{"Content-Type": []string{"application/grpc"}},
		}
		if statusCode != 0 {
			resp.StatusCode = statusCode
		}
	}
	next, logs, err := rules.ApplyRestScriptLogs(stage, req, resp, bodyBytes, input.Script)
	if err != nil {
		errs = append(errs, stage+": "+err.Error())
		return headers, body, errs, logs
	}
	outHeaders := make([]model.HeaderEntry, 0, len(req.Header))
	for k, vals := range req.Header {
		if len(vals) == 0 {
			continue
		}
		outHeaders = append(outHeaders, model.HeaderEntry{Key: k, Value: vals[0]})
	}
	return outHeaders, string(next), errs, logs
}

func (s *RestService) injectGrpcCapture(
	target grpcTarget,
	methodPath string,
	headers []model.HeaderEntry,
	reqText string,
	respText string,
	grpcCode int,
	grpcMsg string,
	start time.Time,
	callErr error,
) {
	if s.capMgr == nil {
		return
	}
	id, seq, gen := s.capMgr.NextIDWithGen()
	scheme := "http"
	if target.useTLS {
		scheme = "https"
	}
	host, port, _ := net.SplitHostPort(target.addr)
	if host == "" {
		host = target.host
	}
	if port == "" {
		if target.useTLS {
			port = "443"
		} else {
			port = "80"
		}
	}
	now := time.Now()
	totalMs := float64(now.Sub(start).Microseconds()) / 1000.0
	reqHeaders := append([]model.HeaderEntry(nil), headers...)
	hasCT := false
	for _, h := range reqHeaders {
		if strings.EqualFold(h.Key, "Content-Type") {
			hasCT = true
			break
		}
	}
	if !hasCT {
		reqHeaders = append(reqHeaders, model.HeaderEntry{Key: "Content-Type", Value: "application/grpc"})
	}
	reqBody := []byte(reqText)
	reqBodyText, reqHex, reqBin := proxy.DecodeBodyForInspect(reqBody, "", "application/json")
	respBody := []byte(respText)
	respBodyText, respHex, respBin := proxy.DecodeBodyForInspect(respBody, "", "application/json")

	rec := &model.TrafficRecord{
		ID:             id,
		Sequence:       seq,
		ClearGen:       gen,
		Method:         http.MethodPost,
		Scheme:         scheme,
		Host:           host,
		Port:           port,
		Path:           methodPath,
		URL:            scheme + "://" + target.addr + methodPath,
		Protocol:       "gRPC",
		State:          model.StateCompleted,
		ReqHeaders:     reqHeaders,
		ReqBody:        append([]byte(nil), reqBody...),
		ReqBodyText:    reqBodyText,
		ReqBodyHex:     reqHex,
		ReqBodySize:    int64(len(reqBody)),
		ReqIsBinary:    reqBin,
		ReqContentType: "application/grpc",
		ContentType:    "application/grpc",
		MediaCategory:  model.MediaGRPC,
		RespBody:       append([]byte(nil), respBody...),
		RespBodyText:   respBodyText,
		RespBodyHex:    respHex,
		RespBodySize:   int64(len(respBody)),
		RespIsBinary:   respBin,
		Source:         "rest",
		Device:         "本机",
		Timing: model.TimingInfo{
			StartMs: start.UnixMilli(),
			TotalMs: totalMs,
		},
		CreatedAt: start,
		UpdatedAt: now,
	}
	self := procinfo.Self()
	rec.AppName = self.AppName
	rec.AppID = self.AppID
	rec.AppPath = self.AppPath
	rec.AppIcon = self.AppIcon
	rec.PID = self.PID

	statusHdr := []model.HeaderEntry{
		{Key: "content-type", Value: "application/grpc"},
		{Key: "grpc-status", Value: fmt.Sprintf("%d", grpcCode)},
	}
	if grpcMsg != "" {
		statusHdr = append(statusHdr, model.HeaderEntry{Key: "grpc-message", Value: grpcMsg})
	}
	rec.RespHeaders = statusHdr

	if callErr != nil {
		rec.State = model.StateFailed
		rec.ErrorMessage = callErr.Error()
		if grpcCode == 0 {
			rec.StatusCode = 0
		} else {
			rec.StatusCode = grpcCode
		}
		rec.StatusText = grpcMsg
		if rec.StatusText == "" {
			rec.StatusText = callErr.Error()
		}
	} else if grpcCode != 0 {
		rec.State = model.StateFailed
		rec.StatusCode = grpcCode
		rec.StatusText = grpcMsg
		if rec.StatusText == "" {
			rec.StatusText = fmt.Sprintf("gRPC %d", grpcCode)
		}
		rec.ErrorMessage = rec.StatusText
	} else {
		rec.StatusCode = 200
		rec.StatusText = "OK"
	}
	s.capMgr.ForceUpsert(rec)
}

// BuildGrpcExample returns a JSON skeleton for the method input message.
func (s *RestService) BuildGrpcExample(input GrpcExampleInput) GrpcExampleOutput {
	method := strings.TrimSpace(input.Method)
	if method == "" {
		return GrpcExampleOutput{Error: "未选择方法"}
	}
	sslVerify := true
	if input.SSLVerify != nil {
		sslVerify = *input.SSLVerify
	}
	bytesB64 := true
	if input.BytesBase64 != nil {
		bytesB64 = *input.BytesBase64
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	inv := GrpcInvokeInput{
		URL:         input.URL,
		Method:      method,
		ProtoSource: input.ProtoSource,
		ProtoPath:   input.ProtoPath,
		ImportPaths: input.ImportPaths,
		ProxyMode:   input.ProxyMode,
		SSLVerify:   &sslVerify,
	}
	var target grpcTarget
	var err error
	if strings.EqualFold(strings.TrimSpace(input.ProtoSource), "reflection") {
		target, err = parseGrpcTarget(input.URL)
		if err != nil {
			return GrpcExampleOutput{Error: err.Error()}
		}
	}
	md, _, err := s.resolveGrpcMethod(ctx, target, input.ProxyMode, sslVerify, inv)
	if err != nil {
		return GrpcExampleOutput{Error: err.Error()}
	}
	body, err := exampleJSONForMessage(md.Input, bytesB64)
	if err != nil {
		return GrpcExampleOutput{Error: err.Error()}
	}
	return GrpcExampleOutput{OK: true, Body: body}
}

type grpcMethodDesc struct {
	Input           protoreflect.MessageDescriptor
	Output          protoreflect.MessageDescriptor
	ClientStreaming bool
	ServerStreaming bool
}

func effectiveGrpcProxyMode(followDebug bool, proxyMode string) string {
	if !followDebug {
		return "none"
	}
	mode := strings.ToLower(strings.TrimSpace(proxyMode))
	if mode == "" || mode == "none" {
		return "debug"
	}
	return mode
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func collectGrpcPayloads(body string, extra []string) []string {
	var out []string
	body = strings.TrimSpace(body)
	if body != "" {
		out = append(out, body)
	}
	for _, m := range extra {
		m = strings.TrimSpace(m)
		if m != "" {
			out = append(out, m)
		}
	}
	return out
}

// expandClientStreamPayloads turns a JSON array body into multiple messages.
func expandClientStreamPayloads(payloads []string) []string {
	if len(payloads) != 1 {
		return payloads
	}
	raw := strings.TrimSpace(payloads[0])
	if !strings.HasPrefix(raw, "[") {
		return payloads
	}
	var arr []json.RawMessage
	if err := json.Unmarshal([]byte(raw), &arr); err != nil || len(arr) == 0 {
		return payloads
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		out = append(out, string(item))
	}
	return out
}

func (s *RestService) resolveGrpcMethod(
	ctx context.Context,
	target grpcTarget,
	proxyMode string,
	sslVerify bool,
	input GrpcInvokeInput,
) (grpcMethodDesc, *protoregistry.Files, error) {
	src := strings.ToLower(strings.TrimSpace(input.ProtoSource))
	switch src {
	case "local", "spec":
		return resolveLocalGrpcMethod(input.ProtoPath, input.ImportPaths, input.Method)
	default:
		// reflection (default when URL present) — also fallback when local fails? keep strict.
		if strings.TrimSpace(input.URL) == "" && (src == "" || src == "reflection") {
			// try local if path given
			if strings.TrimSpace(input.ProtoPath) != "" {
				return resolveLocalGrpcMethod(input.ProtoPath, input.ImportPaths, input.Method)
			}
			return grpcMethodDesc{}, nil, errors.New("缺少 Proto 定义")
		}
		if target.addr == "" {
			var err error
			target, err = parseGrpcTarget(input.URL)
			if err != nil {
				return grpcMethodDesc{}, nil, err
			}
		}
		return s.resolveReflectGrpcMethod(ctx, target, proxyMode, sslVerify, input.Method)
	}
}

func resolveLocalGrpcMethod(protoPath string, importPaths []string, method string) (grpcMethodDesc, *protoregistry.Files, error) {
	protoPath = strings.TrimSpace(protoPath)
	if protoPath == "" {
		return grpcMethodDesc{}, nil, errors.New("未选择 Proto 文件")
	}
	abs, err := filepath.Abs(protoPath)
	if err != nil {
		return grpcMethodDesc{}, nil, fmt.Errorf("无法读取 Proto 文件")
	}
	dir := filepath.Dir(abs)
	base := filepath.Base(abs)
	paths := make([]string, 0, len(importPaths)+1)
	seen := map[string]struct{}{}
	add := func(p string) {
		p = strings.TrimSpace(p)
		if p == "" {
			return
		}
		clean := filepath.Clean(p)
		if _, ok := seen[clean]; ok {
			return
		}
		seen[clean] = struct{}{}
		paths = append(paths, clean)
	}
	for _, p := range importPaths {
		add(p)
	}
	add(dir)

	parser := protoparse.Parser{
		ImportPaths:           paths,
		IncludeSourceCodeInfo: false,
	}
	fds, err := parser.ParseFiles(base)
	if err != nil {
		// Retry with absolute path relative to empty import — ParseFiles wants import-relative names.
		// Walk: try each search root as relative.
		var last error = err
		for _, root := range paths {
			rel, rerr := filepath.Rel(root, abs)
			if rerr != nil || strings.HasPrefix(rel, "..") {
				continue
			}
			rel = filepath.ToSlash(rel)
			parser.ImportPaths = paths
			fds, err = parser.ParseFiles(rel)
			if err == nil {
				last = nil
				break
			}
			last = err
		}
		if last != nil {
			return grpcMethodDesc{}, nil, fmt.Errorf("无法解析 Proto: %v", last)
		}
	}
	if len(fds) == 0 {
		return grpcMethodDesc{}, nil, errors.New("无法解析 Proto 文件")
	}
	fdSet := &descriptorpb.FileDescriptorSet{}
	seenFD := map[string]struct{}{}
	var addFD func(fd *desc.FileDescriptor)
	addFD = func(fd *desc.FileDescriptor) {
		if fd == nil {
			return
		}
		name := fd.GetName()
		if _, ok := seenFD[name]; ok {
			return
		}
		seenFD[name] = struct{}{}
		for _, dep := range fd.GetDependencies() {
			addFD(dep)
		}
		fdSet.File = append(fdSet.File, fd.AsFileDescriptorProto())
	}
	for _, fd := range fds {
		addFD(fd)
	}
	files, err := protodesc.NewFiles(fdSet)
	if err != nil {
		return grpcMethodDesc{}, nil, fmt.Errorf("无法构建 Proto 描述: %v", err)
	}
	return findMethodInFiles(files, method)
}

func (s *RestService) resolveReflectGrpcMethod(
	ctx context.Context,
	target grpcTarget,
	proxyMode string,
	sslVerify bool,
	method string,
) (grpcMethodDesc, *protoregistry.Files, error) {
	symbol := strings.Replace(strings.TrimPrefix(method, "/"), "/", ".", 1)
	filesRaw, err := s.fetchReflectFiles(ctx, target, proxyMode, sslVerify, symbol)
	if err != nil {
		return grpcMethodDesc{}, nil, err
	}
	fdSet := &descriptorpb.FileDescriptorSet{}
	for _, raw := range filesRaw {
		fd := &descriptorpb.FileDescriptorProto{}
		if uerr := proto.Unmarshal(raw, fd); uerr != nil {
			continue
		}
		fdSet.File = append(fdSet.File, fd)
	}
	if len(fdSet.File) == 0 {
		return grpcMethodDesc{}, nil, errors.New("反射未返回方法描述")
	}
	reg, err := protodesc.NewFiles(fdSet)
	if err != nil {
		return grpcMethodDesc{}, nil, fmt.Errorf("无法构建反射描述: %v", err)
	}
	return findMethodInFiles(reg, method)
}

func findMethodInFiles(files *protoregistry.Files, method string) (grpcMethodDesc, *protoregistry.Files, error) {
	svcName, methName, err := splitGrpcMethod(method)
	if err != nil {
		return grpcMethodDesc{}, nil, err
	}
	var found grpcMethodDesc
	var lookErr error
	files.RangeFiles(func(fd protoreflect.FileDescriptor) bool {
		services := fd.Services()
		for i := 0; i < services.Len(); i++ {
			svc := services.Get(i)
			full := string(svc.FullName())
			if full != svcName && string(svc.Name()) != svcName {
				continue
			}
			m := svc.Methods().ByName(protoreflect.Name(methName))
			if m == nil {
				continue
			}
			found = grpcMethodDesc{
				Input:           m.Input(),
				Output:          m.Output(),
				ClientStreaming: m.IsStreamingClient(),
				ServerStreaming: m.IsStreamingServer(),
			}
			return false
		}
		return true
	})
	if found.Input == nil {
		if lookErr != nil {
			return grpcMethodDesc{}, nil, lookErr
		}
		return grpcMethodDesc{}, nil, fmt.Errorf("未找到方法 %s", method)
	}
	return found, files, nil
}

func splitGrpcMethod(method string) (service, name string, err error) {
	method = strings.TrimPrefix(strings.TrimSpace(method), "/")
	i := strings.LastIndex(method, "/")
	if i <= 0 || i == len(method)-1 {
		return "", "", fmt.Errorf("方法格式无效，应为 package.Service/Method")
	}
	return method[:i], method[i+1:], nil
}

func (s *RestService) fetchReflectFiles(
	ctx context.Context,
	target grpcTarget,
	proxyMode string,
	sslVerify bool,
	symbol string,
) ([][]byte, error) {
	files, err := s.reflectFileContainingSymbol(ctx, target, proxyMode, sslVerify, grpcReflectV1, symbol)
	if err != nil && reflectionUnsupported(err) {
		files, err = s.reflectFileContainingSymbol(ctx, target, proxyMode, sslVerify, grpcReflectV1Alpha, symbol)
	}
	return files, err
}

func (s *RestService) reflectFileContainingSymbol(
	ctx context.Context,
	target grpcTarget,
	proxyMode string,
	sslVerify bool,
	path string,
	symbol string,
) ([][]byte, error) {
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

	// ServerReflectionRequest.file_containing_symbol = field 3
	if err := stream.send(encodeStringField(3, symbol)); err != nil {
		return nil, err
	}
	frame, err := stream.recv()
	if err != nil {
		return nil, err
	}
	files, status, err := decodeFileDescriptors(frame)
	if err != nil {
		return nil, err
	}
	if status != nil {
		return nil, status
	}
	if len(files) == 0 {
		return nil, errors.New("反射未找到符号 " + symbol)
	}
	return files, nil
}

func encodeGrpcJSON(md protoreflect.MessageDescriptor, raw string, bytesB64 bool) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		raw = "{}"
	}
	if !bytesB64 {
		var prepErr error
		raw, prepErr = rewriteJSONBytesFields(raw, md, false)
		if prepErr != nil {
			return nil, prepErr
		}
	}
	msg := dynamicpb.NewMessage(md)
	uo := protojson.UnmarshalOptions{DiscardUnknown: true}
	if err := uo.Unmarshal([]byte(raw), msg); err != nil {
		return nil, err
	}
	return proto.Marshal(msg)
}

func decodeGrpcJSON(md protoreflect.MessageDescriptor, wire []byte, bytesB64 bool) (string, error) {
	msg := dynamicpb.NewMessage(md)
	if err := proto.Unmarshal(wire, msg); err != nil {
		return "", err
	}
	mo := protojson.MarshalOptions{Multiline: true, Indent: "  ", EmitUnpopulated: false}
	b, err := mo.Marshal(msg)
	if err != nil {
		return "", err
	}
	s := string(b)
	if !bytesB64 {
		s2, rerr := rewriteJSONBytesFields(s, md, true)
		if rerr == nil {
			s = s2
		}
	}
	return s, nil
}

func exampleJSONForMessage(md protoreflect.MessageDescriptor, bytesB64 bool) (string, error) {
	obj := exampleValueForMessage(md, bytesB64, 0)
	b, err := json.MarshalIndent(obj, "", "  ")
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func exampleValueForMessage(md protoreflect.MessageDescriptor, bytesB64 bool, depth int) map[string]any {
	out := map[string]any{}
	if md == nil || depth > 4 {
		return out
	}
	fields := md.Fields()
	for i := 0; i < fields.Len(); i++ {
		fd := fields.Get(i)
		if fd.IsWeak() {
			continue
		}
		name := string(fd.JSONName())
		if name == "" {
			name = string(fd.Name())
		}
		val := exampleValueForField(fd, bytesB64, depth)
		if fd.IsList() {
			out[name] = []any{val}
			continue
		}
		if fd.IsMap() {
			out[name] = map[string]any{}
			continue
		}
		out[name] = val
	}
	return out
}

func exampleValueForField(fd protoreflect.FieldDescriptor, bytesB64 bool, depth int) any {
	switch fd.Kind() {
	case protoreflect.MessageKind, protoreflect.GroupKind:
		return exampleValueForMessage(fd.Message(), bytesB64, depth+1)
	case protoreflect.BoolKind:
		return false
	case protoreflect.Int32Kind, protoreflect.Sint32Kind, protoreflect.Sfixed32Kind,
		protoreflect.Int64Kind, protoreflect.Sint64Kind, protoreflect.Sfixed64Kind,
		protoreflect.Uint32Kind, protoreflect.Fixed32Kind,
		protoreflect.Uint64Kind, protoreflect.Fixed64Kind:
		return 0
	case protoreflect.FloatKind, protoreflect.DoubleKind:
		return 0
	case protoreflect.BytesKind:
		if bytesB64 {
			return ""
		}
		return ""
	case protoreflect.EnumKind:
		vals := fd.Enum().Values()
		if vals.Len() > 0 {
			return string(vals.Get(0).Name())
		}
		return 0
	default:
		return ""
	}
}

// rewriteJSONBytesFields converts between base64 (protojson) and raw/hex strings.
// toWire=false: user JSON → protojson (raw/hex → base64)
// toWire=true: protojson → user JSON (base64 → raw if utf8 else hex)
func rewriteJSONBytesFields(raw string, md protoreflect.MessageDescriptor, toUser bool) (string, error) {
	var v any
	if err := json.Unmarshal([]byte(raw), &v); err != nil {
		return raw, err
	}
	rewritten := rewriteBytesValue(v, md, toUser)
	b, err := json.MarshalIndent(rewritten, "", "  ")
	if err != nil {
		return raw, err
	}
	return string(b), nil
}

func rewriteBytesValue(v any, md protoreflect.MessageDescriptor, toUser bool) any {
	obj, ok := v.(map[string]any)
	if !ok || md == nil {
		return v
	}
	fields := md.Fields()
	for i := 0; i < fields.Len(); i++ {
		fd := fields.Get(i)
		key := string(fd.JSONName())
		if key == "" {
			key = string(fd.Name())
		}
		cur, exists := obj[key]
		if !exists {
			// also try proto name
			key2 := string(fd.Name())
			cur, exists = obj[key2]
			if !exists {
				continue
			}
			key = key2
		}
		switch {
		case fd.IsMap():
			continue
		case fd.IsList() && fd.Kind() == protoreflect.BytesKind:
			arr, ok := cur.([]any)
			if !ok {
				continue
			}
			for j := range arr {
				arr[j] = convertBytesString(arr[j], toUser)
			}
			obj[key] = arr
		case fd.Kind() == protoreflect.BytesKind:
			obj[key] = convertBytesString(cur, toUser)
		case fd.Kind() == protoreflect.MessageKind || fd.Kind() == protoreflect.GroupKind:
			if fd.IsList() {
				arr, ok := cur.([]any)
				if !ok {
					continue
				}
				for j := range arr {
					arr[j] = rewriteBytesValue(arr[j], fd.Message(), toUser)
				}
				obj[key] = arr
			} else {
				obj[key] = rewriteBytesValue(cur, fd.Message(), toUser)
			}
		}
	}
	return obj
}

func convertBytesString(v any, toUser bool) any {
	s, ok := v.(string)
	if !ok {
		return v
	}
	if toUser {
		raw, err := base64.StdEncoding.DecodeString(s)
		if err != nil {
			raw, err = base64.RawStdEncoding.DecodeString(s)
		}
		if err != nil {
			return s
		}
		if isPrintableUTF8(raw) {
			return string(raw)
		}
		return hex.EncodeToString(raw)
	}
	// to wire (protojson base64)
	if raw, err := hex.DecodeString(s); err == nil && len(s) > 0 && len(s)%2 == 0 {
		return base64.StdEncoding.EncodeToString(raw)
	}
	return base64.StdEncoding.EncodeToString([]byte(s))
}

func isPrintableUTF8(b []byte) bool {
	s := string(b)
	for _, r := range s {
		if r == 0 || r > 0x10ffff {
			return false
		}
	}
	return true
}

func (s *RestService) callGrpc(
	ctx context.Context,
	target grpcTarget,
	proxyMode string,
	sslVerify bool,
	path string,
	headers []model.HeaderEntry,
	payloads [][]byte,
	clientStreaming bool,
	serverStreaming bool,
) (messages [][]byte, statusCode int, statusMsg string, err error) {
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
		return nil, 0, "", err
	}
	req.Header.Set("Content-Type", "application/grpc")
	req.Header.Set("TE", "trailers")
	req.Header.Set("User-Agent", "Askable/1.0")
	for _, h := range headers {
		key := strings.TrimSpace(h.Key)
		if key == "" || h.Disabled {
			continue
		}
		// gRPC metadata keys should be lowercase
		req.Header.Add(strings.ToLower(key), h.Value)
	}

	done := make(chan roundTripResult, 1)
	go func() {
		resp, rtErr := tr.RoundTrip(req)
		done <- roundTripResult{resp: resp, err: rtErr}
	}()

	for _, p := range payloads {
		if werr := writeGRPCFrame(pw, p); werr != nil {
			_ = pw.Close()
			return nil, 0, "", werr
		}
		if !clientStreaming {
			break
		}
	}
	_ = pw.Close() // half-close / end of request stream

	var res roundTripResult
	select {
	case res = <-done:
	case <-ctx.Done():
		return nil, 0, "", ctx.Err()
	}
	if res.err != nil {
		return nil, 0, "", res.err
	}
	resp := res.resp
	if resp == nil {
		return nil, 0, "", errors.New("empty grpc response")
	}
	defer resp.Body.Close()

	if code, ok := grpcStatusOf(resp.Header); ok && code != 0 {
		statusCode = code
		statusMsg = resp.Header.Get("grpc-message")
	}

	for {
		frame, rerr := readGRPCFrame(resp.Body)
		if rerr != nil {
			if errors.Is(rerr, io.EOF) || errors.Is(rerr, io.ErrUnexpectedEOF) {
				break
			}
			// trailers may arrive without more frames
			break
		}
		messages = append(messages, frame)
		if !serverStreaming && !clientStreaming {
			// unary: typically one message
			if len(messages) >= 1 {
				// still drain for trailers
			}
		}
	}

	if resp.Trailer != nil {
		if code, ok := grpcStatusOf(resp.Trailer); ok {
			statusCode = code
			if m := resp.Trailer.Get("grpc-message"); m != "" {
				statusMsg = m
			}
		}
	}
	if statusCode == 0 {
		if code, ok := grpcStatusOf(resp.Header); ok {
			statusCode = code
			if statusMsg == "" {
				statusMsg = resp.Header.Get("grpc-message")
			}
		}
	}
	if statusCode != 0 {
		err = &reflectionStatusError{code: statusCode, msg: statusMsg}
	}
	return messages, statusCode, statusMsg, err
}
