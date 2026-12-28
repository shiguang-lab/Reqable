package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/askable/askable/engine/model"
)

func (s *Server) registerRestTools() {
	// Collection tools
	s.register(Tool{
		Name:        "collection_list",
		Description: "List all Askable collection IDs.",
		InputSchema: objSchema(nil, nil),
	}, s.handleCollectionList)

	s.register(Tool{
		Name:        "collection_structure",
		Description: "Get the collection tree structure for all Askable collections without detailed node data.",
		InputSchema: objSchema(nil, nil),
	}, s.handleCollectionStructure)

	s.register(Tool{
		Name:        "collection_get",
		Description: "Get the properties of an Askable collection by collection ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string", "description": "Collection ID."},
		}, []string{"id"}),
	}, s.handleCollectionGet)

	s.register(Tool{
		Name:        "collection_create",
		Description: "Create a new Askable collection by name.",
		InputSchema: objSchema(map[string]any{
			"name": map[string]any{"type": "string", "description": "Collection display name."},
		}, []string{"name"}),
	}, s.handleCollectionCreate)

	s.register(Tool{
		Name:        "collection_update",
		Description: "Update an Askable collection properties, including name, inherited query, inherited headers, inherited script, documentation, and authorization.",
		InputSchema: objSchema(map[string]any{
			"id":            map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string"},
			"query":         map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"headers":       map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"script":        map[string]any{"type": "object"},
			"documentation": map[string]any{"type": "object"},
			"authorization": map[string]any{"type": "object"},
		}, []string{"id"}),
	}, s.handleCollectionUpdate)

	s.register(Tool{
		Name:        "collection_delete",
		Description: "Delete an Askable collection by collection ID.",
		InputSchema: objSchema(map[string]any{
			"id": map[string]any{"type": "string"},
		}, []string{"id"}),
	}, s.handleCollectionDelete)

	s.register(Tool{
		Name:        "collection_folder_create",
		Description: "Create a new folder in an Askable collection, optionally under a parent folder.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"name":         map[string]any{"type": "string"},
			"parentId":     map[string]any{"type": "string"},
		}, []string{"collectionId", "name"}),
	}, s.handleCollectionFolderCreate)

	s.register(Tool{
		Name:        "collection_folder_get",
		Description: "Get an Askable collection folder properties object by collection ID and folder ID.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"id":           map[string]any{"type": "string"},
		}, []string{"collectionId", "id"}),
	}, s.handleCollectionFolderGet)

	s.register(Tool{
		Name:        "collection_api_add",
		Description: "Add a created HTTP or WebSocket API into an Askable collection.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"parentId":     map[string]any{"type": "string"},
			"api":          map[string]any{"type": "object"},
		}, []string{"collectionId", "api"}),
	}, s.handleCollectionAPIAdd)

	s.register(Tool{
		Name:        "collection_api_create",
		Description: "Save a new API into an Askable collection from a cURL command (persists only; does NOT execute or open a tab). Use `rest_http_send` to execute and get a response.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"parentId":     map[string]any{"type": "string"},
			"curl":         map[string]any{"type": "string"},
		}, []string{"collectionId", "curl"}),
	}, s.handleCollectionAPICreate)

	s.register(Tool{
		Name:        "collection_api_get",
		Description: "Get an Askable HTTP or WebSocket API details in a collection by collection ID and API ID.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"id":           map[string]any{"type": "string"},
		}, []string{"collectionId", "id"}),
	}, s.handleCollectionAPIGet)

	s.register(Tool{
		Name:        "collection_api_update",
		Description: "Update an existing HTTP or WebSocket API in an Askable collection.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"api":          map[string]any{"type": "object"},
		}, []string{"collectionId", "api"}),
	}, s.handleCollectionAPIUpdate)

	s.register(Tool{
		Name:        "collection_api_delete",
		Description: "Delete an HTTP or WebSocket API from an Askable collection by collection ID and API ID.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"id":           map[string]any{"type": "string"},
		}, []string{"collectionId", "id"}),
	}, s.handleCollectionAPIDelete)

	s.register(Tool{
		Name:        "collection_api_generate_curl",
		Description: "Generate a cURL command for an HTTP API in an Askable collection by collection ID and API ID.",
		InputSchema: objSchema(map[string]any{
			"collectionId": map[string]any{"type": "string"},
			"id":           map[string]any{"type": "string"},
		}, []string{"collectionId", "id"}),
	}, s.handleCollectionAPIGenerateCURL)

	// REST Tab tools
	s.register(Tool{
		Name:        "rest_http_create_from_url",
		Description: "Open a new HTTP API tab in the Askable UI from a URL (does NOT execute the request). Use `rest_http_send` to execute and get a response.",
		InputSchema: objSchema(map[string]any{
			"name": map[string]any{"type": "string"},
			"url":  map[string]any{"type": "string"},
		}, []string{"name", "url"}),
	}, s.handleRestHTTPCreateFromURL)

	s.register(Tool{
		Name:        "rest_http_create_from_curl",
		Description: "Open a new HTTP API tab in the Askable UI from a cURL command (does NOT execute the request). Use `rest_http_send` to execute and get a response.",
		InputSchema: objSchema(map[string]any{
			"name": map[string]any{"type": "string"},
			"curl": map[string]any{"type": "string"},
		}, []string{"name", "curl"}),
	}, s.handleRestHTTPCreateFromCURL)

	s.register(Tool{
		Name:        "rest_http_update",
		Description: "Update an existing Askable HTTP API tab using a complete JSON payload.",
		InputSchema: objSchema(map[string]any{
			"id":            map[string]any{"type": "string"},
			"type":          map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string"},
			"method":        map[string]any{"type": "string"},
			"url":           map[string]any{"type": "object"},
			"headers":       map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"body":          map[string]any{"type": "object"},
			"authorization": map[string]any{"type": "object"},
			"script":        map[string]any{"type": "object"},
			"documentation": map[string]any{"type": "object"},
		}, []string{"id", "type", "name", "method", "url", "body", "authorization", "script"}),
	}, s.handleRestHTTPUpdate)

	s.register(Tool{
		Name:        "rest_websocket_create_from_url",
		Description: "Create a new Askable WebSocket API tab from a URL and a display name.",
		InputSchema: objSchema(map[string]any{
			"name": map[string]any{"type": "string"},
			"url":  map[string]any{"type": "string"},
		}, []string{"name", "url"}),
	}, s.handleRestWSCreateFromURL)

	s.register(Tool{
		Name:        "rest_websocket_update",
		Description: "Update an existing Askable WebSocket API tab using a complete JSON payload.",
		InputSchema: objSchema(map[string]any{
			"id":            map[string]any{"type": "string"},
			"type":          map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string"},
			"url":           map[string]any{"type": "object"},
			"headers":       map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"sendType":      map[string]any{"type": "string"},
			"documentation": map[string]any{"type": "object"},
		}, []string{"id", "type", "name", "url", "sendType"}),
	}, s.handleRestWSUpdate)

	s.register(Tool{
		Name:        "rest_grpc_update",
		Description: "Update an existing Askable gRPC API tab using a complete JSON payload.",
		InputSchema: objSchema(map[string]any{
			"id":            map[string]any{"type": "string"},
			"type":          map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string"},
			"url":           map[string]any{"type": "string"},
			"definition":    map[string]any{"type": "object"},
			"method":        map[string]any{"type": "object"},
			"metadata":      map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
			"message":       map[string]any{"type": "string"},
			"authorization": map[string]any{"type": "object"},
			"documentation": map[string]any{"type": "object"},
		}, []string{"id", "type", "name", "url", "definition", "method", "message", "authorization"}),
	}, s.handleRestGRPCUpdate)

	s.register(Tool{
		Name:        "rest_raw_update",
		Description: "Update an existing Askable Raw API tab using a complete JSON payload.",
		InputSchema: objSchema(map[string]any{
			"id":            map[string]any{"type": "string"},
			"type":          map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string"},
			"url":           map[string]any{"type": "string"},
			"message":       map[string]any{"type": "string"},
			"authorization": map[string]any{"type": "object"},
			"script":        map[string]any{"type": "object"},
			"documentation": map[string]any{"type": "object"},
		}, []string{"id", "type", "name", "url", "message", "authorization", "script"}),
	}, s.handleRestRawUpdate)
}

