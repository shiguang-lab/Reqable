package service

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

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
