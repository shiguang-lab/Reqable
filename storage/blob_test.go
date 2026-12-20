package storage

import (
	"container/list"
	"path/filepath"
	"strings"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestBlobStorePutGetEvictAndReset(t *testing.T) {
	dir := t.TempDir()
	bs, err := NewBlobStore(filepath.Join(dir, "live_blobs.dat"))
	if err != nil {
		t.Fatalf("NewBlobStore: %v", err)
	}
	defer bs.Close()

	in := model.ColdPayload{
		ReqBody:      []byte("req-bytes"),
		ReqBodyText:  "req-text",
		ReqBodyHex:   "726571",
		RespBodyText: "resp-text",
		RespBodyHex:  "72657370",
		CertPEM:      "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----",
		WSFrames: []model.WSFrame{
			{Seq: 1, Direction: "send", Opcode: "text", PayloadText: "hi", Size: 2},
		},
	}

	off, length, err := bs.Put(in)
	if err != nil {
		t.Fatalf("Put: %v", err)
	}

	got, ok := bs.Get(off, length)
	if !ok {
		t.Fatal("expected LRU hit")
	}
	if string(got.ReqBody) != "req-bytes" || got.RespBodyText != "resp-text" || len(got.WSFrames) != 1 || got.CertPEM != in.CertPEM {
		t.Fatalf("unexpected payload from LRU: %#v", got)
	}

	// Clear LRU and verify read from disk file.
	bs.mu.Lock()
	bs.lruList.Init()
	bs.lruMap = make(map[int64]*list.Element)
	bs.lruBytes = 0
	bs.lruMaxBytes = 1024
	bs.mu.Unlock()

	diskGot, ok := bs.Get(off, length)
	if !ok || string(diskGot.ReqBody) != "req-bytes" || diskGot.RespBodyText != "resp-text" {
		t.Fatalf("expected disk readback, got ok=%v payload=%#v", ok, diskGot)
	}

	// Verify LRU eviction still reads back from disk cleanly.
	big := model.ColdPayload{RespBodyText: strings.Repeat("x", 900)}
	off2, len2, err := bs.Put(big)
	if err != nil {
		t.Fatalf("Put big: %v", err)
	}
	if got2, ok := bs.Get(off2, len2); !ok || len(got2.RespBodyText) != 900 {
		t.Fatalf("expected big payload readback, got ok=%v len=%d", ok, len(got2.RespBodyText))
	}
	if got1Again, ok := bs.Get(off, length); !ok || got1Again.RespBodyText != "resp-text" {
		t.Fatalf("expected evicted item still readable from disk, got ok=%v", ok)
	}

	if err := bs.Reset(); err != nil {
		t.Fatalf("Reset: %v", err)
	}
	if _, ok := bs.Get(off, length); ok {
		t.Fatal("expected miss after Reset")
	}
}

func TestBlobStorePersistentReopenReadOnlyAndCopyRaw(t *testing.T) {
	dir := t.TempDir()
	blobPath := filepath.Join(dir, "blobs.dat")
	bs, err := OpenBlobStore(blobPath, false)
	if err != nil {
		t.Fatalf("OpenBlobStore: %v", err)
	}
	off1, len1, err := bs.Put(model.ColdPayload{RespBodyText: "first-payload"})
	if err != nil {
		t.Fatalf("Put 1: %v", err)
	}
	if err := bs.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	bs2, err := OpenBlobStore(blobPath, false)
	if err != nil {
		t.Fatalf("reopen OpenBlobStore: %v", err)
	}
	off2, len2, err := bs2.Put(model.ColdPayload{RespBodyText: "second-payload"})
	if err != nil {
		t.Fatalf("Put 2: %v", err)
	}
	if off2 != off1+len1 {
		t.Fatalf("expected append offset %d, got %d", off1+len1, off2)
	}
	raw1, err := bs2.ReadRaw(off1, len1)
	if err != nil {
		t.Fatalf("ReadRaw: %v", err)
	}
	dst, err := OpenBlobStore(filepath.Join(dir, "copy.dat"), false)
	if err != nil {
		t.Fatalf("dst OpenBlobStore: %v", err)
	}
	copyOff, copyLen, err := dst.PutRaw(raw1)
	if err != nil {
		t.Fatalf("PutRaw: %v", err)
	}
	_ = bs2.Close()
	_ = dst.Close()

	ro, err := NewReadOnlyBlobStore(blobPath)
	if err != nil {
		t.Fatalf("NewReadOnlyBlobStore: %v", err)
	}
	defer ro.Close()
	if got1, ok := ro.Get(off1, len1); !ok || got1.RespBodyText != "first-payload" {
		t.Fatalf("unexpected ro get 1: ok=%v %#v", ok, got1)
	}
	if got2, ok := ro.Get(off2, len2); !ok || got2.RespBodyText != "second-payload" {
		t.Fatalf("unexpected ro get 2: ok=%v %#v", ok, got2)
	}
	if _, _, err := ro.Put(model.ColdPayload{}); err == nil {
		t.Fatal("expected read-only Put error")
	}

	roCopy, err := NewReadOnlyBlobStore(filepath.Join(dir, "copy.dat"))
	if err != nil {
		t.Fatalf("NewReadOnlyBlobStore copy: %v", err)
	}
	defer roCopy.Close()
	if gotCopy, ok := roCopy.Get(copyOff, copyLen); !ok || gotCopy.RespBodyText != "first-payload" {
		t.Fatalf("unexpected roCopy get: ok=%v %#v", ok, gotCopy)
	}
}
