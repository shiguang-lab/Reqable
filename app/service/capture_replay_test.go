package service

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/askable/askable/engine/capture"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/platform/cert"
)

func TestReplayRecordCreatesCapturedRows(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "ok")
	}))
	t.Cleanup(upstream.Close)

	tempDir := t.TempDir()
	certMgr, err := cert.NewManager(tempDir)
	if err != nil {
		t.Fatalf("cert.NewManager: %v", err)
	}
	capMgr := capture.NewManager(100)
	srv := proxy.NewServer(proxy.Config{
		CertManager: certMgr,
		CaptureMgr:  capMgr,
	})
	if err := srv.Start("127.0.0.1:0"); err != nil {
		t.Fatalf("proxy Start: %v", err)
	}
	t.Cleanup(func() { _ = srv.Stop() })

	cs := &CaptureService{captureMgr: capMgr, proxySrv: srv}
	seedID, seedSeq := capMgr.NextID()
	seed := &model.TrafficRecord{
		ID:       seedID,
		Sequence: seedSeq,
		Method:   http.MethodGet,
		URL:      upstream.URL + "/replay-me",
		Host:     "127.0.0.1",
		Path:     "/replay-me",
		Scheme:   "http",
		State:    model.StateCompleted,
	}
	capMgr.Upsert(seed)

	before, _ := capMgr.FilterSummaries(model.FilterQuery{})
	beforeCount := len(before)

	if err := cs.ReplayRecordOptions(seed.ID, "debug", false); err != nil {
		t.Fatalf("ReplayRecordOptions: %v", err)
	}
	if err := cs.ReplayRecordOptions(seed.ID, "debug", false); err != nil {
		t.Fatalf("ReplayRecordOptions 2: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	var after []model.TrafficSummary
	for time.Now().Before(deadline) {
		after, _ = capMgr.FilterSummaries(model.FilterQuery{})
		if len(after) >= beforeCount+2 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if len(after) < beforeCount+2 {
		t.Fatalf("expected at least %d captured rows after 2 replays, got %d", beforeCount+2, len(after))
	}
}

func TestReplayInjectsWhenProxyOff(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		_, _ = io.WriteString(w, "direct-ok")
	}))
	t.Cleanup(upstream.Close)

	capMgr := capture.NewManager(100)
	cs := &CaptureService{captureMgr: capMgr} // no proxySrv

	seedID, seedSeq := capMgr.NextID()
	seed := &model.TrafficRecord{
		ID:       seedID,
		Sequence: seedSeq,
		Method:   http.MethodGet,
		URL:      upstream.URL + "/inject-me",
		Host:     "127.0.0.1",
		Path:     "/inject-me",
		Scheme:   "http",
		State:    model.StateCompleted,
	}
	capMgr.Upsert(seed)
	before, _ := capMgr.FilterSummaries(model.FilterQuery{})

	if err := cs.ReplayRecordOptions(seed.ID, "debug", false); err != nil {
		t.Fatalf("ReplayRecordOptions without proxy: %v", err)
	}
	after, _ := capMgr.FilterSummaries(model.FilterQuery{})
	if len(after) != len(before)+1 {
		t.Fatalf("expected synthetic replay row, before=%d after=%d", len(before), len(after))
	}
	var found bool
	for _, row := range after {
		if row.Path == "/inject-me" && row.Source == "replay" && row.StatusCode == 200 {
			found = true
			if row.AppName == "" {
				t.Fatalf("expected self AppName on injected replay row")
			}
		}
	}
	if !found {
		t.Fatalf("injected replay row not found: %#v", after)
	}
}
