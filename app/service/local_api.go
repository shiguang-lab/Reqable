package service

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/privacy"
)

// LocalAPI serves Askable-compatible local HTTP routes on the proxy port
// (used by MCP servers / CLI tools over stdio → HTTP).
type LocalAPI struct {
	Rewrite     *RewriteService
	Entitlement *entitlement.Manager
	Settings    *SettingsService
}

func (a *LocalAPI) exportValue(v any) any {
	if a == nil || a.Entitlement == nil || !a.Entitlement.HasFeature(entitlement.FeatureDataMasking) {
		return v
	}
	if a.Settings != nil {
		enabled := a.Settings.GetPrefs().DataMasking
		if enabled != nil && !*enabled {
			return v
		}
	}
	return privacy.MaskExport(v)
}

// Serve handles a direct local request. Returns true when the path was claimed.
func (a *LocalAPI) Serve(w http.ResponseWriter, r *http.Request) bool {
	if a == nil || a.Rewrite == nil {
		return false
	}
	p := r.URL.Path
	if !strings.HasPrefix(p, "/capture/rewrite") {
		return false
	}
	if !requestFromLoopback(r) {
		writeAPIError(w, http.StatusForbidden, "local API is limited to loopback clients")
		return true
	}
	if !allowLocalAPICSRF(r) {
		writeAPIError(w, http.StatusForbidden, "cross-origin browser requests are rejected")
		return true
	}
	if a.Entitlement != nil {
		if err := a.Entitlement.RequireFeature(entitlement.FeatureLocalAPI); err != nil {
			writeAPIError(w, http.StatusForbidden, err.Error())
			return true
		}
	}
	switch {
	case p == "/capture/rewrite" && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, a.exportValue(a.Rewrite.BuildMCPConfig()))
	case p == "/capture/rewrite/list" && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, a.exportValue(a.Rewrite.GetConfig().Rules))
	case p == "/capture/rewrite/on" && r.Method == http.MethodPost:
		a.handleSetEnabled(w, true)
	case p == "/capture/rewrite/off" && r.Method == http.MethodPost:
		a.handleSetEnabled(w, false)
	case p == "/capture/rewrite/enable" && r.Method == http.MethodPost:
		a.handleSetItemsEnabled(w, r, true)
	case p == "/capture/rewrite/disable" && r.Method == http.MethodPost:
		a.handleSetItemsEnabled(w, r, false)
	case p == "/capture/rewrite/lookup" && r.Method == http.MethodPost:
		a.handleLookup(w, r)
	case p == "/capture/rewrite/create" && r.Method == http.MethodPost:
		a.handleCreate(w, r)
	case p == "/capture/rewrite/update" && r.Method == http.MethodPost:
		a.handleUpdate(w, r)
	case p == "/capture/rewrite/delete" && r.Method == http.MethodPost:
		a.handleDelete(w, r)
	case p == "/capture/rewrite/folder/create" && r.Method == http.MethodPost:
		a.handleFolderCreate(w, r)
	case p == "/capture/rewrite/folder/delete" && r.Method == http.MethodPost:
		a.handleFolderDelete(w, r)
	case p == "/capture/rewrite/folder/rename" && r.Method == http.MethodPost:
		a.handleFolderRename(w, r)
	default:
		writeAPIError(w, http.StatusNotFound, "Unknown rewrite API route")
	}
	return true
}

func (a *LocalAPI) handleSetEnabled(w http.ResponseWriter, enabled bool) {
	if _, err := a.Rewrite.SetGlobalEnabled(enabled); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *LocalAPI) handleSetItemsEnabled(w http.ResponseWriter, r *http.Request, routeEnabled bool) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		IDs     []string `json:"ids"`
		Enabled *bool    `json:"enabled"`
	}
	if len(body) > 0 {
		if err := json.Unmarshal(body, &payload); err != nil {
			writeAPIError(w, http.StatusBadRequest, "Rewrite id list must be a list of strings.")
			return
		}
	}
	if len(payload.IDs) == 0 {
		writeAPIError(w, http.StatusBadRequest, "Rewrite id list is required.")
		return
	}
	enabled := routeEnabled
	if payload.Enabled != nil {
		enabled = *payload.Enabled
	}
	if _, err := a.Rewrite.ToggleRulesEnabled(payload.IDs, enabled); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *LocalAPI) handleLookup(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &payload)
	if strings.TrimSpace(payload.ID) == "" {
		writeAPIError(w, http.StatusBadRequest, "Rewrite id is required")
		return
	}
	rule, ok := a.Rewrite.GetRuleByID(payload.ID)
	if !ok {
		writeAPIError(w, http.StatusNotFound, "Rewrite with id "+payload.ID+" not found")
		return
	}
	writeJSON(w, http.StatusOK, a.exportValue(rule))
}

func (a *LocalAPI) handleCreate(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid rewrite payload")
		return
	}
	var raw map[string]json.RawMessage
	_ = json.Unmarshal(body, &raw)
	var rule model.RewriteRule
	if err := json.Unmarshal(body, &rule); err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid rewrite payload")
		return
	}
	if strings.TrimSpace(rule.Name) == "" || strings.TrimSpace(rule.URL) == "" {
		writeAPIError(w, http.StatusBadRequest, "Rewrite name and url are required")
		return
	}
	if err := a.Rewrite.ValidateExternalRule(rule); err != nil {
		writeAPIError(w, http.StatusForbidden, err.Error())
		return
	}
	rule.ID = ""
	if _, ok := raw["wildcard"]; !ok {
		rule.Wildcard = true
	}
	if _, ok := raw["isEnabled"]; !ok {
		rule.IsEnabled = true
	}
	cfg, err := a.Rewrite.SaveRule(rule)
	if err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	created := findNewestRule(cfg.Rules, rule.Name, rule.URL)
	writeJSON(w, http.StatusOK, a.exportValue(created))
}