func resolveCollectionFolder(collectionID, parentID string) string {
	collectionID = strings.TrimSpace(collectionID)
	parentID = strings.TrimSpace(parentID)
	if collectionID == "" {
		return parentID
	}
	if parentID == "" || parentID == collectionID {
		return collectionID
	}
	if strings.HasPrefix(parentID, collectionID+"/") {
		return parentID
	}
	return collectionID + "/" + strings.TrimPrefix(parentID, "/")
}

func (s *Server) handleCollectionList(_ context.Context, _ json.RawMessage) ToolCallResult {
	folders, err := s.c.WorkspaceService.ListCollectionFolders()
	if err != nil {
		return ErrorResult(err.Error())
	}
	roots := make([]string, 0, len(folders))
	seen := map[string]bool{}
	for _, f := range folders {
		root, _, _ := strings.Cut(f, "/")
		if root != "" && !seen[root] {
			seen[root] = true
			roots = append(roots, root)
		}
	}
	return JSONResult(roots)
}

func (s *Server) handleCollectionStructure(_ context.Context, _ json.RawMessage) ToolCallResult {
	folders, err := s.c.WorkspaceService.ListCollectionFolders()
	if err != nil {
		return ErrorResult(err.Error())
	}
	items, err := s.c.WorkspaceService.ListCollections()
	if err != nil {
		return ErrorResult(err.Error())
	}
	type apiNode struct {
		ID      string `json:"id"`
		Name    string `json:"name"`
		Method  string `json:"method"`
		URL     string `json:"url"`
		ApiKind string `json:"apiKind,omitempty"`
		Folder  string `json:"folder,omitempty"`
	}
	type collectionTree struct {
		ID      string    `json:"id"`
		Name    string    `json:"name"`
		Folders []string  `json:"folders"`
		APIs    []apiNode `json:"apis"`
	}
	byRoot := map[string]*collectionTree{}
	ensureRoot := func(root string) *collectionTree {
		if t, ok := byRoot[root]; ok {
			return t
		}
		t := &collectionTree{ID: root, Name: root, Folders: []string{}, APIs: []apiNode{}}
		byRoot[root] = t
		return t
	}
	for _, f := range folders {
		root, sub, hasSub := strings.Cut(f, "/")
		if root == "" {
			continue
		}
		t := ensureRoot(root)
		if hasSub && sub != "" {
			t.Folders = append(t.Folders, f)
		}
	}
	for _, it := range items {
		root, _, _ := strings.Cut(it.Folder, "/")
		if root == "" {
			root = "Default"
		}
		t := ensureRoot(root)
		t.APIs = append(t.APIs, apiNode{
			ID:      it.ID,
			Name:    it.Name,
			Method:  it.Method,
			URL:     it.URL,
			ApiKind: it.ApiKind,
			Folder:  it.Folder,
		})
	}
	out := make([]*collectionTree, 0, len(byRoot))
	for _, t := range byRoot {
		out = append(out, t)
	}
	return s.exportJSON(out)
}

