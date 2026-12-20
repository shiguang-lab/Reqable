package capture

import (
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestBuildWorkbenchHierarchicalPathTree(t *testing.T) {
	mgr := NewManager(100)
	mgr.Upsert(&model.TrafficRecord{
		ID:            "1",
		Sequence:      1,
		Method:        "POST",
		Scheme:        "https",
		Host:          "clients4.google.com",
		Path:          "/chrome-sync/command",
		MediaCategory: model.MediaUnknown,
	})
	mgr.Upsert(&model.TrafficRecord{
		ID:            "2",
		Sequence:      2,
		Method:        "GET",
		Scheme:        "https",
		Host:          "clients4.google.com",
		Path:          "/chrome-sync/status",
		MediaCategory: model.MediaJSON,
	})

	wb := mgr.BuildWorkbench(model.FilterQuery{})
	if len(wb.Domains) != 1 || wb.Domains[0].Host != "clients4.google.com" {
		t.Fatalf("unexpected domains: %#v", wb.Domains)
	}
	root := wb.Domains[0]
	if len(root.Children) != 1 || root.Children[0].Segment != "chrome-sync" || root.Children[0].Count != 2 {
		t.Fatalf("expected chrome-sync parent node with count 2, got %#v", root.Children)
	}
	sub := root.Children[0].Children
	if len(sub) != 2 || sub[0].Segment != "command" || !sub[0].IsLeaf || sub[1].Segment != "status" || sub[1].MediaCategory != model.MediaJSON {
		t.Fatalf("expected command and status leaf nodes, got %#v", sub)
	}
}

func TestManagerMemoryBudgetEvictionAndSelectiveHeaders(t *testing.T) {
	mgr := NewManager(100)
	mgr.maxMemoryBytes = 2500

	for i := 1; i <= 5; i++ {
		id := string(rune('0' + i))
		mgr.Upsert(&model.TrafficRecord{
			ID:           id,
			Sequence:     int64(i),
			Method:       "GET",
			Scheme:       "https",
			Host:         "example.com",
			Path:         "/api",
			AppID:        "com.example.app",
			AppIcon:      "data:image/png;base64,ICON",
			RespBodyText: string(make([]byte, 700)),
			ReqHeaders: []model.HeaderEntry{
				{Key: "Authorization", Value: "Bearer tok"},
				{Key: "X-Unused", Value: "ignore"},
			},
			RespHeaders: []model.HeaderEntry{
				{Key: "Content-Type", Value: "application/json"},
			},
		})
	}

	itemsDefault, total := mgr.FilterSummaries(model.FilterQuery{})
	if total >= 5 || total == 0 {
		t.Fatalf("expected oldest records evicted by memory budget, got total=%d", total)
	}
	for _, it := range itemsDefault {
		if it.ReqHeaders != nil || it.RespHeaders != nil {
			t.Fatalf("expected summary headers omitted when HeaderKeys is empty, got req=%v resp=%v", it.ReqHeaders, it.RespHeaders)
		}
	}

	itemsFiltered, _ := mgr.FilterSummaries(model.FilterQuery{
		HeaderKeys: []string{"reqHeader:authorization", "respHeader:content-type"},
	})
	if len(itemsFiltered) == 0 {
		t.Fatal("expected filtered items")
	}
	if itemsFiltered[0].ReqHeaders["authorization"] != "Bearer tok" || itemsFiltered[0].ReqHeaders["x-unused"] != "" {
		t.Fatalf("unexpected projected reqHeaders: %#v", itemsFiltered[0].ReqHeaders)
	}
	if itemsFiltered[0].RespHeaders["content-type"] != "application/json" {
		t.Fatalf("unexpected projected respHeaders: %#v", itemsFiltered[0].RespHeaders)
	}
}

type fakePayloadStore struct {
	next int64
	data map[int64]model.ColdPayload
}

func (f *fakePayloadStore) Put(p model.ColdPayload) (int64, int64, error) {
	if f.data == nil {
		f.data = make(map[int64]model.ColdPayload)
	}
	f.next++
	f.data[f.next] = p
	return f.next, int64(len(p.RespBodyText) + len(p.ReqBodyText) + 1), nil
}

func (f *fakePayloadStore) Get(offset, length int64) (model.ColdPayload, bool) {
	p, ok := f.data[offset]
	return p, ok
}

func (f *fakePayloadStore) Reset() error {
	f.data = make(map[int64]model.ColdPayload)
	return nil
}

func TestManagerBlobOffloadDeepSearchAndIncrementalSync(t *testing.T) {
	mgr := NewManager(100)
	ps := &fakePayloadStore{}
	mgr.SetPayloadStore(ps)

	bigResp := strings.Repeat("A", 5000) + `"needle_token"`
	mgr.Upsert(&model.TrafficRecord{
		ID:           "1",
		Sequence:     1,
		Method:       "POST",
		Scheme:       "https",
		Host:         "api.example.com",
		Path:         "/v1/items",
		StatusCode:   200,
		State:        model.StateCompleted,
		ReqBody:      []byte("req-payload"),
		ReqBodyText:  "req-payload",
		RespBodyText: bigResp,
		RespBodySize: int64(len(bigResp)),
	})

	// Internal hot record should have cold payload cleared.
	mgr.mu.RLock()
	hot := mgr.byID["1"]
	mgr.mu.RUnlock()
	if hot.RespBodyText != "" || hot.ReqBody != nil || hot.BlobLength <= 0 {
		t.Fatalf("expected cold fields offloaded, got blobLen=%d respLen=%d", hot.BlobLength, len(hot.RespBodyText))
	}

	// GetByID must hydrate transparently.
	full, ok := mgr.GetByID("1")
	if !ok || full.RespBodyText != bigResp || string(full.ReqBody) != "req-payload" {
		t.Fatalf("expected hydrated GetByID, got ok=%v respLen=%d", ok, len(full.RespBodyText))
	}

	// Body search must still match offloaded payloads.
	items, _, inc, _, v1 := mgr.FilterSummariesDelta(model.FilterQuery{
		Conditions: []model.SearchCondition{{
			Enabled: true,
			Scope:   model.ScopeRespBody,
			Pattern: "needle_token",
		}},
	})
	if inc || len(items) != 1 || items[0].ID != "1" {
		t.Fatalf("expected deep body search match, got inc=%v items=%#v", inc, items)
	}

	// Incremental sync when nothing changed returns empty delta.
	delta0, removed0, inc0, _, vSame := mgr.FilterSummariesDelta(model.FilterQuery{SinceVersion: v1})
	if !inc0 || len(delta0) != 0 || len(removed0) != 0 || vSame != v1 {
		t.Fatalf("expected empty incremental delta, got inc=%v len=%d", inc0, len(delta0))
	}

	// Upsert record 2 and verify incremental delta returns only record 2.
	mgr.Upsert(&model.TrafficRecord{
		ID:         "2",
		Sequence:   2,
		Method:     "GET",
		Scheme:     "https",
		Host:       "api.example.com",
		Path:       "/v1/ping",
		StatusCode: 200,
		State:      model.StateCompleted,
	})
	delta1, removed1, inc1, total1, v2 := mgr.FilterSummariesDelta(model.FilterQuery{
		SinceVersion: v1,
		StatusGroups: []string{"2xx"},
	})
	if !inc1 || total1 != 2 || len(delta1) != 1 || delta1[0].ID != "2" || len(removed1) != 0 {
		t.Fatalf("expected incremental delta with id=2, got inc=%v delta=%#v removed=%v", inc1, delta1, removed1)
	}

	// Mutate record 2 status to 500 so it stops matching 2xx filter -> should appear in removedIDs.
	mgr.Upsert(&model.TrafficRecord{
		ID:         "2",
		Sequence:   2,
		Method:     "GET",
		Scheme:     "https",
		Host:       "api.example.com",
		Path:       "/v1/ping",
		StatusCode: 500,
		State:      model.StateCompleted,
	})
	delta2, removed2, inc2, _, _ := mgr.FilterSummariesDelta(model.FilterQuery{
		SinceVersion: v2,
		StatusGroups: []string{"2xx"},
	})
	if !inc2 || len(delta2) != 0 || len(removed2) != 1 || removed2[0] != "2" {
		t.Fatalf("expected id=2 in removedIDs, got delta=%#v removed=%v", delta2, removed2)
	}
}

func TestIncrementalWorkbenchDirtyExportAndBookmarks(t *testing.T) {
	mgr := NewManager(3)
	// First build sets wb.inited = true.
	snap0, _ := mgr.BuildWorkbenchCached(0)
	if snap0.TotalCount != 0 {
		t.Fatalf("expected 0 total, got %d", snap0.TotalCount)
	}

	mgr.Upsert(&model.TrafficRecord{
		ID:            "1",
		Sequence:      1,
		Host:          "a.example.com",
		Path:          "/v1/users",
		Scheme:        "https",
		MediaCategory: model.MediaJSON,
		AppID:         "app.one",
		AppName:       "One",
		AppIcon:       "icon-1",
		State:         model.StateConnecting,
	})
	d1 := mgr.ExportDirtySince(0)
	if !d1.FullReset || len(d1.Upserts) != 1 || d1.AppIcons["app.one"] != "icon-1" {
		t.Fatalf("unexpected d1: %+v", d1)
	}
	v1 := d1.Version
	sv1 := mgr.StructVersion()

	// Status/note-only update shouldn't bump StructVersion or rebuild workbench content.
	mgr.Upsert(&model.TrafficRecord{
		ID:            "1",
		Sequence:      1,
		Host:          "a.example.com",
		Path:          "/v1/users",
		Scheme:        "https",
		StatusCode:    200,
		MediaCategory: model.MediaJSON,
		AppID:         "app.one",
		AppName:       "One",
		AppIcon:       "icon-1",
		State:         model.StateCompleted,
	})
	if mgr.StructVersion() != sv1 {
		t.Fatalf("expected StructVersion unchanged on status update (%d != %d)", mgr.StructVersion(), sv1)
	}
	snapAfterStatus, _ := mgr.BuildWorkbenchCached(1)
	if snapAfterStatus.TotalCount != 1 || len(snapAfterStatus.Domains) != 1 || len(snapAfterStatus.Domains[0].Children) != 1 {
		t.Fatalf("unexpected snapAfterStatus: %+v", snapAfterStatus)
	}

	// Add 2nd, 3rd, and 4th record to trigger eviction of record "1" (maxCapacity=3).
	for i := 2; i <= 4; i++ {
		mgr.Upsert(&model.TrafficRecord{
			ID:            fmt.Sprintf("%d", i),
			Sequence:      int64(i),
			Host:          fmt.Sprintf("host%d.example.com", i),
			Path:          "/p",
			Scheme:        "https",
			MediaCategory: model.MediaJSON,
			AppID:         fmt.Sprintf("app.%d", i),
			AppName:       fmt.Sprintf("App%d", i),
			State:         model.StateCompleted,
		})
	}
	_, _ = mgr.SetFavorite("2", true)

	d2 := mgr.ExportDirtySince(v1)
	if d2.FullReset {
		t.Fatalf("expected incremental dirty export after eviction, got FullReset")
	}
	if len(d2.DeletedIDs) != 1 || d2.DeletedIDs[0] != "1" {
		t.Fatalf("expected evicted ID '1' in DeletedIDs, got %v", d2.DeletedIDs)
	}
	if len(d2.Upserts) != 3 {
		t.Fatalf("expected 3 dirty upserts (2,3,4), got %d", len(d2.Upserts))
	}
	mgr.AckPersistedVersion(d2.Version)

	incSnap, _ := mgr.BuildWorkbenchCached(3)
	if incSnap.TotalCount != 3 || incSnap.FavoriteCount != 1 || len(incSnap.Domains) != 3 {
		t.Fatalf("unexpected incremental snapshot after eviction: %+v", incSnap)
	}

	// Compare incremental snapshot against fresh full rebuild.
	mgr2 := NewManager(3)
	mgr2.LoadRecords(mgr.ExportSnapshot())
	freshSnap, _ := mgr2.BuildWorkbenchCached(3)
	if !reflect.DeepEqual(incSnap, freshSnap) {
		t.Fatalf("incremental snapshot diverged from fresh rebuild:\ninc:   %+v\nfresh: %+v", incSnap, freshSnap)
	}

	bmCounts := mgr.CountBookmarksBatch([]model.BookmarkItem{
		{Host: "host2.example.com", Path: "/p"},
		{Host: "missing.example.com"},
	})
	if len(bmCounts) != 2 || bmCounts[0] != 1 || bmCounts[1] != 0 {
		t.Fatalf("unexpected bookmark batch counts: %v", bmCounts)
	}
}

func TestClearDropsPreClearInFlightUpdatesAndResetsIDs(t *testing.T) {
	mgr := NewManager(100)
	oldID, oldSeq, oldGen := mgr.NextIDWithGen()
	inFlight := &model.TrafficRecord{
		ID:       oldID,
		Sequence: oldSeq,
		ClearGen: oldGen,
		Host:     "longpoll.example.com",
		Path:     "/watch",
		State:    model.StateSending,
	}
	mgr.Upsert(inFlight)
	if mgr.Count() != 1 {
		t.Fatalf("expected 1 record before clear, got %d", mgr.Count())
	}

	mgr.Clear()
	if mgr.Count() != 0 {
		t.Fatalf("expected 0 records after clear, got %d", mgr.Count())
	}

	// Simulate pre-clear long-poll/WebSocket finishing after Clear() — must be ignored.
	inFlight.State = model.StateCompleted
	inFlight.StatusCode = 200
	mgr.Upsert(inFlight)
	if mgr.Count() != 0 {
		t.Fatalf("expected pre-clear in-flight record to be dropped after Clear(), got count=%d", mgr.Count())
	}

	// Subsequent request after Clear() must start cleanly from ID/Sequence 1 without colliding.
	newID, newSeq, newGen := mgr.NextIDWithGen()
	if newID != "1" || newSeq != 1 || newGen == oldGen {
		t.Fatalf("expected fresh id=1 seq=1 newGen!=%d, got id=%s seq=%d gen=%d", oldGen, newID, newSeq, newGen)
	}
	mgr.Upsert(&model.TrafficRecord{
		ID:       newID,
		Sequence: newSeq,
		ClearGen: newGen,
		Host:     "fresh.example.com",
		Path:     "/ok",
		State:    model.StateCompleted,
	})
	if mgr.Count() != 1 {
		t.Fatalf("expected 1 fresh record, got %d", mgr.Count())
	}
}
