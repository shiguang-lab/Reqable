//go:build !darwin && !linux && !windows

package storage

func saveAuthSecretsToKeychain(_, _, _ string) bool { return false }

func loadAuthSecretsFromKeychain(_ string) (string, string, bool) { return "", "", false }

func clearAuthSecretsFromKeychain(_ string) {}
