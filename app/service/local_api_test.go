package service

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestLocalAPIRewriteCRUD(t *testing.T) {
	dir := t.TempDir()
	c, err := NewContainer(filepath.Join(dir, "data"))
	if err != nil {
		t.Fatalf("NewContainer: %v", err)
	}
	t.Cleanup(c.Shutdown)
	api := &LocalAPI{Rewrite: c.RewriteService}

	serve := func(method, path string, body any) *httptest.ResponseRecorder {
		var r *http.Request
		if body == nil {
			r = httptest.NewRequest(method, path, nil)
		} else {
			b, _ := json.Marshal(body)
			r = httptest.NewRequest(method, path, bytes.NewReader(b))
			r.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		if !api.Serve(w, r) {
			t.Fatalf("route not handled: %s %s", method, path)
		}
		return w
	}

	// create
	w := serve(http.MethodPost, "/capture/rewrite/create", map[string]any{
		"name": "mcp-rule",
		"url":  "https://example.com/*",
		"action": map[string]any{
			"type":        0,
			"redirectUrl": "https://example.org/",
		},
	})
	if w.Code != http.StatusOK {
		t.Fatalf("create status=%d body=%s", w.Code, w.Body.String())
	}
	var created model.RewriteRule
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatalf("create decode: %v", err)
	}
	if created.ID == "" || !created.Wildcard || !created.IsEnabled {
		t.Fatalf("unexpected created rule: %+v", created)
	}

	// list
	w = serve(http.MethodGet, "/capture/rewrite/list", nil)
	var listed []model.RewriteRule
	_ = json.Unmarshal(w.Body.Bytes(), &listed)
	if len(listed) != 1 {
		t.Fatalf("list want 1 got %d (%s)", len(listed), w.Body.String())
	}

	// get config
	w = serve(http.MethodGet, "/capture/rewrite", nil)
	var cfg MCPRewriteConfig
	_ = json.Unmarshal(w.Body.Bytes(), &cfg)
	if !cfg.IsEnabled || len(cfg.Rewrites) != 1 {
		t.Fatalf("config unexpected: %+v", cfg)
	}

	// lookup
	w = serve(http.MethodPost, "/capture/rewrite/lookup", map[string]any{"id": created.ID})
	if w.Code != http.StatusOK {
		t.Fatalf("lookup status=%d body=%s", w.Code, w.Body.String())
	}

	// update
	created.Name = "mcp-rule-updated"
	w = serve(http.MethodPost, "/capture/rewrite/update", created)
	if w.Code != http.StatusOK {
		t.Fatalf("update status=%d body=%s", w.Code, w.Body.String())
	}

	// disable item
	w = serve(http.MethodPost, "/capture/rewrite/disable", map[string]any{
		"ids":     []string{created.ID},
		"enabled": false,
	})
	if w.Code != http.StatusOK {
		t.Fatalf("disable status=%d body=%s", w.Code, w.Body.String())
	}
	got, ok := c.RewriteService.GetRuleByID(created.ID)
	if !ok || got.IsEnabled {
		t.Fatalf("expected disabled rule, got %+v ok=%v", got, ok)
	}

	// feature off/on
	w = serve(http.MethodPost, "/capture/rewrite/off", map[string]any{})
	if w.Code != http.StatusOK {
		t.Fatalf("off status=%d", w.Code)
	}
	if c.RewriteService.GetConfig().GlobalEnabled {
		t.Fatal("expected global rewrite disabled")
	}
	_ = serve(http.MethodPost, "/capture/rewrite/on", map[string]any{})

	// folder create/rename/delete
	w = serve(http.MethodPost, "/capture/rewrite/folder/create", map[string]any{"name": "Folder A"})
	if w.Code != http.StatusOK {
		t.Fatalf("folder create status=%d body=%s", w.Code, w.Body.String())
	}
	var folder MCPFolderView
	_ = json.Unmarshal(w.Body.Bytes(), &folder)
	if folder.ID == "" {
		t.Fatalf("folder missing id: %s", w.Body.String())
	}
	w = serve(http.MethodPost, "/capture/rewrite/folder/rename", map[string]any{
		"id":   folder.ID,
		"name": "Folder B",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("folder rename status=%d body=%s", w.Code, w.Body.String())
	}

	// delete rule + folder
	w = serve(http.MethodPost, "/capture/rewrite/delete", map[string]any{"ids": []string{created.ID}})
	if w.Code != http.StatusOK {
		t.Fatalf("delete status=%d body=%s", w.Code, w.Body.String())
	}
	w = serve(http.MethodPost, "/capture/rewrite/folder/delete", map[string]any{"ids": []string{folder.ID}})
	if w.Code != http.StatusOK {
		t.Fatalf("folder delete status=%d body=%s", w.Code, w.Body.String())
	}
	if len(c.RewriteService.GetConfig().Rules) != 0 || len(c.RewriteService.GetConfig().Folders) != 0 {
		t.Fatalf("expected empty config, got %+v", c.RewriteService.GetConfig())
	}
}
