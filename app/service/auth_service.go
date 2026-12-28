package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
	"github.com/askable/askable/storage"
)

const (
	defaultShiguangAuthOrigin    = "https://shiguanglab.com"
	defaultShiguangBillingOrigin = "https://billing.shiguanglab.com"
	shiguangClientID             = "askable"
	shiguangAppScheme            = "askable"
	shiguangAppHost              = "oauth"
	shiguangAppPath              = "/callback"
	shiguangDefaultScope         = "profile offline_access"
	authLoginTimeout             = 10 * time.Minute
)

// AuthState is the public authentication state exposed to the frontend UI.
type AuthState struct {
	Authenticated bool              `json:"authenticated"`
	SigningIn     bool              `json:"signingIn"`
	User          *storage.AuthUser `json:"user,omitempty"`
	Error         string            `json:"error,omitempty"`
}

type pendingAuth struct {
	state     string
	verifier  string
	expiresAt time.Time
}

type tokenEndpointResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int64  `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	LicenseToken string `json:"license_token"`
	Scope        string `json:"scope"`
	Error        string `json:"error"`
}

type userInfoPayload struct {
	Subject           string   `json:"sub"`
	Name              string   `json:"name"`
	Email             string   `json:"email"`
	PreferredUsername string   `json:"preferred_username"`
	Picture           string   `json:"picture"`
	OrganizationID    string   `json:"org_id"`
	Roles             []string `json:"roles"`
	Entitlements      []string `json:"entitlements"`
	LicenseToken      string   `json:"license_token"`
}

var errUserInfoUnauthorized = errors.New("userinfo unauthorized")

// AuthService manages Shiguang OAuth 2.0 PKCE login, token refresh, and user profile state.
type AuthService struct {
	mu            sync.Mutex
	refreshMu     sync.Mutex
	persistMu     sync.Mutex
	store         *storage.Store
	bus           *eventbus.Bus
	httpClient    *http.Client
	authOrigin    string
	billingOrigin string
	openURL       func(string) error
	onFocusWindow func()
	now           func() time.Time

	session      storage.AuthSession
	sessionEpoch uint64
	pending      *pendingAuth
	lastError    string

	entitlements         *entitlement.Manager
	onEntitlementChanged func()
	stopRefresh          chan struct{}
	refreshOnce          sync.Once
}

// NewAuthService constructs an AuthService and loads any persisted session.
func NewAuthService(store *storage.Store, bus *eventbus.Bus, openURL func(string) error) *AuthService {
	origin := strings.TrimRight(strings.TrimSpace(os.Getenv("SHIGUANG_AUTH_ORIGIN")), "/")
	if origin == "" {
		origin = defaultShiguangAuthOrigin
	}
	billingOrigin := strings.TrimRight(strings.TrimSpace(os.Getenv("SHIGUANG_BILLING_ORIGIN")), "/")
	if billingOrigin == "" {
		billingOrigin = defaultShiguangBillingOrigin
	}
	svc := &AuthService{
		store:         store,
		bus:           bus,
		httpClient:    &http.Client{Timeout: 15 * time.Second},
		authOrigin:    origin,
		billingOrigin: billingOrigin,
		openURL:       openURL,
		now:           time.Now,
		sessionEpoch:  1,
	}
	if store != nil {
		if sess, err := store.LoadAuthSession(); err == nil {
			svc.session = sess
		}
	}
	return svc
}

// SetOnFocusWindow registers a callback to bring the main window forward after OAuth redirect.
func (s *AuthService) SetOnFocusWindow(fn func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onFocusWindow = fn
}

// SetOpenURL registers the system browser launcher.
func (s *AuthService) SetOpenURL(fn func(string) error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.openURL = fn
}

// BillingOrigin returns the configured billing-service base URL.
func (s *AuthService) BillingOrigin() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.billingOrigin
}

// AccessToken returns the current OAuth access token (empty when signed out).
func (s *AuthService) AccessToken() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.session.AccessToken
}

// StartAutoRefresh refreshes the user's OAuth session and entitlements on startup and every 6 hours.
func (s *AuthService) StartAutoRefresh() {
	s.refreshOnce.Do(func() {
		stop := make(chan struct{})
		s.mu.Lock()
		s.stopRefresh = stop
		s.mu.Unlock()
		go func() {
			select {
			case <-stop:
				return
			default:
			}
			_, _ = s.refreshUserInfoWithActivity(true)
			ticker := time.NewTicker(6 * time.Hour)
			defer ticker.Stop()
			for {
				select {
				case <-stop:
					return
				case <-ticker.C:
					_, _ = s.refreshUserInfoWithActivity(false)
				}
			}
		}()
	})
}

// StopAutoRefresh terminates the background token refresh loop.
func (s *AuthService) StopAutoRefresh() {
	s.mu.Lock()
	stop := s.stopRefresh
	s.stopRefresh = nil
	s.mu.Unlock()
	if stop != nil {
		close(stop)
	}
}

// SetEntitlementManager wires the entitlement verifier/manager and applies any persisted license or access token.
func (s *AuthService) SetEntitlementManager(mgr *entitlement.Manager, onChange func()) {
	s.mu.Lock()
	s.entitlements = mgr
	s.onEntitlementChanged = onChange
	tok := s.session.LicenseToken
	s.mu.Unlock()
	s.syncEntitlements(tok)
}

func (s *AuthService) syncEntitlements(licenseToken string) {
	s.mu.Lock()
	mgr := s.entitlements
	cb := s.onEntitlementChanged
	s.mu.Unlock()
	if mgr != nil {
		if strings.TrimSpace(licenseToken) != "" {
			_ = mgr.ApplyLicenseToken(licenseToken)
		} else {
			mgr.ResetToFree()
		}
	}
	if cb != nil {
		cb()
	}
}

func (s *AuthService) redirectURI() string {
	return s.authOrigin + "/auth/apps/" + shiguangClientID + "/callback"
}

func (s *AuthService) stateLocked() AuthState {
	signingIn := s.pending != nil && s.now().Before(s.pending.expiresAt)
	if !signingIn && s.pending != nil {
		s.pending = nil
	}
	var userCopy *storage.AuthUser
	if s.session.User != nil {
		u := *s.session.User
		userCopy = &u
	}
	return AuthState{
		Authenticated: s.session.User != nil && s.session.AccessToken != "",
		SigningIn:     signingIn,
		User:          userCopy,
		Error:         s.lastError,
	}
}

func (s *AuthService) emitState(state AuthState) {
	if s.bus != nil {
		s.bus.Emit("auth:state", state)
	}
}

// GetState returns the current authentication state.
func (s *AuthService) GetState() AuthState {
	s.mu.Lock()
	state := s.stateLocked()
	s.mu.Unlock()
	return state
}

// StartLogin initiates a Shiguang OAuth 2.0 PKCE flow in the system browser.
func (s *AuthService) StartLogin() (AuthState, error) {
	return s.StartLoginWithTarget("shiguang")
}

// StartLoginWithTarget initiates a Shiguang OAuth 2.0 PKCE flow via a specific
// entry point ("shiguang", "github", "google", "register", or "forgot_password").
func (s *AuthService) StartLoginWithTarget(target string) (AuthState, error) {
	verifier, err := randomBase64URL(32)
	if err != nil {
		return s.GetState(), err
	}
	stateToken, err := randomBase64URL(32)
	if err != nil {
		return s.GetState(), err
	}

	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])

	q := url.Values{}
	q.Set("client_id", shiguangClientID)
	q.Set("response_type", "code")
	q.Set("redirect_uri", s.redirectURI())
	q.Set("scope", shiguangDefaultScope)
	q.Set("state", stateToken)
	q.Set("code_challenge_method", "S256")
	q.Set("code_challenge", challenge)

	oauthPath := "/oauth/authorize?" + q.Encode()
	launchURL := s.authOrigin + oauthPath
	switch strings.TrimSpace(strings.ToLower(target)) {
	case "github":
		launchURL = s.authOrigin + "/api/auth/federated/start?" + url.Values{"provider": {"github"}, "return_to": {oauthPath}}.Encode()
	case "google":
		launchURL = s.authOrigin + "/api/auth/federated/start?" + url.Values{"provider": {"google"}, "return_to": {oauthPath}}.Encode()
	case "register":
		launchURL = s.authOrigin + "/register?" + url.Values{"return_to": {oauthPath}}.Encode()
	case "forgot_password":
		launchURL = s.authOrigin + "/login-help?" + url.Values{"return_to": {oauthPath}}.Encode()
	}

	s.mu.Lock()
	s.pending = &pendingAuth{
		state:     stateToken,
		verifier:  verifier,
		expiresAt: s.now().Add(authLoginTimeout),
	}
	s.lastError = ""
	state := s.stateLocked()
	openFn := s.openURL
	s.mu.Unlock()

	s.emitState(state)

	if openFn == nil {
		err = errors.New("browser launcher unavailable")
	} else {
		err = openFn(launchURL)
	}
	if err != nil {
		s.mu.Lock()
		s.pending = nil
		s.lastError = fmt.Sprintf("无法打开浏览器: %v", err)
		state = s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return state, err
	}
	return state, nil
}

// LoginWithPassword authenticates directly using Shiguang email/username and password.
func (s *AuthService) LoginWithPassword(username, password string) (AuthState, error) {
	username = strings.TrimSpace(username)
	if username == "" || password == "" {
		err := errors.New("请输入邮箱/用户名和密码")
		s.mu.Lock()
		s.lastError = err.Error()
		state := s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return state, err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	form := url.Values{
		"client_id": {shiguangClientID},
		"username":  {username},
		"password":  {password},
		"scope":     {shiguangDefaultScope},
	}
	tokens, err := s.postTokenFormTo(ctx, "/oauth/login/password", form)
	if err != nil {
		msg := "登录失败，请稍后重试"
		switch err.Error() {
		case "invalid_grant":
			msg = "邮箱/用户名或密码错误"
		case "too_many_requests":
			msg = "登录尝试过于频繁，请稍后再试"
		case "access_denied":
			msg = "当前账号没有访问 Askable 的权限"
		}
		s.mu.Lock()
		s.lastError = msg
		state := s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return state, errors.New(msg)
	}

	user, lic, _ := s.resolveUserWithLicense(ctx, tokens.AccessToken)
	if tokens.LicenseToken != "" {
		lic = tokens.LicenseToken
	}
	sess := storage.AuthSession{
		AccessToken:  tokens.AccessToken,
		RefreshToken: tokens.RefreshToken,
		LicenseToken: lic,
		ExpiresAt:    s.now().Add(time.Duration(tokens.ExpiresIn) * time.Second).Unix(),
		User:         user,
	}
	s.persistMu.Lock()
	s.mu.Lock()
	s.pending = nil
	s.session = sess
	s.sessionEpoch++
	s.lastError = ""
	state := s.stateLocked()
	s.mu.Unlock()
	if s.store != nil {
		_ = s.store.SaveAuthSession(sess)
	}
	s.persistMu.Unlock()
	s.syncEntitlements(sess.LicenseToken)
	s.emitState(state)
	return state, nil
}

// OpenAuthPage opens a Shiguang account page (e.g. "register" or "forgot_password")
// in the system browser without entering an OAuth waiting state.
func (s *AuthService) OpenAuthPage(page string) error {
	targetURL := s.authOrigin + "/register"
	if strings.TrimSpace(strings.ToLower(page)) == "forgot_password" {
		targetURL = s.authOrigin + "/login-help"
	}
	s.mu.Lock()
	openFn := s.openURL
	s.mu.Unlock()
	if openFn == nil {
		return errors.New("browser launcher unavailable")
	}
	return openFn(targetURL)
}

// CancelLogin aborts an in-progress browser login.
func (s *AuthService) CancelLogin() AuthState {
	s.mu.Lock()
	s.pending = nil
	s.lastError = ""
	state := s.stateLocked()
	s.mu.Unlock()
	s.emitState(state)
	return state
}

// HandleCallbackURL processes an askable://oauth/callback?code=...&state=... deep link.
func (s *AuthService) HandleCallbackURL(rawURL string) bool {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return false
	}
	if parsed.Scheme != shiguangAppScheme || parsed.Host != shiguangAppHost || parsed.Path != shiguangAppPath || parsed.User != nil {
		return false
	}
	q := parsed.Query()
	suppliedState := q.Get("state")
	errCode := q.Get("error")
	code := q.Get("code")

	s.mu.Lock()
	pending := s.pending
	if pending == nil || s.now().After(pending.expiresAt) {
		s.pending = nil
		s.mu.Unlock()
		return false
	}
	if len(suppliedState) == 0 || subtle.ConstantTimeCompare([]byte(suppliedState), []byte(pending.state)) != 1 {
		s.mu.Unlock()
		return false
	}
	s.pending = nil
	focusFn := s.onFocusWindow
	s.mu.Unlock()

	if focusFn != nil {
		focusFn()
	}

	if errCode != "" {
		msg := "授权已取消"
		if errCode != "access_denied" {
			msg = fmt.Sprintf("登录失败: %s", errCode)
		}
		s.mu.Lock()
		s.lastError = msg
		state := s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return true
	}

	if code == "" {
		s.mu.Lock()
		s.lastError = "未收到授权码，请重试"
		state := s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return true
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	tokens, err := s.exchangeCode(ctx, code, pending.verifier)
	if err != nil {
		s.mu.Lock()
		s.lastError = fmt.Sprintf("登录交换令牌失败: %v", err)
		state := s.stateLocked()
		s.mu.Unlock()
		s.emitState(state)
		return true
	}

	user, lic, _ := s.resolveUserWithLicense(ctx, tokens.AccessToken)
	if tokens.LicenseToken != "" {
		lic = tokens.LicenseToken
	}
	sess := storage.AuthSession{
		AccessToken:  tokens.AccessToken,
		RefreshToken: tokens.RefreshToken,
		LicenseToken: lic,
		ExpiresAt:    s.now().Add(time.Duration(tokens.ExpiresIn) * time.Second).Unix(),
		User:         user,
	}
	s.persistMu.Lock()
	s.mu.Lock()
	s.session = sess
	s.sessionEpoch++
	s.lastError = ""
	state := s.stateLocked()
	s.mu.Unlock()
	if s.store != nil {
		_ = s.store.SaveAuthSession(sess)
	}
	s.persistMu.Unlock()
	s.syncEntitlements(sess.LicenseToken)
	s.emitState(state)
	return true
}

// RefreshUserInfo refreshes the access token if needed and reloads the user's profile.
func (s *AuthService) RefreshUserInfo() (AuthState, error) {
	return s.refreshUserInfoWithActivity(true)
}

func (s *AuthService) refreshUserInfoWithActivity(userActivity bool) (AuthState, error) {
	// Serialize refreshes in-process and across Askable processes (GUI + --mcp)
	// so single-use rotating refresh tokens are never reused concurrently.
	s.refreshMu.Lock()
	defer s.refreshMu.Unlock()

	var (
		outState       AuthState
		outErr         error
		shouldSyncLic  bool
		syncLicToken   string
		shouldEmit     bool
	)

	run := func() error {
		s.mu.Lock()
		sess := s.session
		epoch := s.sessionEpoch
		prevLic := sess.LicenseToken
		prevRefresh := sess.RefreshToken
		prevAccess := sess.AccessToken
		s.mu.Unlock()

		adoptedFromDisk := false
		if s.store != nil {
			if disk, err := s.store.LoadAuthSession(); err == nil && (disk.AccessToken != "" || disk.RefreshToken != "") {
				newer := disk.ExpiresAt > sess.ExpiresAt ||
					(disk.ExpiresAt == sess.ExpiresAt && (disk.RefreshToken != sess.RefreshToken || disk.AccessToken != sess.AccessToken)) ||
					(sess.RefreshToken == "" && disk.RefreshToken != "")
				if newer {
					if disk.User == nil && sess.User != nil {
						disk.User = sess.User
					}
					sess = disk
					adoptedFromDisk = true
					if disk.LicenseToken != "" && disk.LicenseToken != prevLic {
						shouldSyncLic = true
					}
				}
			}
		}

		if sess.AccessToken == "" && sess.RefreshToken == "" {
			outState = s.GetState()
			outErr = errors.New("not authenticated")
			return outErr
		}

		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()

		refreshOnce := func() error {
			tokens, err := s.refreshTokens(ctx, sess.RefreshToken, userActivity)
			if err != nil {
				if strings.Contains(err.Error(), "invalid_grant") {
					// Re-check disk before wiping in case another process rotated just before our call.
					if s.store != nil {
						if disk, loadErr := s.store.LoadAuthSession(); loadErr == nil && disk.RefreshToken != "" && disk.RefreshToken != sess.RefreshToken {
							if disk.User == nil && sess.User != nil {
								disk.User = sess.User
							}
							sess = disk
							adoptedFromDisk = true
							return nil
						}
					}
					s.mu.Lock()
					stale := s.sessionEpoch != epoch
					s.mu.Unlock()
					if !stale {
						_ = s.clearSession()
					}
				}
				return err
			}
			sess.AccessToken = tokens.AccessToken
			if tokens.RefreshToken != "" {
				sess.RefreshToken = tokens.RefreshToken
			}
			if tokens.LicenseToken != "" {
				sess.LicenseToken = tokens.LicenseToken
			}
			sess.ExpiresAt = s.now().Add(time.Duration(tokens.ExpiresIn) * time.Second).Unix()
			return nil
		}

		tokensRefreshed := false
		if sess.RefreshToken != "" && (sess.AccessToken == "" || s.now().Unix()+60 >= sess.ExpiresAt) {
			if err := refreshOnce(); err != nil {
				outState = s.GetState()
				outErr = err
				return err
			}
			tokensRefreshed = true
		}

		user, lic, userInfoErr := s.resolveUserWithLicense(ctx, sess.AccessToken)
		if errors.Is(userInfoErr, errUserInfoUnauthorized) {
			if !tokensRefreshed && sess.RefreshToken != "" {
				if err := refreshOnce(); err != nil {
					outState = s.GetState()
					outErr = err
					return err
				}
				tokensRefreshed = true
				user, lic, userInfoErr = s.resolveUserWithLicense(ctx, sess.AccessToken)
			}
			if errors.Is(userInfoErr, errUserInfoUnauthorized) {
				s.mu.Lock()
				stale := s.sessionEpoch != epoch
				s.mu.Unlock()
				if !stale {
					_ = s.clearSession()
				}
				outState = s.GetState()
				outErr = userInfoErr
				return userInfoErr
			}
		}

		userUpdated := false
		if userInfoErr == nil && user != nil {
			sess.User = user
			userUpdated = true
		} else if sess.User == nil && user != nil {
			// Never overwrite an existing cached profile with an incomplete JWT fallback.
			sess.User = user
			userUpdated = true
		}
		licUpdated := false
		if lic != "" {
			sess.LicenseToken = lic
			licUpdated = lic != prevLic
		}

		if !adoptedFromDisk && !tokensRefreshed && !userUpdated && !licUpdated && sess.AccessToken == prevAccess && sess.RefreshToken == prevRefresh {
			outState = s.GetState()
			outErr = userInfoErr
			return userInfoErr
		}

		s.persistMu.Lock()
		s.mu.Lock()
		if s.sessionEpoch != epoch {
			outState = s.stateLocked()
			s.mu.Unlock()
			s.persistMu.Unlock()
			return nil
		}
		s.session = sess
		s.lastError = ""
		outState = s.stateLocked()
		s.mu.Unlock()
		if s.store != nil && (tokensRefreshed || userUpdated || licUpdated) {
			_ = s.store.SaveAuthSession(sess)
		}
		s.persistMu.Unlock()

		if tokensRefreshed || licUpdated || shouldSyncLic {
			shouldSyncLic = true
			syncLicToken = sess.LicenseToken
		}
		shouldEmit = true
		outErr = userInfoErr
		return userInfoErr
	}

	if s.store != nil {
		if err := s.store.WithAuthRefreshLock(run); err != nil && outErr == nil {
			return s.GetState(), err
		}
	} else {
		_ = run()
	}

	if shouldSyncLic {
		s.syncEntitlements(syncLicToken)
	}
	if shouldEmit {
		s.emitState(outState)
	}
	return outState, outErr
}

// Logout revokes the refresh token (best-effort) and clears local credentials.
func (s *AuthService) Logout() error {
	s.mu.Lock()
	refreshToken := s.session.RefreshToken
	epoch := s.sessionEpoch
	s.mu.Unlock()

	if refreshToken != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		_ = s.revokeToken(ctx, refreshToken)
		cancel()
	}
	return s.clearSessionIfEpoch(epoch, true)
}

func (s *AuthService) clearSession() error {
	return s.clearSessionIfEpoch(0, false)
}

func (s *AuthService) clearSessionIfEpoch(expectedEpoch uint64, checkEpoch bool) error {
	var err error
	s.persistMu.Lock()
	s.mu.Lock()
	if checkEpoch && s.sessionEpoch != expectedEpoch {
		s.mu.Unlock()
		s.persistMu.Unlock()
		return nil
	}
	s.session = storage.AuthSession{}
	s.sessionEpoch++
	s.pending = nil
	s.lastError = ""
	state := s.stateLocked()
	s.mu.Unlock()
	if s.store != nil {
		err = s.store.ClearAuthSession()
	}
	s.persistMu.Unlock()
	s.syncEntitlements("")
	s.emitState(state)
	return err
}

func (s *AuthService) exchangeCode(ctx context.Context, code, verifier string) (tokenEndpointResponse, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"client_id":     {shiguangClientID},
		"code":          {code},
		"redirect_uri":  {s.redirectURI()},
		"code_verifier": {verifier},
	}
	return s.postTokenForm(ctx, form)
}

func (s *AuthService) refreshTokens(ctx context.Context, refreshToken string, userActivity bool) (tokenEndpointResponse, error) {
	form := url.Values{
		"grant_type":    {"refresh_token"},
		"client_id":     {shiguangClientID},
		"refresh_token": {refreshToken},
	}
	if userActivity {
		form.Set("user_activity", "true")
	}
	return s.postTokenForm(ctx, form)
}

func (s *AuthService) postTokenForm(ctx context.Context, form url.Values) (tokenEndpointResponse, error) {
	return s.postTokenFormTo(ctx, "/oauth/token", form)
}

func (s *AuthService) postTokenFormTo(ctx context.Context, endpointPath string, form url.Values) (tokenEndpointResponse, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.authOrigin+endpointPath, strings.NewReader(form.Encode()))
	if err != nil {
		return tokenEndpointResponse{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return tokenEndpointResponse{}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return tokenEndpointResponse{}, err
	}
	var payload tokenEndpointResponse
	_ = json.Unmarshal(body, &payload)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if payload.Error != "" {
			return tokenEndpointResponse{}, errors.New(payload.Error)
		}
		return tokenEndpointResponse{}, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	if payload.AccessToken == "" {
		return tokenEndpointResponse{}, errors.New("missing access_token")
	}
	return payload, nil
}

func (s *AuthService) revokeToken(ctx context.Context, token string) error {
	form := url.Values{
		"token":     {token},
		"client_id": {shiguangClientID},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.authOrigin+"/oauth/revoke", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	return nil
}

func (s *AuthService) resolveUserWithLicense(ctx context.Context, accessToken string) (*storage.AuthUser, string, error) {
	user := decodeJWTPayloadUser(accessToken)
	// Strip unverified roles/entitlements unless the JWT signature is verified by entitlement.Verifier.
	if user != nil {
		user.Roles = nil
		user.Entitlements = nil
		s.mu.Lock()
		mgr := s.entitlements
		s.mu.Unlock()
		if mgr != nil {
			if claims, err := mgr.Verifier().Verify(accessToken); err == nil {
				user.Roles = claims.Roles
				user.Entitlements = claims.Entitlements
			}
		}
	}
	info, err := s.fetchUserInfo(ctx, accessToken)
	if err == nil && info.Subject != "" {
		lic := info.LicenseToken
		if lic == "" {
			if fetched, err := s.fetchDesktopLicense(ctx, accessToken); err == nil && fetched != "" {
				lic = fetched
			}
		}
		// Never trust unverified /oauth/userinfo JSON for Roles or Entitlements.
		return mergeAuthUser(user, &storage.AuthUser{
			Subject:           info.Subject,
			Name:              info.Name,
			Email:             info.Email,
			PreferredUsername: info.PreferredUsername,
			Picture:           info.Picture,
			OrganizationID:    info.OrganizationID,
		}), lic, nil
	}
	if err == nil && info.Subject == "" {
		err = errors.New("userinfo missing subject")
	}
	if errors.Is(err, errUserInfoUnauthorized) {
		return user, "", err
	}
	if fetched, licErr := s.fetchDesktopLicense(ctx, accessToken); licErr == nil && fetched != "" {
		return user, fetched, err
	}
	return user, "", err
}

func (s *AuthService) fetchDesktopLicense(ctx context.Context, accessToken string) (string, error) {
	if s.billingOrigin == "" || strings.TrimSpace(accessToken) == "" {
		return "", nil
	}
	hostName, _ := os.Hostname()
	payload, _ := json.Marshal(map[string]string{
		"productId":  "askable",
		"deviceId":   entitlement.DeviceID(),
		"deviceName": hostName,
		"platform":   runtime.GOOS,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.billingOrigin+"/v1/entitlements/license", bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("billing license HTTP %d", resp.StatusCode)
	}
	var res struct {
		LicenseToken string `json:"licenseToken"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&res); err != nil {
		return "", err
	}
	return res.LicenseToken, nil
}

