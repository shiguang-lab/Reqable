package mcp

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const bridgeFileName = "mcp-bridge.json"

// BridgeInfo is persisted to <dataDir>/mcp-bridge.json so `askable mcp` stdio
// processes can attach to the running Askable desktop instance.
type BridgeInfo struct {
	URL       string `json:"url"`
	Token     string `json:"token,omitempty"`
	PID       int    `json:"pid"`
	StartedAt int64  `json:"startedAt"`
}

const bridgeTokenHeader = "X-Askable-MCP-Token"

// Bridge exposes an Executor over a localhost HTTP server.
type Bridge struct {
	srv      *http.Server
	ln       net.Listener
	url      string
	token    string
	filePath string
	pid      int

	mu       sync.Mutex
	clients  map[string]*bridgeClient
	blocked  map[string]time.Time
}

// BridgeClientInfo is one MCP client that recently called the local bridge.
type BridgeClientInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Transport   string `json:"transport"`
	ConnectedAt string `json:"connectedAt"`
}

type bridgeClient struct {
	info     BridgeClientInfo
	lastSeen time.Time
}

// StartBridge starts a localhost ephemeral HTTP bridge for the given Executor
// and writes discovery metadata into dataDir (if non-empty).
func StartBridge(dataDir string, exec Executor) (*Bridge, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	token, err := newBridgeToken()
	if err != nil {
		_ = ln.Close()
		return nil, err
	}
	var b *Bridge
	mux := http.NewServeMux()
	mux.HandleFunc("/mcp/health", func(w http.ResponseWriter, r *http.Request) {
		writeBridgeJSON(w, http.StatusOK, map[string]any{"ok": true, "app": "askable"})
	})
	mux.HandleFunc("/mcp/tools", func(w http.ResponseWriter, r *http.Request) {
		if !bridgeTokenOK(r, token) {
			writeBridgeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		if !b.noteClient(r) {
			writeBridgeJSON(w, http.StatusForbidden, map[string]any{"error": "client disconnected"})
			return
		}
		if r.Method != http.MethodGet {
			writeBridgeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
			return
		}
		writeBridgeJSON(w, http.StatusOK, map[string]any{"tools": exec.ListTools()})
	})
	mux.HandleFunc("/mcp/tools/call", func(w http.ResponseWriter, r *http.Request) {
		if !bridgeTokenOK(r, token) {
			writeBridgeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		if !b.noteClient(r) {
			writeBridgeJSON(w, http.StatusForbidden, map[string]any{"error": "client disconnected"})
			return
		}
		if r.Method != http.MethodPost {
			writeBridgeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
			return
		}
		defer r.Body.Close()
		body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
		if err != nil {
			writeBridgeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		var req struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if err := json.Unmarshal(body, &req); err != nil {
			writeBridgeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		res := exec.CallTool(r.Context(), req.Name, req.Arguments)
		writeBridgeJSON(w, http.StatusOK, res)
	})

	url := "http://" + ln.Addr().String()
	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	b = &Bridge{
		srv:     srv,
		ln:      ln,
		url:     url,
		token:   token,
		pid:     os.Getpid(),
		clients: map[string]*bridgeClient{},
		blocked: map[string]time.Time{},
	}
	if strings.TrimSpace(dataDir) != "" {
		b.filePath = filepath.Join(dataDir, bridgeFileName)
		info := BridgeInfo{
			URL:       url,
			Token:     token,
			PID:       b.pid,
			StartedAt: time.Now().UnixMilli(),
		}
		if data, err := json.MarshalIndent(info, "", "  "); err == nil {
			_ = os.WriteFile(b.filePath, data, 0o600)
		}
	}
	go func() {
		_ = srv.Serve(ln)
	}()
	return b, nil
}

// URL returns the base URL of the running HTTP bridge.
func (b *Bridge) URL() string {
	if b == nil {
		return ""
	}
	return b.url
}

// Token returns the bridge access token. Callers must not log it.
func (b *Bridge) Token() string {
	if b == nil {
		return ""
	}
	return b.token
}

// ListClients returns MCP clients seen in the last two minutes.
func (b *Bridge) ListClients() []BridgeClientInfo {
	if b == nil {
		return []BridgeClientInfo{}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	cutoff := time.Now().Add(-2 * time.Minute)
	out := make([]BridgeClientInfo, 0, len(b.clients))
	for id, client := range b.clients {
		if client.lastSeen.Before(cutoff) {
			delete(b.clients, id)
			continue
		}
		out = append(out, client.info)
	}
	return out
}

// DisconnectClient drops a client and rejects its calls for a short period.
func (b *Bridge) DisconnectClient(id string) []BridgeClientInfo {
	if b == nil {
		return []BridgeClientInfo{}
	}
	id = strings.TrimSpace(id)
	b.mu.Lock()
	delete(b.clients, id)
	if id != "" {
		b.blocked[id] = time.Now().Add(30 * time.Second)
	}
	b.mu.Unlock()
	return b.ListClients()
}

func (b *Bridge) noteClient(r *http.Request) bool {
	if b == nil || r == nil {
		return true
	}
	name := strings.TrimSpace(r.Header.Get("X-Askable-MCP-Client"))
	if name == "" {
		name = strings.TrimSpace(r.UserAgent())
	}
	if name == "" {
		name = "MCP 客户端"
	}
	id := name
	now := time.Now()
	b.mu.Lock()
	defer b.mu.Unlock()
	if until, ok := b.blocked[id]; ok {
		if now.Before(until) {
			return false
		}
		delete(b.blocked, id)
	}
	client, ok := b.clients[id]
	if !ok {
		client = &bridgeClient{info: BridgeClientInfo{
			ID:          id,
			Name:        name,
			Transport:   "stdio",
			ConnectedAt: now.Format("15:04:05"),
		}}
		b.clients[id] = client
	}
	client.lastSeen = now
	return true
}

// Close shuts down the HTTP bridge and cleans up the discovery file if owned by this process.
func (b *Bridge) Close() error {
	if b == nil {
		return nil
	}
	if b.filePath != "" {
		if data, err := os.ReadFile(b.filePath); err == nil {
			var info BridgeInfo
			if json.Unmarshal(data, &info) == nil && info.PID == b.pid {
				_ = os.Remove(b.filePath)
			}
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return b.srv.Shutdown(ctx)
}

// BridgeClient forwards MCP Executor calls to a running Askable Bridge over HTTP.
type BridgeClient struct {
	mu           sync.RWMutex
	baseURL      string
	token        string
	dataDir      string
	autoDiscover bool
	client       *http.Client
}

// NewBridgeClient constructs a BridgeClient pinned to baseURL.
func NewBridgeClient(baseURL string) *BridgeClient {
	return &BridgeClient{
		baseURL: strings.TrimRight(baseURL, "/"),
		client:  newLoopbackHTTPClient(60 * time.Second),
	}
}

// NewDiscoveringBridgeClient constructs a BridgeClient that resolves the bridge
// URL from <dataDir>/mcp-bridge.json and automatically re-discovers if the
// desktop bridge restarts on a new port.
func NewDiscoveringBridgeClient(dataDir string) *BridgeClient {
	c := &BridgeClient{
		dataDir:      dataDir,
		autoDiscover: true,
		client:       newLoopbackHTTPClient(60 * time.Second),
	}
	if info, ok := DiscoverBridgeInfo(dataDir); ok {
		c.baseURL = info.URL
		c.token = info.Token
	}
	return c
}

func newLoopbackHTTPClient(timeout time.Duration) *http.Client {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = nil
	return &http.Client{
		Timeout:   timeout,
		Transport: tr,
	}
}

func (c *BridgeClient) currentURL() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.baseURL
}

func (c *BridgeClient) setURL(url string) {
	c.mu.Lock()
	c.baseURL = strings.TrimRight(url, "/")
	c.mu.Unlock()
}

func (c *BridgeClient) setBridge(url, token string) {
	c.mu.Lock()
	c.baseURL = strings.TrimRight(url, "/")
	c.token = token
	c.mu.Unlock()
}

// SetToken sets the bridge access token used for tool listing and calls.
func (c *BridgeClient) SetToken(token string) {
	c.mu.Lock()
	c.token = strings.TrimSpace(token)
	c.mu.Unlock()
}

func (c *BridgeClient) currentToken() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.token
}

// EnsureConnected verifies a bridge URL is available, discovering it from dataDir if needed.
func (c *BridgeClient) EnsureConnected(ctx context.Context) (string, bool) {
	if url := c.currentURL(); url != "" {
		return url, true
	}
	if !c.autoDiscover {
		return "", false
	}
	return c.rediscover(ctx, "")
}

func (c *BridgeClient) rediscover(ctx context.Context, failedURL string) (string, bool) {
	if !c.autoDiscover {
		return "", false
	}
	if failedURL != "" {
		c.mu.Lock()
		if c.baseURL == failedURL {
			c.baseURL = ""
		}
		c.mu.Unlock()
	}

	// If a previously connected desktop bridge disappeared (e.g. dev rebuild/restart),
	// poll briefly so transient restarts recover within the same call.
	delays := []time.Duration{0}
	if failedURL != "" {
		delays = []time.Duration{0, 150 * time.Millisecond, 300 * time.Millisecond}
	}
	for _, d := range delays {
		if d > 0 {
			select {
			case <-ctx.Done():
				return "", false
			case <-time.After(d):
			}
		}
		if info, ok := DiscoverBridgeInfo(c.dataDir); ok {
			c.setBridge(info.URL, info.Token)
			return info.URL, true
		}
	}
	return "", false
}

// DiscoverBridge checks <dataDir>/mcp-bridge.json and verifies the bridge is alive.
func DiscoverBridge(dataDir string) (string, bool) {
	info, ok := DiscoverBridgeInfo(dataDir)
	if !ok {
		return "", false
	}
	return info.URL, true
}

// DiscoverBridgeInfo checks <dataDir>/mcp-bridge.json and verifies the bridge is alive.
func DiscoverBridgeInfo(dataDir string) (BridgeInfo, bool) {
	if envURL := strings.TrimSpace(os.Getenv("ASKABLE_MCP_BRIDGE_URL")); envURL != "" {
		if checkBridgeHealth(envURL) {
			return BridgeInfo{URL: strings.TrimRight(envURL, "/"), Token: strings.TrimSpace(os.Getenv("ASKABLE_MCP_BRIDGE_TOKEN"))}, true
		}
	}
	if strings.TrimSpace(dataDir) == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return BridgeInfo{}, false
		}
		dataDir = filepath.Join(home, ".askable")
	}
	data, err := os.ReadFile(filepath.Join(dataDir, bridgeFileName))
	if err != nil {
		return BridgeInfo{}, false
	}
	var info BridgeInfo
	if err := json.Unmarshal(data, &info); err != nil || strings.TrimSpace(info.URL) == "" {
		return BridgeInfo{}, false
	}
	if !checkBridgeHealth(info.URL) {
		return BridgeInfo{}, false
	}
	info.URL = strings.TrimRight(info.URL, "/")
	return info, true
}

func checkBridgeHealth(baseURL string) bool {
	c := newLoopbackHTTPClient(500 * time.Millisecond)
	resp, err := c.Get(strings.TrimRight(baseURL, "/") + "/mcp/health")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

// ListTools fetches the tool list from the running Askable bridge.
func (c *BridgeClient) ListTools() []Tool {
	url, ok := c.EnsureConnected(context.Background())
	if !ok {
		return nil
	}
	tools, err := c.fetchTools(url)
	if err == nil {
		return tools
	}
	if newURL, ok := c.rediscover(context.Background(), url); ok {
		if tools, retryErr := c.fetchTools(newURL); retryErr == nil {
			return tools
		}
	}
	return nil
}

func (c *BridgeClient) fetchTools(baseURL string) ([]Tool, error) {
	req, err := http.NewRequest(http.MethodGet, baseURL+"/mcp/tools", nil)
	if err != nil {
		return nil, err
	}
	if token := c.currentToken(); token != "" {
		req.Header.Set(bridgeTokenHeader, token)
	}
	req.Header.Set("User-Agent", "Askable MCP")
	req.Header.Set("X-Askable-MCP-Client", "Askable MCP")
	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("bridge status %d", resp.StatusCode)
	}
	var out struct {
		Tools []Tool `json:"tools"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return out.Tools, nil
}

// CallTool forwards a tool invocation to the running Askable bridge.
func (c *BridgeClient) CallTool(ctx context.Context, name string, args json.RawMessage) ToolCallResult {
	url, ok := c.EnsureConnected(ctx)
	if !ok {
		return ErrorResult("Askable desktop bridge is not running")
	}
	res, err := c.postToolCall(ctx, url, name, args)
	if err == nil {
		return res
	}
	if ctx.Err() == nil {
		if newURL, ok := c.rediscover(ctx, url); ok {
			if retryRes, retryErr := c.postToolCall(ctx, newURL, name, args); retryErr == nil {
				return retryRes
			} else {
				return ErrorResult(fmt.Sprintf("failed to reach Askable bridge (%s): %v", newURL, retryErr))
			}
		}
	}
	return ErrorResult(fmt.Sprintf("failed to reach Askable bridge (%s): %v", url, err))
}

func (c *BridgeClient) postToolCall(ctx context.Context, baseURL, name string, args json.RawMessage) (ToolCallResult, error) {
	if len(args) == 0 {
		args = json.RawMessage("{}")
	}
	payload, err := json.Marshal(map[string]any{
		"name":      name,
		"arguments": args,
	})
	if err != nil {
		return ErrorResult(err.Error()), nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/mcp/tools/call", bytes.NewReader(payload))
	if err != nil {
		return ErrorResult(err.Error()), nil
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Askable MCP")
	req.Header.Set("X-Askable-MCP-Client", "Askable MCP")
	if token := c.currentToken(); token != "" {
		req.Header.Set(bridgeTokenHeader, token)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return ToolCallResult{}, err
	}
	defer resp.Body.Close()
	var res ToolCallResult
	if err := json.NewDecoder(resp.Body).Decode(&res); err != nil {
		return ErrorResult("invalid response from Askable bridge: " + err.Error()), nil
	}
	return res, nil
}

// AdaptiveExecutor routes MCP calls to a running Askable desktop bridge when available
// (surviving bridge port changes across desktop restarts) and lazily initializes an
// in-process fallback Executor only if no desktop bridge is running when a tool is called.
type AdaptiveExecutor struct {
	bridge    *BridgeClient
	initLocal func() (Executor, func(), error)

	mu         sync.Mutex
	usedBridge bool
	local      Executor
	cleanup    func()
}

// NewAdaptiveExecutor constructs an AdaptiveExecutor for dataDir with a lazy local fallback factory.
func NewAdaptiveExecutor(dataDir string, initLocal func() (Executor, func(), error)) *AdaptiveExecutor {
	return &AdaptiveExecutor{
		bridge:    NewDiscoveringBridgeClient(dataDir),
		initLocal: initLocal,
	}
}

// ListTools returns tools from the live bridge if reachable, otherwise from the local tool catalog.
func (e *AdaptiveExecutor) ListTools() []Tool {
	if tools := e.bridge.ListTools(); len(tools) > 0 {
		e.mu.Lock()
		e.usedBridge = true
		e.mu.Unlock()
		return tools
	}
	e.mu.Lock()
	local := e.local
	e.mu.Unlock()
	if local != nil {
		return local.ListTools()
	}
	return NewServer(nil).ListTools()
}

// CallTool forwards to the desktop bridge whenever running, lazily falling back to local execution otherwise.
func (e *AdaptiveExecutor) CallTool(ctx context.Context, name string, args json.RawMessage) ToolCallResult {
	e.mu.Lock()
	local := e.local
	usedBridge := e.usedBridge
	e.mu.Unlock()

	if local != nil {
		return local.CallTool(ctx, name, args)
	}
	if usedBridge {
		return e.bridge.CallTool(ctx, name, args)
	}
	if _, ok := e.bridge.EnsureConnected(ctx); ok {
		e.mu.Lock()
		e.usedBridge = true
		e.mu.Unlock()
		return e.bridge.CallTool(ctx, name, args)
	}
	if e.initLocal == nil {
		return ErrorResult("Askable desktop bridge is not running")
	}

	e.mu.Lock()
	if e.local == nil && !e.usedBridge {
		if _, ok := e.bridge.EnsureConnected(ctx); ok {
			e.usedBridge = true
			e.mu.Unlock()
			return e.bridge.CallTool(ctx, name, args)
		}
		exec, cleanup, err := e.initLocal()
		if err != nil {
			e.mu.Unlock()
			return ErrorResult(err.Error())
		}
		e.local = exec
		e.cleanup = cleanup
	}
	local = e.local
	usedBridge = e.usedBridge
	e.mu.Unlock()

	if usedBridge {
		return e.bridge.CallTool(ctx, name, args)
	}
	return local.CallTool(ctx, name, args)
}

// Close releases the lazily initialized local executor if one was created.
func (e *AdaptiveExecutor) Close() {
	e.mu.Lock()
	cleanup := e.cleanup
	e.cleanup = nil
	e.mu.Unlock()
	if cleanup != nil {
		cleanup()
	}
}

func newBridgeToken() (string, error) {
	var buf [32]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf[:]), nil
}

func bridgeTokenOK(r *http.Request, want string) bool {
	got := strings.TrimSpace(r.Header.Get(bridgeTokenHeader))
	if want == "" || got == "" || len(got) != len(want) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}

func writeBridgeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
