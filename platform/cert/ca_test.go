//go:build darwin

package cert

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestInstallToSystemAlreadyTrustedShortCircuits(t *testing.T) {
	mgr, err := NewManager(t.TempDir())
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	orig := runDarwinCommand
	t.Cleanup(func() { runDarwinCommand = orig })

	calls := 0
	runDarwinCommand = func(ctx context.Context, name string, args ...string) ([]byte, error) {
		calls++
		if name != "/usr/bin/security" || len(args) == 0 || args[0] != "verify-cert" {
			t.Fatalf("expected verify-cert only, got %s %v", name, args)
		}
		return []byte("...certificate verification successful."), nil
	}

	if err := mgr.InstallToSystem(); err != nil {
		t.Fatalf("InstallToSystem returned error: %v", err)
	}
	if calls != 1 {
		t.Fatalf("expected 1 verify call, got %d", calls)
	}
}

func TestInstallToSystemUsesOsascriptThenVerifies(t *testing.T) {
	mgr, err := NewManager(t.TempDir())
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	orig := runDarwinCommand
	t.Cleanup(func() { runDarwinCommand = orig })

	step := 0
	runDarwinCommand = func(ctx context.Context, name string, args ...string) ([]byte, error) {
		step++
		switch step {
		case 1:
			return []byte("not trusted"), errors.New("exit 1")
		case 2:
			if name != "/usr/bin/osascript" {
				t.Fatalf("expected osascript on step 2, got %s", name)
			}
			return nil, nil
		case 3:
			return []byte("...certificate verification successful."), nil
		default:
			t.Fatalf("unexpected call %d: %s %v", step, name, args)
			return nil, nil
		}
	}

	if err := mgr.InstallToSystem(); err != nil {
		t.Fatalf("InstallToSystem failed: %v", err)
	}
	if step != 3 {
		t.Fatalf("expected 3 steps, got %d", step)
	}
}

func TestInstallToSystemUserCanceledDoesNotHangOrFallback(t *testing.T) {
	mgr, err := NewManager(t.TempDir())
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	orig := runDarwinCommand
	t.Cleanup(func() { runDarwinCommand = orig })

	calls := 0
	runDarwinCommand = func(ctx context.Context, name string, args ...string) ([]byte, error) {
		calls++
		if calls == 1 {
			return []byte("not trusted"), errors.New("exit 1")
		}
		return []byte("execution error: User canceled. (-128)"), errors.New("exit 1")
	}

	err = mgr.InstallToSystem()
	if err == nil || !strings.Contains(err.Error(), "取消") {
		t.Fatalf("expected user-canceled error, got %v", err)
	}
	if calls != 2 {
		t.Fatalf("expected no fallback after cancel (2 calls), got %d", calls)
	}
}

func TestInstallToSystemTimeoutReturnsError(t *testing.T) {
	mgr, err := NewManager(t.TempDir())
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	orig := runDarwinCommand
	t.Cleanup(func() { runDarwinCommand = orig })

	runDarwinCommand = func(ctx context.Context, name string, args ...string) ([]byte, error) {
		if name == "/usr/bin/osascript" {
			return nil, context.DeadlineExceeded
		}
		return []byte("not trusted"), errors.New("exit 1")
	}

	// Simulate deadline exceeded in fallback as well; both bounded commands fail cleanly.
	err = mgr.InstallToSystem()
	if err == nil {
		t.Fatal("expected error when both authorization and fallback fail")
	}
}