func (s *AuthService) resolveUser(ctx context.Context, accessToken string) *storage.AuthUser {
	user, _, _ := s.resolveUserWithLicense(ctx, accessToken)
	return user
}

func mergeAuthUser(base, next *storage.AuthUser) *storage.AuthUser {
	if base == nil {
		return next
	}
	if next == nil {
		return base
	}
	out := *base
	if next.Subject != "" {
		out.Subject = next.Subject
	}
	if next.Name != "" {
		out.Name = next.Name
	}
	if next.Email != "" {
		out.Email = next.Email
	}
	if next.PreferredUsername != "" {
		out.PreferredUsername = next.PreferredUsername
	}
	if next.Picture != "" {
		out.Picture = next.Picture
	}
	if next.OrganizationID != "" {
		out.OrganizationID = next.OrganizationID
	}
	if len(next.Roles) > 0 {
		out.Roles = next.Roles
	}
	if len(next.Entitlements) > 0 {
		out.Entitlements = next.Entitlements
	}
	return &out
}

func (s *AuthService) fetchUserInfo(ctx context.Context, accessToken string) (userInfoPayload, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.authOrigin+"/oauth/userinfo", nil)
	if err != nil {
		return userInfoPayload{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return userInfoPayload{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized {
		return userInfoPayload{}, errUserInfoUnauthorized
	}
	if resp.StatusCode != http.StatusOK {
		return userInfoPayload{}, fmt.Errorf("userinfo HTTP %d", resp.StatusCode)
	}
	var payload userInfoPayload
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&payload); err != nil {
		return userInfoPayload{}, err
	}
	return payload, nil
}

func decodeJWTPayloadUser(token string) *storage.AuthUser {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil
	}
	var claims userInfoPayload
	if err := json.Unmarshal(raw, &claims); err != nil || claims.Subject == "" {
		return nil
	}
	return &storage.AuthUser{
		Subject:           claims.Subject,
		Name:              claims.Name,
		Email:             claims.Email,
		PreferredUsername: claims.PreferredUsername,
		Picture:           claims.Picture,
		OrganizationID:    claims.OrganizationID,
		Roles:             claims.Roles,
		Entitlements:      claims.Entitlements,
	}
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}

func randomBase64URL(size int) (string, error) {
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
