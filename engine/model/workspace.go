package model

// EnvVarItem is a single variable row inside an Environment (preserving order and enabled state).
type EnvVarItem struct {
	Key     string `json:"key"`
	Value   string `json:"value"`
	Enabled bool   `json:"enabled"`
	Secret  bool   `json:"secret,omitempty"`
}

// Environment is a named set of variables used by REST requests and collections.
type Environment struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Color     string            `json:"color,omitempty"`
	IsGlobal  bool              `json:"isGlobal,omitempty"`
	Variables map[string]string `json:"variables"`
	Items     []EnvVarItem      `json:"items,omitempty"`
	Selected  bool              `json:"selected,omitempty"`
}

// SavedRequest is an API request persisted in a local collection.
type SavedRequest struct {
	ID                  string        `json:"id"`
	Folder              string        `json:"folder,omitempty"`
	Name                string        `json:"name"`
	Method              string        `json:"method"`
	URL                 string        `json:"url"`
	Headers             []HeaderEntry `json:"headers,omitempty"`
	Body                string        `json:"body,omitempty"`
	BodyType            string        `json:"bodyType,omitempty"`
	ApiKind             string        `json:"apiKind,omitempty"` // http|raw|websocket
	Params              []HeaderEntry `json:"params,omitempty"`
	ScriptEnabled       bool          `json:"scriptEnabled,omitempty"`
	Script              string        `json:"script,omitempty"`
	AuthType            string        `json:"authType,omitempty"`
	AuthUser            string        `json:"authUser,omitempty"`
	AuthPass            string        `json:"authPass,omitempty"`
	AuthToken           string        `json:"authToken,omitempty"`
	AuthKey             string        `json:"authKey,omitempty"`
	AuthValue           string        `json:"authValue,omitempty"`
	AuthApiKeyIn        string        `json:"authApiKeyIn,omitempty"`
	AuthDigestRealm     string        `json:"authDigestRealm,omitempty"`
	AuthDigestAlgorithm string        `json:"authDigestAlgorithm,omitempty"`
	AuthDigestQop       string        `json:"authDigestQop,omitempty"`
	AuthDigestNonce     string        `json:"authDigestNonce,omitempty"`
	AuthDigestOpaque    string        `json:"authDigestOpaque,omitempty"`
	Docs                string        `json:"docs,omitempty"`
	Protocol            string        `json:"protocol,omitempty"`
	RedirectMax         *int          `json:"redirectMax,omitempty"`
	ProxyMode           string        `json:"proxyMode,omitempty"`
	AutoSaveHistory     *bool         `json:"autoSaveHistory,omitempty"`
	UseCookie           *bool         `json:"useCookie,omitempty"`
	AskableIdEnabled    *bool         `json:"askableIdEnabled,omitempty"`
	SSLVerify           *bool         `json:"sslVerify,omitempty"`
	OmitParamEquals     *bool         `json:"omitParamEquals,omitempty"`
	WsPingIntervalSec   *int          `json:"wsPingIntervalSec,omitempty"`
	BodyFileName        string        `json:"bodyFileName,omitempty"`
	BodyFileSize        int64         `json:"bodyFileSize,omitempty"`
	GrpcProtoSource     string        `json:"grpcProtoSource,omitempty"`
	GrpcProtoPath       string        `json:"grpcProtoPath,omitempty"`
	GrpcImportPaths     []string      `json:"grpcImportPaths,omitempty"`
	GrpcMethod          string        `json:"grpcMethod,omitempty"`
	GrpcBytesBase64     *bool         `json:"grpcBytesBase64,omitempty"`
	CreatedAt           int64         `json:"createdAt,omitempty"`
	UpdatedAt           int64         `json:"updatedAt,omitempty"`
}

// SavedSpecFile is a Protobuf (.proto) specification stored under a 规范文件夹.
type SavedSpecFile struct {
	ID        string `json:"id"`
	Folder    string `json:"folder,omitempty"`
	Name      string `json:"name"`
	Content   string `json:"content,omitempty"`
	CreatedAt int64  `json:"createdAt,omitempty"`
	UpdatedAt int64  `json:"updatedAt,omitempty"`
}

// CollectionMeta is collection-level config (overview / params / headers / script / auth).
type CollectionMeta struct {
	Name                string        `json:"name"`
	Overview            string        `json:"overview,omitempty"`
	Params              []HeaderEntry `json:"params,omitempty"`
	Headers             []HeaderEntry `json:"headers,omitempty"`
	ScriptEnabled       bool          `json:"scriptEnabled,omitempty"`
	Script              string        `json:"script,omitempty"`
	AuthType            string        `json:"authType,omitempty"` // none|basic|bearer|apikey|digest
	AuthUser            string        `json:"authUser,omitempty"`
	AuthPass            string        `json:"authPass,omitempty"`
	AuthToken           string        `json:"authToken,omitempty"`
	AuthKey             string        `json:"authKey,omitempty"`
	AuthValue           string        `json:"authValue,omitempty"`
	AuthApiKeyIn        string        `json:"authApiKeyIn,omitempty"` // header|query
	AuthDigestRealm     string        `json:"authDigestRealm,omitempty"`
	AuthDigestAlgorithm string        `json:"authDigestAlgorithm,omitempty"`
	AuthDigestQop       string        `json:"authDigestQop,omitempty"`
	AuthDigestNonce     string        `json:"authDigestNonce,omitempty"`
	AuthDigestOpaque    string        `json:"authDigestOpaque,omitempty"`
	UpdatedAt           int64         `json:"updatedAt,omitempty"`
}

