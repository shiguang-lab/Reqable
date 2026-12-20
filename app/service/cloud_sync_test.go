package service

import "testing"

func TestDecideSync(t *testing.T) {
	if got := decideSync("a", "a", "a", 2, 2, true, false); got != syncNone {
		t.Fatalf("same copy: %v", got)
	}
	if got := decideSync("b", "a", "a", 2, 2, true, false); got != syncUpload {
		t.Fatalf("local edit: %v", got)
	}
	if got := decideSync("a", "a", "b", 2, 3, true, false); got != syncDownload {
		t.Fatalf("remote edit: %v", got)
	}
	if got := decideSync("b", "a", "c", 2, 3, true, false); got != syncConflict {
		t.Fatalf("both edited: %v", got)
	}
	if got := decideSync("empty", "", "cloud", 0, 1, true, true); got != syncDownload {
		t.Fatalf("fresh device: %v", got)
	}
	if got := decideSync("local", "", "cloud", 0, 1, true, false); got != syncConflict {
		t.Fatalf("first sync divergence: %v", got)
	}
}