func (a *LocalAPI) handleUpdate(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid rewrite payload")
		return
	}
	var rule model.RewriteRule
	if err := json.Unmarshal(body, &rule); err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid rewrite payload")
		return
	}
	if strings.TrimSpace(rule.ID) == "" {
		writeAPIError(w, http.StatusBadRequest, "Rewrite id is required")
		return
	}
	if _, ok := a.Rewrite.GetRuleByID(rule.ID); !ok {
		writeAPIError(w, http.StatusNotFound, "Rewrite with id "+rule.ID+" not found")
		return
	}
	if strings.TrimSpace(rule.URL) == "" {
		writeAPIError(w, http.StatusBadRequest, "Rewrite url is required")
		return
	}
	if err := a.Rewrite.ValidateExternalRule(rule); err != nil {
		writeAPIError(w, http.StatusForbidden, err.Error())
		return
	}
	if _, err := a.Rewrite.SaveRule(rule); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *LocalAPI) handleDelete(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		IDs []string `json:"ids"`
	}
	_ = json.Unmarshal(body, &payload)
	if len(payload.IDs) == 0 {
		writeAPIError(w, http.StatusBadRequest, "Rewrite id list is required.")
		return
	}
	if _, err := a.Rewrite.DeleteRules(payload.IDs); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *LocalAPI) handleFolderCreate(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		Name string `json:"name"`
	}
	_ = json.Unmarshal(body, &payload)
	if strings.TrimSpace(payload.Name) == "" {
		writeAPIError(w, http.StatusBadRequest, "Folder name is required")
		return
	}
	cfg, err := a.Rewrite.SaveFolder(model.RewriteFolder{Name: strings.TrimSpace(payload.Name)})
	if err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	folder := findNewestFolder(cfg.Folders, payload.Name)
	writeJSON(w, http.StatusOK, MCPFolderView{ID: folder.ID, Name: folder.Name, Items: []model.RewriteRule{}})
}

func (a *LocalAPI) handleFolderDelete(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		IDs []string `json:"ids"`
	}
	_ = json.Unmarshal(body, &payload)
	if len(payload.IDs) == 0 {
		writeAPIError(w, http.StatusBadRequest, "Rewrite folder id list is required.")
		return
	}
	if _, err := a.Rewrite.DeleteFolders(payload.IDs); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *LocalAPI) handleFolderRename(w http.ResponseWriter, r *http.Request) {
	body, err := readBody(r)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "Invalid JSON body")
		return
	}
	var payload struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	_ = json.Unmarshal(body, &payload)
	if strings.TrimSpace(payload.ID) == "" || strings.TrimSpace(payload.Name) == "" {
		writeAPIError(w, http.StatusBadRequest, "Folder id and name are required")
		return
	}
	cfg := a.Rewrite.GetConfig()
	var folder *model.RewriteFolder
	for i := range cfg.Folders {
		if cfg.Folders[i].ID == payload.ID {
			folder = &cfg.Folders[i]
			break
		}
	}
	if folder == nil {
		writeAPIError(w, http.StatusNotFound, "Rewrite folder with id "+payload.ID+" not found")
		return
	}
	folder.Name = strings.TrimSpace(payload.Name)
	if _, err := a.Rewrite.SaveFolder(*folder); err != nil {
		writeAPIError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func findNewestRule(rules []model.RewriteRule, name, url string) model.RewriteRule {
	var best model.RewriteRule
	for _, r := range rules {
		if r.Name == name && r.URL == url && r.CreatedAt >= best.CreatedAt {
			best = r
		}
	}
	if best.ID == "" && len(rules) > 0 {
		return rules[len(rules)-1]
	}
	return best
}

func findNewestFolder(folders []model.RewriteFolder, name string) model.RewriteFolder {
	var best model.RewriteFolder
	for _, f := range folders {
		if f.Name == name && f.Order >= best.Order {
			best = f
		}
	}
	if best.ID == "" && len(folders) > 0 {
		return folders[len(folders)-1]
	}
	return best
}

func isLoopbackHostHeader(rawHost string) bool {
	host := strings.TrimSpace(rawHost)
	if host == "" {
		return true
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func allowLocalAPICSRF(r *http.Request) bool {
	if r == nil {
		return false
	}
	if !isLoopbackHostHeader(r.Host) {
		return false
	}
	if strings.TrimSpace(r.Header.Get("Origin")) != "" {
		return false
	}
	if secFetch := strings.ToLower(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site"))); secFetch != "" && secFetch != "none" && secFetch != "same-origin" {
		return false
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
		ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
		if i := strings.IndexByte(ct, ';'); i >= 0 {
			ct = strings.TrimSpace(ct[:i])
		}
		if ct == "text/plain" || ct == "application/x-www-form-urlencoded" || ct == "multipart/form-data" {
			return false
		}
	}
	return true
}

func requestFromLoopback(r *http.Request) bool {
	if r == nil {
		return false
	}
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err != nil {
		host = strings.TrimSpace(r.RemoteAddr)
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func readBody(r *http.Request) ([]byte, error) {
	defer r.Body.Close()
	data, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	return data, nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeAPIError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]any{"message": message, "status": status})
}
