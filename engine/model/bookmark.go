package model

import (
	"strings"
	"time"
)

const DefaultBookmarkFolderID = "pinned"
const DefaultBookmarkFolderName = "我的书签"

// BookmarkItem is a domain or path entry under a bookmark folder.
// Path empty (or "/") means domain-only; otherwise host+path prefix (official 添加路径).
type BookmarkItem struct {
	ID   string `json:"id"`
	Host string `json:"host"`
	Path string `json:"path,omitempty"`
	Name string `json:"name,omitempty"` // optional display override; empty → PatternKey()
}

// NormalizeBookmarkPath trims and normalizes a URL path for bookmark storage.
func NormalizeBookmarkPath(raw string) string {
	p := strings.TrimSpace(raw)
	if p == "" || p == "/" {
		return ""
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	// drop trailing slash except root
	if len(p) > 1 {
		p = strings.TrimRight(p, "/")
	}
	return p
}

// PatternKey returns the filter/selection key: "host" or "host/path..." (no leading slash on path segment).
func (it BookmarkItem) PatternKey() string {
	host := strings.TrimSpace(it.Host)
	path := NormalizeBookmarkPath(it.Path)
	if path == "" {
		return host
	}
	return host + "/" + strings.TrimPrefix(path, "/")
}

// DisplayName returns the sidebar label for this bookmark item.
func (it BookmarkItem) DisplayName() string {
	if strings.TrimSpace(it.Name) != "" {
		return it.Name
	}
	return it.PatternKey()
}

// IsDomainOnly reports whether this bookmark matches an entire host.
func (it BookmarkItem) IsDomainOnly() bool {
	return NormalizeBookmarkPath(it.Path) == ""
}

// Matches reports whether host/path is covered by this bookmark.
func (it BookmarkItem) Matches(host, path string) bool {
	if !strings.EqualFold(strings.TrimSpace(host), strings.TrimSpace(it.Host)) {
		return false
	}
	prefix := NormalizeBookmarkPath(it.Path)
	if prefix == "" {
		return true
	}
	recPath := path
	if recPath == "" {
		recPath = "/"
	}
	if !strings.HasPrefix(recPath, "/") {
		recPath = "/" + recPath
	}
	return recPath == prefix || strings.HasPrefix(recPath, prefix+"/")
}

// BookmarkFolder groups bookmark items under Workbench → 书签.
type BookmarkFolder struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	IsDefault bool           `json:"isDefault,omitempty"`
	Items     []BookmarkItem `json:"items"`
}

// BookmarkConfig is the persisted bookmark tree (folders + items).
type BookmarkConfig struct {
	Folders []BookmarkFolder `json:"folders"`
}

// DefaultBookmarkConfig returns the official single default folder "我的书签".
func DefaultBookmarkConfig() BookmarkConfig {
	return BookmarkConfig{
		Folders: []BookmarkFolder{
			{
				ID:        DefaultBookmarkFolderID,
				Name:      DefaultBookmarkFolderName,
				IsDefault: true,
				Items:     []BookmarkItem{},
			},
		},
	}
}

// EnsureDefaultFolder guarantees the default folder exists.
func (c *BookmarkConfig) EnsureDefaultFolder() {
	if c == nil {
		return
	}
	for _, f := range c.Folders {
		if f.ID == DefaultBookmarkFolderID || f.IsDefault {
			return
		}
	}
	def := BookmarkFolder{
		ID:        DefaultBookmarkFolderID,
		Name:      DefaultBookmarkFolderName,
		IsDefault: true,
		Items:     []BookmarkItem{},
	}
	c.Folders = append([]BookmarkFolder{def}, c.Folders...)
}

// HostSet returns lower-cased hosts that have at least one domain-only bookmark.
func (c BookmarkConfig) HostSet() map[string]struct{} {
	out := make(map[string]struct{})
	for _, f := range c.Folders {
		for _, it := range f.Items {
			if !it.IsDomainOnly() {
				continue
			}
			h := strings.ToLower(strings.TrimSpace(it.Host))
			if h != "" {
				out[h] = struct{}{}
			}
		}
	}
	return out
}

// MatchesRecord reports whether any bookmark covers the given host/path.
func (c BookmarkConfig) MatchesRecord(host, path string) bool {
	for _, f := range c.Folders {
		for _, it := range f.Items {
			if it.Matches(host, path) {
				return true
			}
		}
	}
	return false
}

// FindItem returns folder index, item index, and the item by id.
func (c *BookmarkConfig) FindItem(itemID string) (folderIdx, itemIdx int, item BookmarkItem, ok bool) {
	if c == nil {
		return -1, -1, BookmarkItem{}, false
	}
	for fi, f := range c.Folders {
		for ii, it := range f.Items {
			if it.ID == itemID {
				return fi, ii, it, true
			}
		}
	}
	return -1, -1, BookmarkItem{}, false
}

// FindItemByPattern returns the first item with the same host+path in folderID (empty = any).
func (c *BookmarkConfig) FindItemByPattern(folderID, host, path string) (folderIdx, itemIdx int, item BookmarkItem, ok bool) {
	if c == nil {
		return -1, -1, BookmarkItem{}, false
	}
	host = strings.TrimSpace(host)
	path = NormalizeBookmarkPath(path)
	if host == "" {
		return -1, -1, BookmarkItem{}, false
	}
	for fi, f := range c.Folders {
		if folderID != "" && f.ID != folderID {
			continue
		}
		for ii, it := range f.Items {
			if strings.EqualFold(it.Host, host) && NormalizeBookmarkPath(it.Path) == path {
				return fi, ii, it, true
			}
		}
	}
	return -1, -1, BookmarkItem{}, false
}

// FindItemByHost is kept for callers that only care about domain bookmarks.
func (c *BookmarkConfig) FindItemByHost(folderID, host string) (folderIdx, itemIdx int, item BookmarkItem, ok bool) {
	return c.FindItemByPattern(folderID, host, "")
}

// NewBookmarkItemID creates a unique-ish bookmark item id.
func NewBookmarkItemID() string {
	return "bm_" + strings.ReplaceAll(time.Now().Format("20060102150405.000"), ".", "")
}

// NewBookmarkFolderID creates a unique-ish bookmark folder id.
func NewBookmarkFolderID() string {
	return "bf_" + strings.ReplaceAll(time.Now().Format("20060102150405.000"), ".", "")
}
