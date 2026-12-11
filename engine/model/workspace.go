package model

// Environment is a named set of variables used by REST requests and collections.
type Environment struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Variables map[string]string `json:"variables"`
	Selected  bool              `json:"selected,omitempty"`
}

// SavedRequest is an API request persisted in a local collection.
type SavedRequest struct {
	ID        string        `json:"id"`
	Folder    string        `json:"folder,omitempty"`
	Name      string        `json:"name"`
	Method    string        `json:"method"`
	URL       string        `json:"url"`
	Headers   []HeaderEntry `json:"headers,omitempty"`
	Body      string        `json:"body,omitempty"`
	CreatedAt int64         `json:"createdAt,omitempty"`
	UpdatedAt int64         `json:"updatedAt,omitempty"`
}

// RecentFile records a recently opened or exported session file.
type RecentFile struct {
	Name string `json:"name"`
	Path string `json:"path,omitempty"`
	At   int64  `json:"at"`
}

// ScriptRule runs Python code against matching requests or responses.
type ScriptRule struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	URL        string `json:"url"`
	Wildcard   bool   `json:"wildcard"`
	Enabled    bool   `json:"enabled"`
	OnRequest  bool   `json:"onRequest"`
	OnResponse bool   `json:"onResponse"`
	Code       string `json:"code"`
}
