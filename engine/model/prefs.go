package model

// AppPrefs stores user preferences and persisted workbench/UI settings.
type AppPrefs struct {
	ProxyHost           string   `json:"proxyHost"`
	ProxyPort           int      `json:"proxyPort"`
	AutoSystemProxy     bool     `json:"autoSystemProxy"`
	OverrideSystemProxy bool     `json:"overrideSystemProxy"`
	Recording           bool     `json:"recording"`
	RewriteEnabled      bool     `json:"rewriteEnabled"`
	SecondaryProxyURL   string   `json:"secondaryProxyUrl,omitempty"`
	SSLBypassHosts      []string `json:"sslBypassHosts,omitempty"`
	ThemeMode           string   `json:"themeMode"`      // "dark" | "light"
	AccentColor         string   `json:"accentColor"`    // hex color
	SplitDirection      string   `json:"splitDirection"` // "vertical" | "horizontal"
	WorkbenchVisible    bool     `json:"workbenchVisible"`
}

// DefaultPrefs returns sensible initial settings mirroring Askable defaults.
func DefaultPrefs() AppPrefs {
	return AppPrefs{
		ProxyHost:           "127.0.0.1",
		ProxyPort:           9000,
		AutoSystemProxy:     true,
		OverrideSystemProxy: false,
		Recording:           true,
		RewriteEnabled:      true,
		ThemeMode:           "dark",
		AccentColor:         "#EAB242",
		SplitDirection:      "horizontal",
		WorkbenchVisible:    true,
	}
}