func (s *Server) handleCollectionGet(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	meta, err := s.c.WorkspaceService.GetCollectionMeta(in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(map[string]any{
		"id":       in.ID,
		"name":     meta.Name,
		"overview": meta.Overview,
		"query":    meta.Params,
		"headers":  meta.Headers,
		"script":   map[string]any{"enabled": meta.ScriptEnabled, "code": meta.Script},
		"authorization": map[string]any{
			"type":         meta.AuthType,
			"user":         meta.AuthUser,
			"pass":         meta.AuthPass,
			"token":        meta.AuthToken,
			"authKey":      meta.AuthKey,
			"authValue":    meta.AuthValue,
			"authApiKeyIn": meta.AuthApiKeyIn,
		},
	})
}

func (s *Server) handleCollectionCreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name string `json:"name"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, err := s.c.WorkspaceService.CreateCollectionFolder(in.Name); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"id": strings.TrimSpace(in.Name), "name": strings.TrimSpace(in.Name)})
}

func (s *Server) handleCollectionUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID            string              `json:"id"`
		Name          string              `json:"name"`
		Query         []model.HeaderEntry `json:"query"`
		Headers       []model.HeaderEntry `json:"headers"`
		Documentation *struct {
			Content string `json:"content"`
		} `json:"documentation"`
		Script *struct {
			Enabled bool   `json:"enabled"`
			Code    string `json:"code"`
		} `json:"script"`
		Authorization *struct {
			Type     string `json:"type"`
			User     string `json:"user"`
			Password string `json:"password"`
			Token    string `json:"token"`
			Key      string `json:"key"`
			Value    string `json:"value"`
			In       string `json:"in"`
		} `json:"authorization"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	targetID := strings.TrimSpace(in.ID)
	if targetID == "" {
		return ErrorResult("collection id is required")
	}
	if strings.TrimSpace(in.Name) != "" && strings.TrimSpace(in.Name) != targetID {
		if _, err := s.c.WorkspaceService.RenameCollectionFolder(targetID, in.Name); err != nil {
			return ErrorResult(err.Error())
		}
		targetID = strings.TrimSpace(in.Name)
	}
	meta, err := s.c.WorkspaceService.GetCollectionMeta(targetID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if in.Query != nil {
		meta.Params = in.Query
	}
	if in.Headers != nil {
		meta.Headers = in.Headers
	}
	if in.Documentation != nil {
		meta.Overview = in.Documentation.Content
	}
	if in.Script != nil {
		meta.ScriptEnabled = in.Script.Enabled
		meta.Script = in.Script.Code
	}
	if in.Authorization != nil {
		meta.AuthType = in.Authorization.Type
		meta.AuthUser = in.Authorization.User
		meta.AuthPass = in.Authorization.Password
		meta.AuthToken = in.Authorization.Token
		meta.AuthKey = in.Authorization.Key
		meta.AuthValue = in.Authorization.Value
		meta.AuthApiKeyIn = in.Authorization.In
	}
	saved, err := s.c.WorkspaceService.SaveCollectionMeta(meta)
	if err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(saved)
}

func (s *Server) handleCollectionDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		ID string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, err := s.c.WorkspaceService.DeleteCollectionFolder(in.ID); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleCollectionFolderCreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		Name         string `json:"name"`
		ParentID     string `json:"parentId"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.CollectionID) == "" || strings.TrimSpace(in.Name) == "" {
		return ErrorResult("collectionId and name are required")
	}
	base := resolveCollectionFolder(in.CollectionID, in.ParentID)
	full := base + "/" + strings.TrimSpace(in.Name)
	if _, err := s.c.WorkspaceService.CreateCollectionFolder(full); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{
		"id":           full,
		"name":         strings.TrimSpace(in.Name),
		"collectionId": in.CollectionID,
	})
}

func (s *Server) handleCollectionFolderGet(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		ID           string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	folders, err := s.c.WorkspaceService.ListCollectionFolders()
	if err != nil {
		return ErrorResult(err.Error())
	}
	target := resolveCollectionFolder(in.CollectionID, in.ID)
	for _, f := range folders {
		if f == in.ID || f == target {
			parts := strings.Split(f, "/")
			return JSONResult(map[string]any{
				"id":           f,
				"name":         parts[len(parts)-1],
				"collectionId": in.CollectionID,
			})
		}
	}
	return ErrorResult("collection folder not found: " + in.ID)
}

func (s *Server) handleCollectionAPIAdd(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string          `json:"collectionId"`
		ParentID     string          `json:"parentId"`
		API          json.RawMessage `json:"api"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	req, err := parseSavedRequestFromMCP(in.API)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if req.ID == "" {
		req.ID = fmt.Sprintf("api_%d", time.Now().UnixNano())
	}
	req.Folder = resolveCollectionFolder(in.CollectionID, in.ParentID)
	_, _ = s.c.WorkspaceService.CreateCollectionFolder(req.Folder)
	if _, err := s.c.WorkspaceService.SaveRequest(req); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(req)
}

