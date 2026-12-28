package service

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/askable/askable/storage"
)

func TestAuthServicePKCEFlowAndUserInfo(t *testing.T) {
	var seenChallenge, seenVerifier, seenRefreshRevoked string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/token":
			if err := r.ParseForm(); err != nil {
				t.Fatalf("parse form: %v", err)
			}
			if r.PostForm.Get("grant_type") != "authorization_code" {
				t.Fatalf("grant_type = %q", r.PostForm.Get("grant_type"))
			}
			if r.PostForm.Get("client_id") != "askable" {
				t.Fatalf("client_id = %q", r.PostForm.Get("client_id"))
			}
			seenVerifier = r.PostForm.Get("code_verifier")
			sum := sha256.Sum256([]byte(seenVerifier))
			if got := base64.RawURLEncoding.EncodeToString(sum[:]); got != seenChallenge {
				t.Fatalf("PKCE challenge mismatch: got %q, want %q", got, seenChallenge)
			}

			header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"at+jwt"}`))
			payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"user-123","name":"Fallback Name"}`))
			jwt := header + "." + payload + ".sig"

			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  jwt,
				"token_type":    "Bearer",
				"expires_in":    900,
				"refresh_token": "refresh-xyz",
				"scope":         "profile offline_access",
			})
		case "/oauth/userinfo":
			if got := r.Header.Get("Authorization"); !strings.HasPrefix(got, "Bearer ") {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":                "user-123",
				"name":               "Yan Xianliang",
				"email":              "yan@shiguanglab.com",
				"preferred_username": "yanxianliang",
				"picture":            "https://static.shiguanglab.com/avatars/u1.png",
			})
		case "/oauth/revoke":
			_ = r.ParseForm()
			seenRefreshRevoked = r.PostForm.Get("token")
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}

	var openedURL string
	focused := false
	svc := NewAuthService(store, nil, func(u string) error {
		openedURL = u
		return nil
	})
	svc.authOrigin = srv.URL
	svc.SetOnFocusWindow(func() { focused = true })

	state, err := svc.StartLogin()
	if err != nil {
		t.Fatalf("StartLogin: %v", err)
	}
	if !state.SigningIn {
		t.Fatal("expected SigningIn=true")
	}

	parsedAuth, err := url.Parse(openedURL)
	if err != nil {
		t.Fatalf("parse openedURL: %v", err)
	}
	q := parsedAuth.Query()
	if q.Get("client_id") != "askable" {
		t.Fatalf("client_id = %q", q.Get("client_id"))
	}
	if q.Get("redirect_uri") != srv.URL+"/auth/apps/askable/callback" {
		t.Fatalf("redirect_uri = %q", q.Get("redirect_uri"))
	}
	if q.Get("scope") != "profile offline_access" {
		t.Fatalf("scope = %q", q.Get("scope"))
	}
	seenChallenge = q.Get("code_challenge")
	suppliedState := q.Get("state")

	// Reject wrong state or wrong scheme
	if svc.HandleCallbackURL("askable://oauth/callback?code=abc&state=wrong") {
		t.Fatal("expected wrong state to be rejected")
	}
	if svc.HandleCallbackURL("https://oauth/callback?code=abc&state=" + suppliedState) {
		t.Fatal("expected non-askable scheme to be rejected")
	}

	// Accept valid callback
	if !svc.HandleCallbackURL("askable://oauth/callback?code=code-123&state=" + suppliedState) {
		t.Fatal("expected valid callback to be accepted")
	}
	if !focused {
		t.Fatal("expected window focus callback to be invoked")
	}

	got := svc.GetState()
	if !got.Authenticated || got.SigningIn {
		t.Fatalf("unexpected auth state: %+v", got)
	}
	if got.User == nil || got.User.Subject != "user-123" || got.User.Email != "yan@shiguanglab.com" || got.User.Picture == "" {
		t.Fatalf("unexpected user profile: %+v", got.User)
	}

	// Reload from disk in a fresh service instance
	reloaded := NewAuthService(store, nil, nil)
	reloadedState := reloaded.GetState()
	if !reloadedState.Authenticated || reloadedState.User == nil || reloadedState.User.Name != "Yan Xianliang" {
		t.Fatalf("expected persisted session on reload, got %+v", reloadedState)
	}

	if err := svc.Logout(); err != nil {
		t.Fatalf("Logout: %v", err)
	}
	if seenRefreshRevoked != "refresh-xyz" {
		t.Fatalf("revoked token = %q, want refresh-xyz", seenRefreshRevoked)
	}
	if svc.GetState().Authenticated {
		t.Fatal("expected Authenticated=false after logout")
	}

	for target, wantPath := range map[string]string{
		"github":          "/api/auth/federated/start",
		"google":          "/api/auth/federated/start",
		"register":        "/register",
		"forgot_password": "/login-help",
	} {
		if _, err := svc.StartLoginWithTarget(target); err != nil {
			t.Fatalf("StartLoginWithTarget(%q): %v", target, err)
		}
		u, err := url.Parse(openedURL)
		if err != nil {
			t.Fatalf("parse %q URL: %v", target, err)
		}
		if u.Path != wantPath {
			t.Fatalf("target %q path = %q, want %q", target, u.Path, wantPath)
		}
		if !strings.HasPrefix(u.Query().Get("return_to"), "/oauth/authorize?") {
			t.Fatalf("target %q missing return_to=/oauth/authorize?..., got %q", target, u.Query().Get("return_to"))
		}
	}
}

