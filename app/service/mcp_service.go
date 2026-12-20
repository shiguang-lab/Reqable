package service

// MCPAccess describes the local MCP bridge endpoint. Token is shown only in the desktop UI.
type MCPAccess struct {
	Running bool   `json:"running"`
	URL     string `json:"url"`
	Token   string `json:"token"`
}

// MCPClientInfo is one MCP client that recently called the local bridge.
type MCPClientInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Transport   string `json:"transport"`
	ConnectedAt string `json:"connectedAt"`
}

// MCPBridge is the subset of the local MCP bridge used by the desktop UI.
type MCPBridge interface {
	URL() string
	Token() string
	ListClients() []MCPClientInfo
	DisconnectClient(id string) []MCPClientInfo
}

// MCPService exposes the running MCP bridge to the desktop UI.
type MCPService struct {
	bridge MCPBridge
}

// NewMCPService constructs an MCPService. bridge may be nil when startup failed.
func NewMCPService(bridge MCPBridge) *MCPService {
	return &MCPService{bridge: bridge}
}

// GetAccess returns the local bridge URL and token for the settings UI.
func (s *MCPService) GetAccess() MCPAccess {
	if s == nil || s.bridge == nil {
		return MCPAccess{}
	}
	return MCPAccess{Running: true, URL: s.bridge.URL(), Token: s.bridge.Token()}
}

// ListClients returns MCP clients that recently called the bridge.
func (s *MCPService) ListClients() []MCPClientInfo {
	if s == nil || s.bridge == nil {
		return []MCPClientInfo{}
	}
	clients := s.bridge.ListClients()
	if clients == nil {
		return []MCPClientInfo{}
	}
	return clients
}

// DisconnectClient drops one MCP client from the bridge.
func (s *MCPService) DisconnectClient(id string) []MCPClientInfo {
	if s == nil || s.bridge == nil {
		return []MCPClientInfo{}
	}
	return s.bridge.DisconnectClient(id)
}
