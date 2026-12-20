package service

import (
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
)

func demoProtoPath(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	root := filepath.Clean(filepath.Join(filepath.Dir(file), "..", ".."))
	return filepath.Join(root, "samples", "demo_user.proto")
}

func TestResolveLocalGrpcMethodAndExample(t *testing.T) {
	path := demoProtoPath(t)
	md, files, err := resolveLocalGrpcMethod(path, nil, "demo.v1.UserService/GetUser")
	if err != nil {
		t.Fatalf("resolveLocalGrpcMethod: %v", err)
	}
	if files == nil || md.Input == nil || md.Output == nil {
		t.Fatal("missing descriptors")
	}
	if md.ClientStreaming || md.ServerStreaming {
		t.Fatal("GetUser should be unary")
	}
	body, err := exampleJSONForMessage(md.Input, true)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(body, `"id"`) {
		t.Fatalf("example missing id: %s", body)
	}
	wire, err := encodeGrpcJSON(md.Input, `{"id":"u1"}`, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(wire) == 0 {
		t.Fatal("empty wire")
	}
	out, err := decodeGrpcJSON(md.Input, wire, true)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "u1") {
		t.Fatalf("roundtrip: %s", out)
	}
}

func TestResolveLocalStreamingFlags(t *testing.T) {
	path := demoProtoPath(t)
	cases := []struct {
		method string
		client bool
		server bool
	}{
		{"demo.v1.UserService/ListUsers", false, true},
		{"demo.v1.UserService/CreateUsers", true, false},
		{"demo.v1.UserService/Chat", true, true},
	}
	for _, tc := range cases {
		md, _, err := resolveLocalGrpcMethod(path, nil, tc.method)
		if err != nil {
			t.Fatalf("%s: %v", tc.method, err)
		}
		if md.ClientStreaming != tc.client || md.ServerStreaming != tc.server {
			t.Fatalf("%s: got client=%v server=%v", tc.method, md.ClientStreaming, md.ServerStreaming)
		}
	}
}

func TestBuildGrpcExampleLocal(t *testing.T) {
	svc := &RestService{}
	out := svc.BuildGrpcExample(GrpcExampleInput{
		Method:      "demo.v1.UserService/GetUser",
		ProtoSource: "local",
		ProtoPath:   demoProtoPath(t),
	})
	if !out.OK || out.Error != "" {
		t.Fatalf("BuildGrpcExample: %+v", out)
	}
	if !strings.Contains(out.Body, "id") {
		t.Fatalf("body=%s", out.Body)
	}
}

func TestEffectiveGrpcProxyMode(t *testing.T) {
	if got := effectiveGrpcProxyMode(false, "debug"); got != "none" {
		t.Fatalf("expected none, got %s", got)
	}
	if got := effectiveGrpcProxyMode(true, "system"); got != "system" {
		t.Fatalf("expected system, got %s", got)
	}
}

func TestSplitGrpcScriptMessages(t *testing.T) {
	got := splitGrpcScriptMessages("{\"a\":1}\n{\"b\":2}")
	if len(got) != 2 {
		t.Fatalf("lines: %v", got)
	}
	arr := splitGrpcScriptMessages(`[{"id":"1"},{"id":"2"}]`)
	if len(arr) != 2 || !strings.Contains(arr[0], "1") {
		t.Fatalf("array: %v", arr)
	}
}

func TestInjectGrpcCapture(t *testing.T) {
	capMgr := capture.NewManager(100)
	svc := &RestService{capMgr: capMgr}
	target := grpcTarget{addr: "127.0.0.1:50051", host: "127.0.0.1", useTLS: false}
	svc.injectGrpcCapture(
		target,
		"/demo.v1.UserService/GetUser",
		[]model.HeaderEntry{{Key: "authorization", Value: "Bearer x"}},
		`{"id":"1"}`,
		`{"id":"1","name":"a"}`,
		0,
		"",
		time.Now().Add(-5*time.Millisecond),
		nil,
	)
	recs := capMgr.ExportSnapshot()
	if len(recs) != 1 {
		t.Fatalf("want 1 record, got %d", len(recs))
	}
	rec := recs[0]
	if rec.Protocol != "gRPC" || rec.MediaCategory != model.MediaGRPC {
		t.Fatalf("protocol/media: %s %s", rec.Protocol, rec.MediaCategory)
	}
	if rec.Path != "/demo.v1.UserService/GetUser" || rec.StatusCode != 200 {
		t.Fatalf("path/status: %s %d", rec.Path, rec.StatusCode)
	}
}