func (s *Server) handleCollectionAPICreate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		ParentID     string `json:"parentId"`
		CURL         string `json:"curl"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	parsed, err := ParseCURL(in.CURL)
	if err != nil {
		return ErrorResult(err.Error())
	}
	folder := resolveCollectionFolder(in.CollectionID, in.ParentID)
	_, _ = s.c.WorkspaceService.CreateCollectionFolder(folder)
	req := model.SavedRequest{
		ID:        fmt.Sprintf("api_%d", time.Now().UnixNano()),
		Folder:    folder,
		Name:      parsed.URL,
		Method:    parsed.Method,
		URL:       parsed.URL,
		Headers:   parsed.Headers,
		Body:      parsed.Body,
		BodyType:  parsed.BodyType,
		AuthType:  parsed.AuthType,
		AuthUser:  parsed.AuthUser,
		AuthPass:  parsed.AuthPass,
		SSLVerify: parsed.SSLVerify,
		ApiKind:   "http",
	}
	if _, err := s.c.WorkspaceService.SaveRequest(req); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(req)
}

func (s *Server) findCollectionAPI(collectionID, apiID string) (model.SavedRequest, bool, error) {
	items, err := s.c.WorkspaceService.ListCollections()
	if err != nil {
		return model.SavedRequest{}, false, err
	}
	for _, it := range items {
		if it.ID == apiID {
			if collectionID == "" || it.Folder == collectionID || strings.HasPrefix(it.Folder, collectionID+"/") {
				return it, true, nil
			}
		}
	}
	return model.SavedRequest{}, false, nil
}

func (s *Server) handleCollectionAPIGet(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		ID           string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	req, ok, err := s.findCollectionAPI(in.CollectionID, in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if !ok {
		return ErrorResult("API not found: " + in.ID)
	}
	return s.exportJSON(req)
}

func (s *Server) handleCollectionAPIUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string          `json:"collectionId"`
		API          json.RawMessage `json:"api"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	req, err := parseSavedRequestFromMCP(in.API)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if req.ID == "" {
		return ErrorResult("api.id is required")
	}
	existing, ok, err := s.findCollectionAPI(in.CollectionID, req.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if !ok {
		return ErrorResult("API not found: " + req.ID)
	}
	if req.Folder == "" {
		req.Folder = existing.Folder
	}
	if _, err := s.c.WorkspaceService.SaveRequest(req); err != nil {
		return ErrorResult(err.Error())
	}
	return s.exportJSON(req)
}

