package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/service"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/privacy"
)

// ToolHandler executes an MCP tool given its raw JSON arguments.
type ToolHandler func(ctx context.Context, args json.RawMessage) ToolCallResult

// TabInfo describes an open tab exposed to MCP clients via `tab_list`.
type TabInfo struct {
	ID   string `json:"id"`
	Type string `json:"type"` // capture | http | websocket | grpc | raw
	Name string `json:"name"`
	Data any    `json:"data,omitempty"`
}

// TabManager tracks open tabs for MCP operations (capture + REST tabs).
type TabManager struct {
	mu   sync.RWMutex
	tabs []TabInfo
	seq  atomic.Int64
}

// NewTabManager creates a TabManager initialized with the primary capture tab.
func NewTabManager() *TabManager {
	return &TabManager{
		tabs: []TabInfo{
			{
				ID:   "capture-main",
				Type: "capture",
				Name: "Traffic",
			},
		},
	}
}

// List returns a snapshot of all open tabs (excluding internal Data payload).
func (m *TabManager) List() []TabInfo {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]TabInfo, len(m.tabs))
	for i, t := range m.tabs {
		out[i] = TabInfo{ID: t.ID, Type: t.Type, Name: t.Name}
	}
	return out
}

// CreateRESTTab creates a new REST tab (http, websocket, grpc, raw) and returns it.
func (m *TabManager) CreateRESTTab(tabType, name string, data any) TabInfo {
	id := fmt.Sprintf("tab_%d", m.seq.Add(1))
	tab := TabInfo{
		ID:   id,
		Type: tabType,
		Name: name,
		Data: data,
	}
	m.mu.Lock()
	m.tabs = append(m.tabs, tab)
	m.mu.Unlock()
	return tab
}

// Get returns a tab by ID.
func (m *TabManager) Get(id string) (TabInfo, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, t := range m.tabs {
		if t.ID == id {
			return t, true
		}
	}
	return TabInfo{}, false
}

// Update updates a tab's name and data by ID.
func (m *TabManager) Update(id, name string, data any) (TabInfo, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := range m.tabs {
		if m.tabs[i].ID == id {
			if name != "" {
				m.tabs[i].Name = name
			}
			if data != nil {
				m.tabs[i].Data = data
			}
			return m.tabs[i], true
		}
	}
	return TabInfo{}, false
}

// Server implements Executor for all Askable MCP tools.
type Server struct {
	c        *service.Container
	tabs     *TabManager
	tools    []Tool
	handlers map[string]ToolHandler
}

// NewServer constructs an Askable MCP Server backed by Container c.
func NewServer(c *service.Container) *Server {
	s := &Server{
		c:        c,
		tabs:     NewTabManager(),
		handlers: make(map[string]ToolHandler),
	}
	s.registerCaptureTools()
	s.registerRestTools()
	s.registerAskableExtraTools()
	return s
}

// Tabs returns the TabManager used by this MCP server.
func (s *Server) Tabs() *TabManager {
	return s.tabs
}

func (s *Server) register(tool Tool, handler ToolHandler) {
	if _, exists := s.handlers[tool.Name]; !exists {
		s.tools = append(s.tools, tool)
	}
	s.handlers[tool.Name] = handler
}

// ListTools returns all registered MCP tools.
func (s *Server) ListTools() []Tool {
	out := make([]Tool, len(s.tools))
	copy(out, s.tools)
	return out
}

// CallTool invokes a registered MCP tool by name.
func (s *Server) CallTool(ctx context.Context, name string, args json.RawMessage) ToolCallResult {
	h, ok := s.handlers[name]
	if !ok {
		return ErrorResult("unknown tool: " + name)
	}
	if s.c != nil && s.c.Entitlement != nil {
		if err := s.c.Entitlement.CheckMCPCall(name); err != nil {
			return ErrorResult(err.Error())
		}
		if s.c.CloudService != nil && s.c.CloudService.RemoteQuotaEnabled() {
			if err := s.c.CloudService.ConsumeRemoteMCPQuota(); err != nil {
				return ErrorResult(err.Error())
			}
		}
	}
	if len(args) == 0 {
		args = json.RawMessage("{}")
	}
	return h(ctx, args)
}

func (s *Server) maskExports() bool {
	if s == nil || s.c == nil || s.c.Entitlement == nil || !s.c.Entitlement.HasFeature(entitlement.FeatureDataMasking) {
		return false
	}
	if s.c.SettingsService == nil {
		return true
	}
	enabled := s.c.SettingsService.GetPrefs().DataMasking
	return enabled == nil || *enabled
}

func (s *Server) exportJSON(v any) ToolCallResult {
	if s.maskExports() {
		return JSONResult(privacy.MaskExport(v))
	}
	return JSONResult(v)
}

func (s *Server) exportText(text string) ToolCallResult {
	if s.maskExports() {
		return TextResult(privacy.MaskCURL(text))
	}
	return TextResult(text)
}

func decodeArgs[T any](raw json.RawMessage) (T, error) {
	var v T
	if len(raw) == 0 {
		return v, nil
	}
	err := json.Unmarshal(raw, &v)
	return v, err
}

func (s *Server) emitTabEvent(event string, tab TabInfo) {
	if s.c != nil && s.c.Bus != nil {
		s.c.Bus.Emit(event, tab)
	}
}

func (s *Server) updateInterception(fn func(*model.InterceptionConfig)) (model.InterceptionConfig, error) {
	cfg := s.c.ProxyService.GetInterceptionConfig()
	fn(&cfg)
	return s.c.ProxyService.SetInterceptionConfig(cfg)
}
