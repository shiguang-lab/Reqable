package rules

import (
	"os/exec"
	"strings"
	"testing"
)

func TestMinimalScriptEnvIncludesUserProfileDirs(t *testing.T) {
	t.Setenv("HOME", "/tmp/askable-test-home")
	t.Setenv("PYTHONPATH", "/tmp/should-not-leak")
	env := minimalScriptEnv()
	var hasHome, hasPythonPath bool
	for _, kv := range env {
		if kv == "HOME=/tmp/askable-test-home" {
			hasHome = true
		}
		if strings.HasPrefix(kv, "PYTHONPATH=") {
			hasPythonPath = true
		}
	}
	if !hasHome {
		t.Fatalf("expected HOME in minimalScriptEnv(), got %v", env)
	}
	if hasPythonPath {
		t.Fatalf("expected PYTHONPATH stripped from minimalScriptEnv(), got %v", env)
	}
}

func TestRunPythonAllowsUserSitePackagesAndIgnoresPythonPath(t *testing.T) {
	py := ResolvePythonExecutable()
	if _, err := exec.LookPath(py); err != nil {
		t.Skip("python not available")
	}
	// Confirm the script runner keeps ENABLE_USER_SITE=True (does not pass -s/-I)
	// while still isolating PYTHON* env vars via -E and minimalScriptEnv().
	t.Setenv("PYTHONPATH", "/tmp/askable-should-be-ignored")
	ctx := scriptContext{
		Stage:   "request",
		URL:     "https://example.com/test",
		Method:  "GET",
		Headers: map[string]string{},
		Queries: map[string]string{},
		Store:   map[string]any{},
	}
	code := `
import site, sys
def onRequest(context, request):
    context.store.set('user_site_enabled', str(site.ENABLE_USER_SITE))
    context.store.set('pythonpath_leaked', str('/tmp/askable-should-be-ignored' in sys.path))
    return request
`
	next, _, err := runPythonScript(code, ctx)
	if err != nil {
		t.Fatalf("runPythonScript failed: %v", err)
	}
	var userSite, leaked string
	for _, op := range next.StoreOps {
		if op.Key == "user_site_enabled" {
			userSite, _ = op.Value.(string)
		}
		if op.Key == "pythonpath_leaked" {
			leaked, _ = op.Value.(string)
		}
	}
	if userSite != "True" {
		t.Fatalf("expected site.ENABLE_USER_SITE=True inside script runner, got %q (ops=%+v)", userSite, next.StoreOps)
	}
	if leaked != "False" {
		t.Fatalf("expected PYTHONPATH ignored inside script runner, got %q (ops=%+v)", leaked, next.StoreOps)
	}
}