func (s *Server) handleCollectionAPIDelete(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		ID           string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if _, ok, err := s.findCollectionAPI(in.CollectionID, in.ID); err != nil {
		return ErrorResult(err.Error())
	} else if !ok {
		return ErrorResult("API not found: " + in.ID)
	}
	if _, err := s.c.WorkspaceService.DeleteRequest(in.ID); err != nil {
		return ErrorResult(err.Error())
	}
	return JSONResult(map[string]any{"ok": true})
}

func (s *Server) handleCollectionAPIGenerateCURL(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		CollectionID string `json:"collectionId"`
		ID           string `json:"id"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	req, ok, err := s.findCollectionAPI(in.CollectionID, in.ID)
	if err != nil {
		return ErrorResult(err.Error())
	}
	if !ok {
		return ErrorResult("API not found: " + in.ID)
	}
	return s.exportText(GenerateCURLFromSaved(req))
}

// REST tab handlers
func (s *Server) handleRestHTTPCreateFromURL(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.URL) == "" {
		return ErrorResult("url is required")
	}
	req := model.SavedRequest{
		Name:    in.Name,
		Method:  "GET",
		URL:     in.URL,
		ApiKind: "http",
	}
	tab := s.tabs.CreateRESTTab("http", in.Name, req)
	s.emitTabEvent("mcp:tab_created", tab)
	return s.exportJSON(map[string]any{"id": tab.ID, "type": tab.Type, "name": tab.Name, "url": in.URL})
}

func (s *Server) handleRestHTTPCreateFromCURL(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name string `json:"name"`
		CURL string `json:"curl"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	parsed, err := ParseCURL(in.CURL)
	if err != nil {
		return ErrorResult(err.Error())
	}
	req := model.SavedRequest{
		Name:      in.Name,
		Method:    parsed.Method,
		URL:       parsed.URL,
		Headers:   parsed.Headers,
		Body:      parsed.Body,
		BodyType:  parsed.BodyType,
		AuthType:  parsed.AuthType,
		AuthUser:  parsed.AuthUser,
		AuthPass:  parsed.AuthPass,
		SSLVerify: parsed.SSLVerify,
		ApiKind:   "http",
	}
	tab := s.tabs.CreateRESTTab("http", in.Name, req)
	s.emitTabEvent("mcp:tab_created", tab)
	return s.exportJSON(map[string]any{"id": tab.ID, "type": tab.Type, "name": tab.Name, "method": req.Method, "url": req.URL})
}