// RecentFile records a recently opened or exported session file.
type RecentFile struct {
	Name string `json:"name"`
	Path string `json:"path,omitempty"`
	At   int64  `json:"at"`
}

// RestHistoryEntry is one REST send snapshot for the API history sidebar.
type RestHistoryEntry struct {
	ID                  string                `json:"id"`
	At                  int64                 `json:"at"`
	Method              string                `json:"method"`
	URL                 string                `json:"url"`
	Headers             []HeaderEntry         `json:"headers,omitempty"`
	Body                string                `json:"body,omitempty"`
	BodyType            string                `json:"bodyType,omitempty"`
	Params              []HeaderEntry         `json:"params,omitempty"`
	AuthType            string                `json:"authType,omitempty"`
	AuthUser            string                `json:"authUser,omitempty"`
	AuthPass            string                `json:"authPass,omitempty"`
	AuthToken           string                `json:"authToken,omitempty"`
	AuthKey             string                `json:"authKey,omitempty"`
	AuthValue           string                `json:"authValue,omitempty"`
	AuthApiKeyIn        string                `json:"authApiKeyIn,omitempty"`
	AuthDigestRealm     string                `json:"authDigestRealm,omitempty"`
	AuthDigestAlgorithm string                `json:"authDigestAlgorithm,omitempty"`
	AuthDigestQop       string                `json:"authDigestQop,omitempty"`
	AuthDigestNonce     string                `json:"authDigestNonce,omitempty"`
	AuthDigestOpaque    string                `json:"authDigestOpaque,omitempty"`
	ApiKind             string                `json:"apiKind,omitempty"`
	GrpcProtoSource     string                `json:"grpcProtoSource,omitempty"`
	GrpcProtoPath       string                `json:"grpcProtoPath,omitempty"`
	GrpcImportPaths     []string              `json:"grpcImportPaths,omitempty"`
	GrpcMethod          string                `json:"grpcMethod,omitempty"`
	Protocol            string                `json:"protocol,omitempty"`
	StatusCode          int                   `json:"statusCode,omitempty"`
	StatusText          string                `json:"statusText,omitempty"`
	DurationMs          float64               `json:"durationMs,omitempty"`
	SizeBytes           int64                 `json:"sizeBytes,omitempty"`
	Error               string                `json:"error,omitempty"`
	Folder              string                `json:"folder,omitempty"`
	Name                string                `json:"name,omitempty"`
	Response            *RestResponseSnapshot `json:"response,omitempty"`
}

// RestResponseSnapshot stores the REST response alongside an API history entry.
type RestResponseSnapshot struct {
	StatusCode  int              `json:"statusCode"`
	StatusText  string           `json:"statusText"`
	Protocol    string           `json:"protocol"`
	DurationMs  float64          `json:"durationMs"`
	SizeBytes   int64            `json:"sizeBytes"`
	Headers     []HeaderEntry    `json:"headers"`
	BodyText    string           `json:"bodyText"`
	BodyHex     string           `json:"bodyHex"`
	IsBinary    bool             `json:"isBinary"`
	ContentType string           `json:"contentType"`
	Timing      *TimingInfo      `json:"timing,omitempty"`
	Error       string           `json:"error,omitempty"`
	ScriptError string           `json:"scriptError,omitempty"`
	ScriptLogs  []ScriptLogEntry `json:"scriptLogs,omitempty"`
	Warning     string           `json:"warning,omitempty"`
}

// DebugSessionMeta summarizes a persisted debug capture session for the History panel.
type DebugSessionMeta struct {
	ID          string `json:"id"`
	StartedAt   int64  `json:"startedAt"`
	EndedAt     int64  `json:"endedAt"`
	DurationMs  int64  `json:"durationMs"`
	RecordCount int    `json:"recordCount"`
}

// ScriptMode controls how a ScriptRule interacts with live traffic and inspector display.
type ScriptMode string

const (
	// ScriptModeMutate modifies live wire traffic (default / legacy behavior) and optionally captures logs/display.
	ScriptModeMutate ScriptMode = "mutate"
	// ScriptModeInspect never modifies wire traffic; outputs decoded views and console logs only.
	ScriptModeInspect ScriptMode = "inspect"
	// ScriptModeMitmCodec modifies wire traffic (including optional short-circuit response) and outputs separate decoded display data.
	ScriptModeMitmCodec ScriptMode = "mitm_codec"
	// ScriptModeOnDemand skips live proxy traffic and only executes when invoked manually on a captured record.
	ScriptModeOnDemand ScriptMode = "on_demand"
)

// NormalizeScriptMode returns a valid ScriptMode, defaulting empty/unknown values to ScriptModeMutate.
func NormalizeScriptMode(mode ScriptMode) ScriptMode {
	switch mode {
	case ScriptModeInspect, ScriptModeMitmCodec, ScriptModeOnDemand:
		return mode
	default:
		return ScriptModeMutate
	}
}

// ScriptRule runs Python code against matching requests or responses.
type ScriptRule struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Method     string     `json:"method,omitempty"`
	URL        string     `json:"url"`
	Wildcard   bool       `json:"wildcard"`
	Enabled    bool       `json:"enabled"`
	OnRequest  bool       `json:"onRequest"`
	OnResponse bool       `json:"onResponse"`
	Mode       ScriptMode `json:"mode,omitempty"`
	Code       string     `json:"code"`
}
