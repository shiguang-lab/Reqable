package service

import (
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/engine/model"
	"github.com/askable/askable/engine/proxy"
	"github.com/askable/askable/storage"
)

// SettingsService manages persisted UI and application preferences.
type SettingsService struct {
	mu    sync.Mutex
	store *storage.Store
	bus   *eventbus.Bus
	prefs *model.AppPrefs
}

// NewSettingsService constructs a SettingsService.
func NewSettingsService(store *storage.Store, bus *eventbus.Bus, prefs *model.AppPrefs) *SettingsService {
	return &SettingsService{
		store: store,
		bus:   bus,
		prefs: prefs,
	}
}

// GetPrefs returns the current preferences.
func (s *SettingsService) GetPrefs() model.AppPrefs {
	s.mu.Lock()
	defer s.mu.Unlock()
	return *s.prefs
}

// UpdatePrefs persists UI theme, accent color, layout direction, and proxy preferences.
func (s *SettingsService) UpdatePrefs(next model.AppPrefs) (model.AppPrefs, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if next.ProxyPort <= 0 {
		next.ProxyPort = s.prefs.ProxyPort
	}
	if next.ProxyHost == "" {
		next.ProxyHost = s.prefs.ProxyHost
	}
	if next.ThemeMode == "" {
		next.ThemeMode = s.prefs.ThemeMode
	}
	if next.AccentColor == "" {
		next.AccentColor = s.prefs.AccentColor
	}
	if next.SplitDirection == "" {
		next.SplitDirection = s.prefs.SplitDirection
	}
	*s.prefs = next
	err := s.store.SavePrefs(*s.prefs)
	s.bus.Emit("prefs:updated", *s.prefs)
	return *s.prefs, err
}

// RestHTTPInput represents a REST request composed from the UI or Compose action.
type RestHTTPInput struct {
	Method   string              `json:"method"`
	URL      string              `json:"url"`
	Headers  []model.HeaderEntry `json:"headers"`
	Body     string              `json:"body"`
	UseProxy bool                `json:"useProxy"`
}

// RestHTTPOutput holds the executed REST response for the REST Tab inspector.
type RestHTTPOutput struct {
	StatusCode  int                 `json:"statusCode"`
	StatusText  string              `json:"statusText"`
	Protocol    string              `json:"protocol"`
	DurationMs  float64             `json:"durationMs"`
	SizeBytes   int64               `json:"sizeBytes"`
	Headers     []model.HeaderEntry `json:"headers"`
	BodyText    string              `json:"bodyText"`
	BodyHex     string              `json:"bodyHex"`
	IsBinary    bool                `json:"isBinary"`
	ContentType string              `json:"contentType"`
	Error       string              `json:"error,omitempty"`
}

// RestService executes ad-hoc REST HTTP requests (supporting Compose from Capture).
type RestService struct {
	proxySrv *proxy.Server
}

// NewRestService constructs a RestService.
func NewRestService(proxySrv *proxy.Server) *RestService {
	return &RestService{proxySrv: proxySrv}
}

// SendHTTP executes an HTTP request and returns decoded headers/body/timing.
func (s *RestService) SendHTTP(input RestHTTPInput) RestHTTPOutput {
	start := time.Now()
	method := strings.ToUpper(strings.TrimSpace(input.Method))
	if method == "" {
		method = http.MethodGet
	}

	var bodyReader io.Reader
	if input.Body != "" && method != http.MethodGet && method != http.MethodHead {
		bodyReader = strings.NewReader(input.Body)
	}

	req, err := http.NewRequest(method, strings.TrimSpace(input.URL), bodyReader)
	if err != nil {
		return RestHTTPOutput{Error: err.Error()}
	}
	for _, h := range input.Headers {
		if h.Disabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		req.Header.Add(h.Key, h.Value)
	}

	tr := &http.Transport{
		ForceAttemptHTTP2: true,
		TLSClientConfig:   &tls.Config{InsecureSkipVerify: true},
	}
	if input.UseProxy && s.proxySrv != nil && s.proxySrv.IsRunning() && s.proxySrv.Addr() != "" {
		if pURL, pErr := url.Parse("http://" + s.proxySrv.Addr()); pErr == nil {
			tr.Proxy = http.ProxyURL(pURL)
		}
	}

	client := &http.Client{
		Transport: tr,
		Timeout:   30 * time.Second,
	}
	resp, err := client.Do(req)
	if err != nil {
		return RestHTTPOutput{
			DurationMs: float64(time.Since(start).Microseconds()) / 1000.0,
			Error:      err.Error(),
		}
	}
	defer resp.Body.Close()

	rawBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return RestHTTPOutput{
			StatusCode: resp.StatusCode,
			StatusText: resp.Status,
			DurationMs: float64(time.Since(start).Microseconds()) / 1000.0,
			Error:      err.Error(),
		}
	}

	ct := resp.Header.Get("Content-Type")
	ce := resp.Header.Get("Content-Encoding")
	text, hexDump, isBin := proxy.DecodeBodyForInspect(rawBody, ce, ct)
	headers := make([]model.HeaderEntry, 0, len(resp.Header))
	for k, vals := range resp.Header {
		for _, v := range vals {
			headers = append(headers, model.HeaderEntry{Key: k, Value: v})
		}
	}

	return RestHTTPOutput{
		StatusCode:  resp.StatusCode,
		StatusText:  fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode)),
		Protocol:    resp.Proto,
		DurationMs:  float64(time.Since(start).Microseconds()) / 1000.0,
		SizeBytes:   int64(len(rawBody)),
		Headers:     headers,
		BodyText:    text,
		BodyHex:     hexDump,
		IsBinary:    isBin,
		ContentType: ct,
	}
}
