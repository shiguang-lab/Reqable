package model

// SearchScope defines which part of a TrafficRecord a search condition inspects.
type SearchScope string

const (
	ScopeAll         SearchScope = "all"
	ScopeURL         SearchScope = "url"
	ScopeMethod      SearchScope = "method"
	ScopeReqType     SearchScope = "req_type"
	ScopeReqHeaders  SearchScope = "req_headers"
	ScopeReqBody     SearchScope = "req_body"
	ScopeRespType    SearchScope = "resp_type"
	ScopeRespHeaders SearchScope = "resp_headers"
	ScopeRespBody    SearchScope = "resp_body"
	ScopeCode        SearchScope = "code"
	ScopeServerAddr  SearchScope = "server_addr"
	ScopeClientAddr  SearchScope = "client_addr"
	ScopeHighlight   SearchScope = "highlight"
	ScopeInterceptor SearchScope = "interceptor"
	ScopeNote        SearchScope = "note"
	ScopeConsole     SearchScope = "console"

	// Legacy aliases kept for backwards compatibility with saved filters.
	ScopeHeaders SearchScope = "headers"
	ScopeBody    SearchScope = "body"
	ScopeHost    SearchScope = "host"
	ScopeIP      SearchScope = "ip"
)

// SearchCondition represents one row in the advanced multi-condition filter bar.
type SearchCondition struct {
	ID            string      `json:"id"`
	Enabled       bool        `json:"enabled"`
	Scope         SearchScope `json:"scope"`
	Operator      string      `json:"operator,omitempty"` // contains | not_contains | equals | not_equals | starts_with | ends_with | wildcard | not_wildcard | regex | not_regex
	Pattern       string      `json:"pattern,omitempty"`
	Values        []string    `json:"values,omitempty"` // used for multi-chip method/code filters
	Regex         bool        `json:"regex"`
	CaseSensitive bool        `json:"caseSensitive"`
	DeepSearch    bool        `json:"deepSearch,omitempty"`
}

// FilterQuery combines quick chips, advanced search conditions, and Workbench selections.
type FilterQuery struct {
	// Quick bar pills: empty means All; otherwise any matching category/protocol/status group
	SchemeFilter      string            `json:"schemeFilter,omitempty"`   // "", "http", "https", "websocket", "sse"
	ProtocolFilter    string            `json:"protocolFilter,omitempty"` // "", "http1", "http2"
	MediaFilters      []MediaCategory   `json:"mediaFilters,omitempty"`   // json, xml, text, html, js, image, media, binary
	StatusGroups      []string          `json:"statusGroups,omitempty"`   // "1xx", "2xx", "3xx", "4xx", "5xx"
	OnlyBookmarked    bool              `json:"onlyBookmarked,omitempty"`
	OnlyFavorited     bool              `json:"onlyFavorited,omitempty"`
	OnlyRewritten     bool              `json:"onlyRewritten,omitempty"`
	SelectedBookmarks []string          `json:"selectedBookmarks,omitempty"` // bookmark hosts (OR)
	SelectedDevices   []string          `json:"selectedDevices,omitempty"`   // matched by device label (e.g. 本机)
	SelectedApps      []string          `json:"selectedApps,omitempty"`      // matched by AppID or AppName
	SelectedDomains   []string          `json:"selectedDomains,omitempty"`   // host or host+pathPrefix
	Conditions        []SearchCondition `json:"conditions,omitempty"`
	QuickKeyword      string            `json:"quickKeyword,omitempty"`
	HeaderKeys        []string          `json:"headerKeys,omitempty"`
	KnownAppIcons     []string          `json:"knownAppIcons,omitempty"`
	OmitWorkbench     bool              `json:"omitWorkbench,omitempty"`
	SinceVersion      int64             `json:"sinceVersion,omitempty"`
	KnownWorkbenchVer int64             `json:"knownWorkbenchVer,omitempty"`
}

// BookmarkItemNode is a domain/path leaf under a bookmark folder in the workbench tree.
type BookmarkItemNode struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Host  string `json:"host"`
	Path  string `json:"path,omitempty"`
	Count int    `json:"count"`
}

// BookmarkNode represents a folder under Workbench -> 书签 (with nested host items).
type BookmarkNode struct {
	ID        string             `json:"id"`
	Name      string             `json:"name"`
	Color     string             `json:"color,omitempty"`
	IsDefault bool               `json:"isDefault,omitempty"`
	Count     int                `json:"count"` // number of items (or matching traffic when leaf-less legacy)
	Items     []BookmarkItemNode `json:"items,omitempty"`
}

// DeviceNode represents an aggregated capture device under Workbench -> 设备.
type DeviceNode struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// AppNode represents an aggregated client application under Workbench -> 应用程序.
type AppNode struct {
	AppID   string `json:"appId"`
	AppName string `json:"appName"`
	AppIcon string `json:"appIcon,omitempty"`
	Count   int    `json:"count"`
}

// DomainPathNode represents a node in the hierarchical URL path tree under Workbench -> 结构.
type DomainPathNode struct {
	Key           string           `json:"key"`        // e.g. "api.example.com/api/v1"
	Segment       string           `json:"segment"`    // e.g. "v1"
	PathPrefix    string           `json:"pathPrefix"` // e.g. "/api/v1"
	Count         int              `json:"count"`
	IsLeaf        bool             `json:"isLeaf,omitempty"`
	MediaCategory MediaCategory    `json:"mediaCategory,omitempty"`
	Children      []DomainPathNode `json:"children,omitempty"`
}

// DomainNode represents an aggregated host under Workbench -> 域名 & 结构.
type DomainNode struct {
	Host     string           `json:"host"`
	Scheme   string           `json:"scheme"`
	Count    int              `json:"count"`
	Children []DomainPathNode `json:"children,omitempty"`
}

// WorkbenchSnapshot contains the real-time aggregated Workbench tree data.
type WorkbenchSnapshot struct {
	Bookmarks    []BookmarkNode `json:"bookmarks"`
	Devices      []DeviceNode   `json:"devices"`
	Applications []AppNode      `json:"applications"`
	Domains      []DomainNode   `json:"domains"`
	// DeviceApps / AppHosts power cascading workbench filters (device → app → domain).
	DeviceApps    map[string][]string `json:"deviceApps,omitempty"` // deviceId -> appIds
	AppHosts      map[string][]string `json:"appHosts,omitempty"`   // appId/appName -> hosts
	TotalCount    int                 `json:"totalCount"`
	FilteredCount int                 `json:"filteredCount"`
	FavoriteCount int                 `json:"favoriteCount"`
}
