package storage

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

// AuthUser holds the authenticated Shiguang user's profile.
type AuthUser struct {
	Subject           string   `json:"subject"`
	Name              string   `json:"name,omitempty"`
	Email             string   `json:"email,omitempty"`
	PreferredUsername string   `json:"preferredUsername,omitempty"`
	Picture           string   `json:"picture,omitempty"`
	OrganizationID    string   `json:"organizationId,omitempty"`
	Roles             []string `json:"roles,omitempty"`
	Entitlements      []string `json:"entitlements,omitempty"`
}

// AuthSession persists OAuth tokens and user profile in ~/.askable/auth.json.
type AuthSession struct {
	AccessToken  string    `json:"accessToken,omitempty"`
	RefreshToken string    `json:"refreshToken,omitempty"`
	LicenseToken string    `json:"licenseToken,omitempty"`
	ExpiresAt    int64     `json:"expiresAt,omitempty"`
	User         *AuthUser `json:"user,omitempty"`
}

// LoadAuthSession reads the persisted auth session from disk.
func (s *Store) LoadAuthSession() (AuthSession, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var sess AuthSession
	path := filepath.Join(s.dataDir, "auth.json")
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return sess, nil
		}
		return sess, err
	}
	if err := json.Unmarshal(data, &sess); err != nil {
		return AuthSession{}, err
	}
	if rt, lt, ok := loadAuthSecretsFromKeychain(s.dataDir); ok {
		if sess.RefreshToken == "" {
			sess.RefreshToken = rt
		}
		if sess.LicenseToken == "" {
			sess.LicenseToken = lt
		}
	}
	return sess, nil
}

// SaveAuthSession atomically writes the auth session with 0600 permissions.
// On macOS, RefreshToken and LicenseToken are stored in the system Keychain rather than plaintext auth.json.
func (s *Store) SaveAuthSession(sess AuthSession) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	diskSess := sess
	if saveAuthSecretsToKeychain(s.dataDir, sess.RefreshToken, sess.LicenseToken) {
		diskSess.RefreshToken = ""
		diskSess.LicenseToken = ""
	}

	path := filepath.Join(s.dataDir, "auth.json")
	data, err := json.MarshalIndent(diskSess, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if err := os.Chmod(tmp, 0o600); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

// ClearAuthSession removes the persisted auth session file.
func (s *Store) ClearAuthSession() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	clearAuthSecretsFromKeychain(s.dataDir)
	path := filepath.Join(s.dataDir, "auth.json")
	err := os.Remove(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
