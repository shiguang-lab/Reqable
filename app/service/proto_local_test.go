package service

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseLocalProtoRootAndImportPath(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "api"), 0o755); err != nil {
		t.Fatal(err)
	}
	root := `syntax = "proto3";
package sso.v1;
import "api/common.proto";
import "google/protobuf/empty.proto";
// import "missing.proto";
service User {
  rpc Get (UserReq) returns (UserResp);
  rpc Watch (stream UserReq) returns (stream UserResp);
}
`
	if err := os.WriteFile(filepath.Join(dir, "user.proto"), []byte(root), 0o644); err != nil {
		t.Fatal(err)
	}
	dep := `syntax = "proto3";
package sso.v1;
message Common {}
service Extra {
  rpc Ping (Common) returns (Common);
}
`
	if err := os.WriteFile(filepath.Join(dir, "api", "common.proto"), []byte(dep), 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := parseLocalProto(filepath.Join(dir, "user.proto"), []string{dir})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("services=%d want 2 (%v)", len(got), got)
	}
	if got[0].Name != "sso.v1.Extra" || len(got[0].Methods) != 1 || got[0].Methods[0].Name != "Ping" {
		t.Fatalf("imported service = %+v", got[0])
	}
	if got[1].Name != "sso.v1.User" || len(got[1].Methods) != 2 || got[1].Methods[0].Name != "Get" || got[1].Methods[1].Name != "Watch" {
		t.Fatalf("root service = %+v", got[1])
	}
	if got[1].Methods[0].ClientStreaming || got[1].Methods[0].ServerStreaming {
		t.Fatalf("Get should be unary: %+v", got[1].Methods[0])
	}
	if !got[1].Methods[1].ClientStreaming || !got[1].Methods[1].ServerStreaming {
		t.Fatalf("Watch should be bidi: %+v", got[1].Methods[1])
	}
}

func TestParseLocalProtoMissingImport(t *testing.T) {
	dir := t.TempDir()
	body := `syntax = "proto3";
import "vendor/types.proto";
service User { rpc Get (A) returns (B); }
`
	path := filepath.Join(dir, "user.proto")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := parseLocalProto(path, nil); err == nil {
		t.Fatal("expected unresolved import to fail")
	}
}

func TestParseLocalProtoSiblingWithoutImportPath(t *testing.T) {
	dir := t.TempDir()
	root := `syntax = "proto3";
import "peer.proto";
service S { rpc M (A) returns (B); }
`
	if err := os.WriteFile(filepath.Join(dir, "root.proto"), []byte(root), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "peer.proto"), []byte(`syntax = "proto3"; message P {}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := parseLocalProto(filepath.Join(dir, "root.proto"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Name != "S" || got[0].Methods[0].Name != "M" {
		t.Fatalf("got %+v", got)
	}
}
