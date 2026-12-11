package service

import (
	"strings"
	"testing"
)

func TestToolboxHashAndTransform(t *testing.T) {
	svc := NewToolboxService()
	md5 := svc.Hash("MD5", "abc")
	if md5.Error != "" || md5.Output != "900150983cd24fb0d6963f7d28e17f72" {
		t.Fatalf("unexpected md5 result: %+v", md5)
	}
	encoded := svc.Transform("encode", "Base64", "hello")
	if encoded.Output != "aGVsbG8=" {
		t.Fatalf("unexpected base64 result: %+v", encoded)
	}
	decoded := svc.Transform("decode", "Base64", encoded.Output)
	if decoded.Output != "hello" {
		t.Fatalf("unexpected base64 decode: %+v", decoded)
	}
}

func TestToolboxAESCBCAndGCMRoundTrip(t *testing.T) {
	svc := NewToolboxService()
	for _, mode := range []string{"AES - CBC", "AES - GCM", "AES - CTR"} {
		enc := svc.AES("encrypt", mode, "0123456789abcdef", "", "askable", "base64")
		if enc.Error != "" {
			t.Fatalf("%s encrypt failed: %s", mode, enc.Error)
		}
		dec := svc.AES("decrypt", mode, "0123456789abcdef", "", enc.Output, "base64")
		if dec.Error != "" || dec.Output != "askable" {
			t.Fatalf("%s decrypt failed: %+v", mode, dec)
		}
	}
}

func TestToolboxUUIDAndTimestamp(t *testing.T) {
	svc := NewToolboxService()
	id := svc.UUID()
	if id.Error != "" || len(strings.Split(id.Output, "-")) != 5 {
		t.Fatalf("unexpected uuid: %+v", id)
	}
	ts := svc.ParseTimestamp("1700000000")
	if ts.Error != "" || !strings.Contains(ts.Meta, "秒") {
		t.Fatalf("unexpected timestamp result: %+v", ts)
	}
}
