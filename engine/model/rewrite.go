package model

// RewriteActionType enumerates the 5 Askable rewrite modes.
type RewriteActionType int

const (
	RewriteRedirect        RewriteActionType = 0
	RewriteReplaceRequest  RewriteActionType = 1
	RewriteReplaceResponse RewriteActionType = 2
	RewriteModifyRequest   RewriteActionType = 3
	RewriteModifyResponse  RewriteActionType = 4
)

// RewriteBodyType enumerates replacement body payload modes.
type RewriteBodyType int

const (
	RewriteBodyNone   RewriteBodyType = 0
	RewriteBodyText   RewriteBodyType = 1
	RewriteBodyBinary RewriteBodyType = 2
)

// RewriteModifyType enumerates the 7 atomic modify operations supported by Modify Request/Response.
type RewriteModifyType int

const (
	ModifyBody         RewriteModifyType = 0
	ModifyAddQuery     RewriteModifyType = 1
	ModifyQuery        RewriteModifyType = 2
	ModifyRemoveQuery  RewriteModifyType = 3
	ModifyAddHeader    RewriteModifyType = 4
	ModifyHeader       RewriteModifyType = 5
	ModifyRemoveHeader RewriteModifyType = 6
)

// RewriteReplaceBody defines a body replacement payload.
type RewriteReplaceBody struct {
	Type    RewriteBodyType `json:"type"`
	Payload string          `json:"payload"`
}

// RewriteModifyPayload defines parameters for a single atomic modify operation.
type RewriteModifyPayload struct {
	// Used by AddQuery(1) and AddHeader(4)
	Name  string `json:"name,omitempty"`
	Value string `json:"value,omitempty"`

	// Used by ModifyBody(0), ModifyQuery(2), ModifyHeader(5)
	Pattern       string `json:"pattern,omitempty"`
	Replacement   string `json:"replacement,omitempty"`
	Regex         bool   `json:"regex,omitempty"`
	CaseSensitive bool   `json:"caseSensitive,omitempty"`

	// Used by RemoveQuery(3) and RemoveHeader(6)
	Pattern1       string `json:"pattern1,omitempty"`
	Regex1         bool   `json:"regex1,omitempty"`
	CaseSensitive1 bool   `json:"caseSensitive1,omitempty"`
	Pattern2       string `json:"pattern2,omitempty"`
	Regex2         bool   `json:"regex2,omitempty"`
	CaseSensitive2 bool   `json:"caseSensitive2,omitempty"`
}

// RewriteModifyItem represents one enabled/disabled modification step inside Modify Request/Response.
type RewriteModifyItem struct {
	ID        string               `json:"id"`
	Type      RewriteModifyType    `json:"type"`
	IsEnabled bool                 `json:"isEnabled"`
	Modify    RewriteModifyPayload `json:"modify"`
}

// RewriteAction defines what happens when a rewrite rule matches.
type RewriteAction struct {
	Type RewriteActionType `json:"type"`

	// Redirect (0)
	RedirectURL     string `json:"redirectUrl,omitempty"`
	ExcludeURL      string `json:"excludeUrl,omitempty"`
	ExcludeWildcard bool   `json:"excludeWildcard,omitempty"`
	PreserveHost    bool   `json:"preserveHost,omitempty"`

	// ReplaceRequest (1) & ReplaceResponse (2)
	RequestLineEnabled bool               `json:"requestLineEnabled,omitempty"`
	StatusLineEnabled  bool               `json:"statusLineEnabled,omitempty"`
	HeadersEnabled     bool               `json:"headersEnabled,omitempty"`
	BodyEnabled        bool               `json:"bodyEnabled,omitempty"`
	Method             string             `json:"method,omitempty"`
	Path               string             `json:"path,omitempty"`
	Code               int                `json:"code,omitempty"`
	StatusText         string             `json:"statusText,omitempty"`
	Headers            []HeaderEntry      `json:"headers,omitempty"`
	Body               RewriteReplaceBody `json:"body"`

	// ModifyRequest (3) & ModifyResponse (4)
	Modifies []RewriteModifyItem `json:"modifies,omitempty"`
}

// RewriteFolder groups rewrite rules in the left tree.
type RewriteFolder struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	IsEnabled bool   `json:"isEnabled"`
	Order     int    `json:"order"`
}

// RewriteRule represents a single traffic rewrite rule.
type RewriteRule struct {
	ID        string        `json:"id"`
	FolderID  string        `json:"folderId,omitempty"`
	Name      string        `json:"name"`
	IsEnabled bool          `json:"isEnabled"`
	Order     int           `json:"order"`
	Method    string        `json:"method"` // empty string matches any HTTP method
	URL       string        `json:"url"`
	Wildcard  bool          `json:"wildcard"`
	Action    RewriteAction `json:"action"`
	CreatedAt int64         `json:"createdAt"`
	UpdatedAt int64         `json:"updatedAt"`
}

// RewriteConfig is the persisted set of rewrite folders and rules.
type RewriteConfig struct {
	GlobalEnabled bool            `json:"globalEnabled"`
	Folders       []RewriteFolder `json:"folders"`
	Rules         []RewriteRule   `json:"rules"`
}
