package capture

import (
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