func (s *Server) handleRestHTTPUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	id, _ := payload["id"].(string)
	name, _ := payload["name"].(string)
	if id == "" {
		return ErrorResult("id is required")
	}
	tab, ok := s.tabs.Update(id, name, payload)
	if !ok {
		return ErrorResult("tab not found: " + id)
	}
	s.emitTabEvent("mcp:tab_updated", tab)
	return s.exportJSON(tab)
}

func (s *Server) handleRestWSCreateFromURL(_ context.Context, raw json.RawMessage) ToolCallResult {
	in, err := decodeArgs[struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	}](raw)
	if err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	if strings.TrimSpace(in.URL) == "" {
		return ErrorResult("url is required")
	}
	req := model.SavedRequest{
		Name:    in.Name,
		Method:  "GET",
		URL:     in.URL,
		ApiKind: "websocket",
	}
	tab := s.tabs.CreateRESTTab("websocket", in.Name, req)
	s.emitTabEvent("mcp:tab_created", tab)
	return s.exportJSON(map[string]any{"id": tab.ID, "type": tab.Type, "name": tab.Name, "url": in.URL})
}

func (s *Server) handleRestWSUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	return s.handleRestGenericUpdate(raw)
}

func (s *Server) handleRestGRPCUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	return s.handleRestGenericUpdate(raw)
}

func (s *Server) handleRestRawUpdate(_ context.Context, raw json.RawMessage) ToolCallResult {
	return s.handleRestGenericUpdate(raw)
}

func (s *Server) handleRestGenericUpdate(raw json.RawMessage) ToolCallResult {
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return ErrorResult("invalid arguments: " + err.Error())
	}
	id, _ := payload["id"].(string)
	name, _ := payload["name"].(string)
	if id == "" {
		return ErrorResult("id is required")
	}
	tab, ok := s.tabs.Update(id, name, payload)
	if !ok {
		return ErrorResult("tab not found: " + id)
	}
	s.emitTabEvent("mcp:tab_updated", tab)
	return s.exportJSON(tab)
}

// parseSavedRequestFromMCP accepts Askable's SavedRequest JSON or HTTP/WS API shape.
func parseSavedRequestFromMCP(raw json.RawMessage) (model.SavedRequest, error) {
	var req model.SavedRequest
	if err := json.Unmarshal(raw, &req); err != nil {
		return req, fmt.Errorf("invalid API payload: %w", err)
	}
	var generic map[string]any
	_ = json.Unmarshal(raw, &generic)
	if req.URL == "" {
		if urlObj, ok := generic["url"].(map[string]any); ok {
			if u, ok := urlObj["url"].(string); ok {
				req.URL = u
			} else if rawURL, ok := urlObj["raw"].(string); ok {
				req.URL = rawURL
			}
		}
	}
	if req.ApiKind == "" {
		if t, ok := generic["type"].(string); ok && t != "" {
			req.ApiKind = strings.ToLower(t)
		} else {
			req.ApiKind = "http"
		}
	}
	if req.Method == "" {
		req.Method = "GET"
	}
	return req, nil
}
