package storage

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestCaptureWALAppendLoadDeleteCompactAndReset(t *testing.T) {
	dir := t.TempDir()
	walPath := filepath.Join(dir, "live_meta.jsonl")
	wal, err := OpenCaptureWAL(walPath)
	if err != nil {
		t.Fatalf("OpenCaptureWAL: %v", err)
	}
	defer wal.Close()

	now := time.Now()
	icons := map[string]string{
		"com.example.app": "data:image/png;base64,ICON1",
	}
	r1 := &model.TrafficRecord{
		ID:          "1",
		Sequence:    1,
		Method:      "POST",
		Host:        "api.example.com",
		Path:        "/v1/bin",
		URL:         "https://api.example.com/v1/bin",
		Protocol:    "HTTP/1.1",
		State:       model.StateConnecting,
		AppID:       "com.example.app",
		AppName:     "Example",
		ReqIsBinary: true,
		ReqBody:     []byte{0x01, 0x02, 0x03},
		ReqBodyHex:  "010203",
		CreatedAt:   now,
	}
	r2 := &model.TrafficRecord{
		ID:         "2",
		Sequence:   2,
		Method:     "GET",
		Host:       "api.example.com",
		Path:       "/v1/blob",
		URL:        "https://api.example.com/v1/blob",
		Protocol:   "h2",
		State:      model.StateCompleted,
		AppID:      "com.example.app",
		AppName:    "Example",
		BlobOffset: 128,
		BlobLength: 4096,
		CreatedAt:  now,
		UpdatedAt:  now.Add(15 * time.Millisecond),
	}
	r3 := &model.TrafficRecord{
		ID:       "3",
		Sequence: 3,
		Method:   "DELETE",
		Host:     "api.example.com",
		Path:     "/v1/remove",
		URL:      "https://api.example.com/v1/remove",
		Protocol: "HTTP/1.1",
		State:    model.StateCompleted,
	}

	if err := wal.AppendUpserts([]*model.TrafficRecord{r1, r2, r3}, icons); err != nil {
		t.Fatalf("AppendUpserts 1: %v", err)
	}
	// Verify icon entry emitted only once across all 3 records.
	if wal.LineCount() != 4 {
		t.Fatalf("expected 4 WAL lines (1 icon + 3 upserts), got %d", wal.LineCount())
	}

	// Update record 2 note and delete record 3.
	r2.Note = "updated-note"
	if err := wal.AppendUpserts([]*model.TrafficRecord{r2}, icons); err != nil {
		t.Fatalf("AppendUpserts update: %v", err)
	}
	if err := wal.AppendDeletes([]string{"3"}); err != nil {
		t.Fatalf("AppendDeletes: %v", err)
	}

	// Simulate partial corrupt trailing line after crash.
	if err := os.WriteFile(walPath, append(mustReadFile(t, walPath), []byte(`{"op":"upsert","trunc`)...), 0o644); err != nil {
		t.Fatalf("append corrupt tail: %v", err)
	}
	_ = wal.Close()

	wal2, err := OpenCaptureWAL(walPath)
	if err != nil {
		t.Fatalf("reopen WAL: %v", err)
	}
	defer wal2.Close()

	recs, loadedIcons, err := wal2.Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(recs) != 2 {
		t.Fatalf("expected 2 live records, got %d", len(recs))
	}
	if recs[0].ID != "1" || string(recs[0].ReqBody) != "\x01\x02\x03" {
		t.Fatalf("unexpected r1 after load: %#v", recs[0])
	}
	if recs[0].State != model.StateAborted {
		t.Fatalf("expected in-flight state normalized to aborted, got %q", recs[0].State)
	}
	if recs[0].AppIcon != "data:image/png;base64,ICON1" {
		t.Fatalf("expected restored AppIcon, got %q", recs[0].AppIcon)
	}
	if recs[1].ID != "2" || recs[1].Note != "updated-note" || recs[1].BlobOffset != 128 || recs[1].BlobLength != 4096 {
		t.Fatalf("unexpected r2 after load: %#v", recs[1])
	}
	if loadedIcons["com.example.app"] != "data:image/png;base64,ICON1" {
		t.Fatalf("expected loaded icon map entry")
	}

	// Compact should trim down to 1 icon + 2 live upserts = 3 lines.
	if err := wal2.Compact(recs, loadedIcons); err != nil {
		t.Fatalf("Compact: %v", err)
	}
	if wal2.LineCount() != 3 {
		t.Fatalf("expected 3 compacted lines, got %d", wal2.LineCount())
	}
	recsAfterCompact, _, err := wal2.Load()
	if err != nil || len(recsAfterCompact) != 2 {
		t.Fatalf("unexpected Load after Compact: len=%d err=%v", len(recsAfterCompact), err)
	}

	if err := wal2.Reset(); err != nil {
		t.Fatalf("Reset: %v", err)
	}
	recsAfterReset, _, err := wal2.Load()
	if err != nil || len(recsAfterReset) != 0 {
		t.Fatalf("expected 0 records after Reset, got %d err=%v", len(recsAfterReset), err)
	}
}

func TestCaptureWALCap50kRecords(t *testing.T) {
	if MaxWALPersistedRecords != 50000 {
		t.Fatalf("expected MaxWALPersistedRecords=50000, got %d", MaxWALPersistedRecords)
	}
	recs := make([]*model.TrafficRecord, 50005)
	for i := range recs {
		recs[i] = &model.TrafficRecord{
			ID:       fmt.Sprintf("%d", i+1),
			Sequence: int64(i + 1),
			Method:   "GET",
			Host:     "example.com",
			Path:     "/",
			State:    model.StateCompleted,
		}
	}
	walPath := filepath.Join(t.TempDir(), "big.jsonl")
	wal, err := OpenCaptureWAL(walPath)
	if err != nil {
		t.Fatalf("OpenCaptureWAL: %v", err)
	}
	defer wal.Close()
	if err := wal.AppendUpserts(recs, nil); err != nil {
		t.Fatalf("AppendUpserts 50005: %v", err)
	}
	loaded, _, err := wal.Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(loaded) != MaxWALPersistedRecords {
		t.Fatalf("expected capped %d records, got %d", MaxWALPersistedRecords, len(loaded))
	}
	if loaded[0].ID != "6" || loaded[len(loaded)-1].ID != "50005" {
		t.Fatalf("unexpected window: first=%s last=%s", loaded[0].ID, loaded[len(loaded)-1].ID)
	}
}

func mustReadFile(t *testing.T, p string) []byte {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("ReadFile %s: %v", p, err)
	}
	return b
}
