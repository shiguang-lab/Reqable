package storage

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/askable/askable/engine/model"
)

func TestDebugHistoryIndexedStorageAndLegacyFallback(t *testing.T) {
	dir := t.TempDir()
	st, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	largeBody := strings.Repeat("Z", 16*1024)
	now := time.Now()
	recs := []*model.TrafficRecord{
		{
			ID:           "1",
			Sequence:     1,
			Method:       "GET",
			Host:         "api.example.com",
			Path:         "/small",
			URL:          "https://api.example.com/small",
			Protocol:     "HTTP/1.1",
			State:        model.StateCompleted,
			AppID:        "com.test.app",
			AppName:      "TestApp",
			AppIcon:      "data:image/png;base64,ICON",
			RespBodyText: "ok",
			CreatedAt:    now,
		},
		{
			ID:           "2",
			Sequence:     2,
			Method:       "POST",
			Host:         "api.example.com",
			Path:         "/large",
			URL:          "https://api.example.com/large",
			Protocol:     "h2",
			State:        model.StateCompleted,
			AppID:        "com.test.app",
			AppName:      "TestApp",
			AppIcon:      "data:image/png;base64,ICON",
			RespBodyText: largeBody,
			CreatedAt:    now.Add(10 * time.Millisecond),
		},
	}

	meta := model.DebugSessionMeta{
		ID:        "sess_indexed_1",
		StartedAt: now.UnixMilli(),
		EndedAt:   now.Add(10 * time.Millisecond).UnixMilli(),
	}
	if err := st.SaveDebugSessionIndexed(meta, recs, nil); err != nil {
		t.Fatalf("SaveDebugSessionIndexed: %v", err)
	}

	// Verify indexed directory files exist and legacy .json.gz does not.
	metaPath, blobPath := st.DebugSessionPaths("sess_indexed_1")
	if _, err := os.Stat(metaPath); err != nil {
		t.Fatalf("expected meta.jsonl at %s: %v", metaPath, err)
	}
	if _, err := os.Stat(blobPath); err != nil {
		t.Fatalf("expected blobs.dat at %s: %v", blobPath, err)
	}

	// LoadDebugSessionIndex should return offloaded metadata for r2 (not hydrated upfront).
	idxRecs, bs, err := st.LoadDebugSessionIndex("sess_indexed_1")
	if err != nil {
		t.Fatalf("LoadDebugSessionIndex: %v", err)
	}
	if bs == nil {
		t.Fatal("expected non-nil read-only BlobStore")
	}
	defer bs.Close()
	if len(idxRecs) != 2 {
		t.Fatalf("expected 2 index records, got %d", len(idxRecs))
	}
	if idxRecs[1].BlobLength <= 0 || idxRecs[1].RespBodyText != "" {
		t.Fatalf("expected record 2 cold body offloaded in index load, got blobLen=%d bodyLen=%d", idxRecs[1].BlobLength, len(idxRecs[1].RespBodyText))
	}
	hydrated := HydrateDebugRecord(idxRecs[1], bs)
	if hydrated.RespBodyText != largeBody {
		t.Fatalf("expected hydrated large body length %d, got %d", len(largeBody), len(hydrated.RespBodyText))
	}

	// DeleteDebugSession removes indexed directory.
	if err := st.DeleteDebugSession("sess_indexed_1"); err != nil {
		t.Fatalf("DeleteDebugSession: %v", err)
	}
	if _, err := os.Stat(filepath.Dir(metaPath)); !os.IsNotExist(err) {
		t.Fatalf("expected indexed session dir removed, err=%v", err)
	}

	// ClearDebugSessions removes all indexed sessions.
	if err := st.SaveDebugSessionIndexed(meta, recs, nil); err != nil {
		t.Fatalf("re-save indexed: %v", err)
	}
	if err := st.ClearDebugSessions(); err != nil {
		t.Fatalf("ClearDebugSessions: %v", err)
	}
	listed, err := st.ListDebugSessions(0)
	if err != nil || len(listed) != 0 {
		t.Fatalf("expected 0 sessions after ClearDebugSessions, got %d err=%v", len(listed), err)
	}
	if _, err := os.Stat(filepath.Dir(metaPath)); !os.IsNotExist(err) {
		t.Fatalf("expected indexed session dir removed after ClearDebugSessions")
	}
}
