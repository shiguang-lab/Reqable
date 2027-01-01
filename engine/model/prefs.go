package model

// RestRequestDefaults are global defaults applied to newly opened REST tabs.
type RestRequestDefaults struct {
	Protocol         string `json:"protocol"`
	RedirectMax      int    `json:"redirectMax"`
	ProxyMode        string `json:"proxyMode"` // none | debug | system
	AutoSaveHistory  bool   `json:"autoSaveHistory"`
	UseCookie        bool   `json:"useCookie"`
	AskableIdEnabled bool   `json:"askableIdEnabled"`
	SslVerify        bool   `json:"sslVerify"`
	OmitParamEquals  bool   `json:"omitParamEquals"`
	GrpcBytesBase64  *bool  `json:"grpcBytesBase64,omitempty"`
}

// AppPrefs stores user preferences and persisted workbench/UI settings.
type AppPrefs struct {
	ProxyHost           string               `json:"proxyHost"`
	ProxyPort           int                  `json:"proxyPort"`
	ProxyEnabled        bool                 `json:"proxyEnabled"`
	AutoSystemProxy     bool                 `json:"autoSystemProxy"`
	OverrideSystemProxy bool                 `json:"overrideSystemProxy"`
	Recording           bool                 `json:"recording"`
	RewriteEnabled      bool                 `json:"rewriteEnabled"`
	SecondaryProxyURL   string               `json:"secondaryProxyUrl,omitempty"`
	SecondaryProxyRules []SecondaryProxyRule `json:"secondaryProxyRules,omitempty"`
	ReverseProxyEnabled bool                 `json:"reverseProxyEnabled,omitempty"`
	ReverseProxies      []ReverseProxyRule   `json:"reverseProxies,omitempty"`
	SSLBypassHosts      []string             `json:"sslBypassHosts,omitempty"`
	ThemeMode           string               `json:"themeMode"`      // "dark" | "light"
	AccentColor         string               `json:"accentColor"`    // hex color
	SplitDirection      string               `json:"splitDirection"` // "vertical" | "horizontal"
	WorkbenchVisible    bool                 `json:"workbenchVisible"`
	RestDefaults        *RestRequestDefaults `json:"restDefaults,omitempty"`
	DeviceID            string               `json:"deviceId,omitempty"`
	DeviceName          string               `json:"deviceName,omitempty"`
	DeviceToken         string               `json:"deviceToken,omitempty"`
	DeviceCollab        bool                 `json:"deviceCollab,omitempty"`
	DeviceDiscovery     bool                 `json:"deviceDiscovery,omitempty"`
	DeviceQrAutoClose   bool                 `json:"deviceQrAutoClose,omitempty"`
	HistoryRetentionDays *int                `json:"historyRetentionDays,omitempty"`
	CodeTheme           string               `json:"codeTheme,omitempty"`
	UIScale             int                  `json:"uiScale,omitempty"`
	Language            string               `json:"language,omitempty"`
	ZenMode             bool                 `json:"zenMode,omitempty"`
	SyncSplitLayout     bool                 `json:"syncSplitLayout,omitempty"`
	TableMode           *bool                `json:"tableMode,omitempty"`
	URLAutocomplete     *bool                `json:"urlAutocomplete,omitempty"`
	QuickCreateHttp     bool                 `json:"quickCreateHttp,omitempty"`
	HttpRawMode         bool                 `json:"httpRawMode,omitempty"`
	AutoStartProxy      bool                 `json:"autoStartProxy,omitempty"`
	DebugLog            bool                 `json:"debugLog,omitempty"`
	UpdateChannel       string               `json:"updateChannel,omitempty"`
	APIServiceEnabled   *bool                `json:"apiServiceEnabled,omitempty"`
	DataMasking         *bool                `json:"dataMasking,omitempty"`
	LocalhostOnly       bool                 `json:"localhostOnly"`
	UploadCrashLog      *bool                `json:"uploadCrashLog,omitempty"`
	UploadUsageStats    *bool                `json:"uploadUsageStats,omitempty"`
}

// SecondaryProxyRule sends matching hosts through one upstream proxy.
type SecondaryProxyRule struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	Pattern string `json:"pattern"`
	URL     string `json:"url"`
}

// ReverseProxyRule listens on a local port and forwards traffic to TargetURL.
type ReverseProxyRule struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Enabled    bool   `json:"enabled"`
	ListenPort int    `json:"listenPort"`
	TargetURL  string `json:"targetUrl"`
	TLS        bool   `json:"tls"`
}

// DefaultPrefs returns sensible initial settings mirroring Askable defaults.
func DefaultPrefs() AppPrefs {
	return AppPrefs{
		ProxyHost:           "127.0.0.1",
		ProxyPort:           9000,
		ProxyEnabled:        false,
		AutoSystemProxy:     true,
		OverrideSystemProxy: false,
		Recording:           true,
		RewriteEnabled:      true,
		ThemeMode:           "dark",
		AccentColor:         "#EAB242",
		SplitDirection:      "horizontal",
		WorkbenchVisible:    true,
		LocalhostOnly:       false,
	}
}