func makeTestJWT(payloadJSON string) string {
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"at+jwt"}`))
	payload := base64.RawURLEncoding.EncodeToString([]byte(payloadJSON))
	return header + "." + payload + ".sig"
}

func TestRefreshUserInfoPreservesProfileOnTransientFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/oauth/userinfo" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	sess := storage.AuthSession{
		AccessToken:  makeTestJWT(`{"sub":"user-123","name":"Bare Name"}`),
		RefreshToken: "refresh-1",
		ExpiresAt:    time.Now().Add(10 * time.Minute).Unix(),
		User: &storage.AuthUser{
			Subject:           "user-123",
			Name:              "Yan Xianliang",
			Email:             "yan@shiguanglab.com",
			PreferredUsername: "yanxianliang",
			Picture:           "https://static.shiguanglab.com/avatars/u1.png",
		},
	}
	if err := store.SaveAuthSession(sess); err != nil {
		t.Fatalf("SaveAuthSession: %v", err)
	}
	t.Cleanup(func() { _ = store.ClearAuthSession() })

	svc := NewAuthService(store, nil, nil)
	svc.authOrigin = srv.URL
	if _, err := svc.RefreshUserInfo(); err == nil {
		t.Fatal("expected transient userinfo error")
	}
	got := svc.GetState()
	if !got.Authenticated || got.User == nil {
		t.Fatalf("expected session to remain authenticated, got %+v", got)
	}
	if got.User.Picture != "https://static.shiguanglab.com/avatars/u1.png" || got.User.Email != "yan@shiguanglab.com" {
		t.Fatalf("expected cached profile to be preserved, got %+v", got.User)
	}
	onDisk, err := store.LoadAuthSession()
	if err != nil {
		t.Fatalf("LoadAuthSession: %v", err)
	}
	if onDisk.User == nil || onDisk.User.Picture != "https://static.shiguanglab.com/avatars/u1.png" {
		t.Fatalf("expected persisted profile to remain intact, got %+v", onDisk.User)
	}
}

func TestRefreshUserInfoClearsExpiredSessionWithoutRefreshToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/oauth/userinfo" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	sess := storage.AuthSession{
		AccessToken: makeTestJWT(`{"sub":"user-123","name":"yanxianliang"}`),
		ExpiresAt:   time.Now().Add(-time.Hour).Unix(),
		User: &storage.AuthUser{
			Subject: "user-123",
			Name:    "yanxianliang",
			Picture: "https://static.shiguanglab.com/avatars/u1.png",
		},
	}
	if err := store.SaveAuthSession(sess); err != nil {
		t.Fatalf("SaveAuthSession: %v", err)
	}
	t.Cleanup(func() { _ = store.ClearAuthSession() })

	svc := NewAuthService(store, nil, nil)
	svc.authOrigin = srv.URL
	if _, err := svc.RefreshUserInfo(); err == nil {
		t.Fatal("expected unauthorized error")
	}
	if svc.GetState().Authenticated {
		t.Fatal("expected dead session without refresh token to be cleared")
	}
}

func TestRefreshUserInfoRetriesRefreshOn401AndSerializesConcurrentRefreshes(t *testing.T) {
	var refreshCalls atomic.Int32
	var userinfoCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/userinfo":
			userinfoCalls.Add(1)
			if r.Header.Get("Authorization") != "Bearer "+makeTestJWT(`{"sub":"user-123","name":"Fresh"}`) {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":     "user-123",
				"name":    "Yan Xianliang",
				"picture": "https://static.shiguanglab.com/avatars/fresh.png",
			})
		case "/oauth/token":
			time.Sleep(40 * time.Millisecond)
			n := refreshCalls.Add(1)
			if err := r.ParseForm(); err != nil {
				t.Fatalf("parse form: %v", err)
			}
			if n > 1 || r.PostForm.Get("refresh_token") != "refresh-old" {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid_grant"})
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  makeTestJWT(`{"sub":"user-123","name":"Fresh"}`),
				"token_type":    "Bearer",
				"expires_in":    900,
				"refresh_token": "refresh-new",
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	sess := storage.AuthSession{
		AccessToken:  makeTestJWT(`{"sub":"user-123","name":"Stale"}`),
		RefreshToken: "refresh-old",
		ExpiresAt:    time.Now().Add(10 * time.Minute).Unix(),
		User: &storage.AuthUser{
			Subject: "user-123",
			Name:    "Stale",
		},
	}
	if err := store.SaveAuthSession(sess); err != nil {
		t.Fatalf("SaveAuthSession: %v", err)
	}
	t.Cleanup(func() { _ = store.ClearAuthSession() })

	svc := NewAuthService(store, nil, nil)
	svc.authOrigin = srv.URL

	var wg sync.WaitGroup
	errs := make(chan error, 3)
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := svc.RefreshUserInfo()
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("unexpected concurrent refresh error: %v", err)
		}
	}

	if got := refreshCalls.Load(); got != 1 {
		t.Fatalf("refreshCalls = %d, want 1", got)
	}
	state := svc.GetState()
	if !state.Authenticated || state.User == nil || state.User.Picture != "https://static.shiguanglab.com/avatars/fresh.png" {
		t.Fatalf("expected refreshed avatar in state, got %+v", state)
	}
	onDisk, err := store.LoadAuthSession()
	if err != nil {
		t.Fatalf("LoadAuthSession: %v", err)
	}
	if onDisk.RefreshToken != "refresh-new" {
		t.Fatalf("expected rotated refresh token persisted, got %q", onDisk.RefreshToken)
	}
}

func TestRefreshUserInfoDoesNotResurrectLoggedOutSession(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/oauth/userinfo" {
			close(started)
			<-release
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":     "user-123",
				"name":    "Yan Xianliang",
				"picture": "https://static.shiguanglab.com/avatars/u1.png",
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	sess := storage.AuthSession{
		AccessToken:  makeTestJWT(`{"sub":"user-123","name":"Yan"}`),
		RefreshToken: "refresh-1",
		ExpiresAt:    time.Now().Add(10 * time.Minute).Unix(),
		User:         &storage.AuthUser{Subject: "user-123", Name: "Yan"},
	}
	if err := store.SaveAuthSession(sess); err != nil {
		t.Fatalf("SaveAuthSession: %v", err)
	}
	t.Cleanup(func() { _ = store.ClearAuthSession() })

	svc := NewAuthService(store, nil, nil)
	svc.authOrigin = srv.URL

	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = svc.RefreshUserInfo()
	}()
	<-started
	if err := svc.Logout(); err != nil {
		t.Fatalf("Logout: %v", err)
	}
	close(release)
	<-done

	if svc.GetState().Authenticated {
		t.Fatal("expected session to stay logged out after in-flight refresh")
	}
	onDisk, err := store.LoadAuthSession()
	if err != nil {
		t.Fatalf("LoadAuthSession: %v", err)
	}
	if onDisk.AccessToken != "" || onDisk.User != nil {
		t.Fatalf("expected persisted session to stay cleared, got %+v", onDisk)
	}
}

func TestRefreshUserInfoReloadsRotatedSessionAcrossInstancesAndSendsUserActivity(t *testing.T) {
	var (
		mu             sync.Mutex
		refreshCount   int
		usedTokens     []string
		userActivities []string
		validRefresh   = "refresh-1"
	)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/token":
			_ = r.ParseForm()
			tok := r.PostForm.Get("refresh_token")
			act := r.PostForm.Get("user_activity")
			mu.Lock()
			refreshCount++
			usedTokens = append(usedTokens, tok)
			userActivities = append(userActivities, act)
			if tok != validRefresh {
				mu.Unlock()
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid_grant"})
				return
			}
			validRefresh = "refresh-2"
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  makeTestJWT(`{"sub":"user-123","name":"Yan"}`),
				"refresh_token": "refresh-2",
				"expires_in":    900,
			})
		case "/oauth/userinfo":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"sub":  "user-123",
				"name": "Yan",
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	store, err := storage.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	sess := storage.AuthSession{
		AccessToken:  makeTestJWT(`{"sub":"user-123","name":"Yan"}`),
		RefreshToken: "refresh-1",
		ExpiresAt:    time.Now().Add(-5 * time.Minute).Unix(),
		User:         &storage.AuthUser{Subject: "user-123", Name: "Yan"},
	}
	if err := store.SaveAuthSession(sess); err != nil {
		t.Fatalf("SaveAuthSession: %v", err)
	}
	t.Cleanup(func() { _ = store.ClearAuthSession() })

	// Simulate GUI and an --mcp process holding identical stale initial sessions.
	gui := NewAuthService(store, nil, nil)
	gui.authOrigin = srv.URL
	mcpSvc := NewAuthService(store, nil, nil)
	mcpSvc.authOrigin = srv.URL

	// GUI refreshes first (interactive -> user_activity=true), rotating refresh-1 -> refresh-2.
	if _, err := gui.RefreshUserInfo(); err != nil {
		t.Fatalf("gui.RefreshUserInfo: %v", err)
	}
	// Secondary instance refreshes next; it must reload refresh-2/fresh access_token from disk
	// instead of replaying stale refresh-1 and triggering invalid_grant family revocation.
	if _, err := mcpSvc.RefreshUserInfo(); err != nil {
		t.Fatalf("mcpSvc.RefreshUserInfo: %v", err)
	}
	if !gui.GetState().Authenticated || !mcpSvc.GetState().Authenticated {
		t.Fatalf("both instances must remain authenticated: gui=%v mcp=%v", gui.GetState().Authenticated, mcpSvc.GetState().Authenticated)
	}
	mu.Lock()
	defer mu.Unlock()
	if refreshCount != 1 {
		t.Fatalf("expected exactly 1 token rotation across instances, got %d (tokens=%v)", refreshCount, usedTokens)
	}
	if len(userActivities) != 1 || userActivities[0] != "true" {
		t.Fatalf("expected user_activity=true on interactive refresh, got %v", userActivities)
	}
}
