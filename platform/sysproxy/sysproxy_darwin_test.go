//go:build darwin

package sysproxy

import (
	"reflect"
	"testing"
)

func TestMergeBypassDomains(t *testing.T) {
	got := mergeBypassDomains([]string{"localhost", "corp.internal", "10.0.0.0/8", "LOCALHOST"})
	want := []string{"127.0.0.1", "localhost", "::1", "*.local", "169.254/16", "corp.internal", "10.0.0.0/8"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("mergeBypassDomains = %v, want %v", got, want)
	}
}

func TestHasAllDefaultBypassDomains(t *testing.T) {
	if hasAllDefaultBypassDomains([]string{"127.0.0.1", "localhost"}) {
		t.Fatalf("expected missing default bypass domains to return false")
	}
	if !hasAllDefaultBypassDomains([]string{"corp.internal", "127.0.0.1", "LOCALHOST", "::1", "*.local", "169.254/16"}) {
		t.Fatalf("expected complete bypass domains to return true")
	}
}

func TestParseNetworksetupProxyFields(t *testing.T) {
	sampleOn := "Enabled: Yes\nServer: 127.0.0.1\nPort: 9000\nAuthenticated Proxy Enabled: 0\n"
	enabled, server, port, parsed := parseNetworksetupProxyFields(sampleOn)
	if !parsed || !enabled || server != "127.0.0.1" || port != "9000" {
		t.Fatalf("unexpected parsed on fields: parsed=%v enabled=%v server=%q port=%q", parsed, enabled, server, port)
	}
	sampleOff := "Enabled: No\nServer: 127.0.0.1\nPort: 9000\n"
	enabled, _, _, parsed = parseNetworksetupProxyFields(sampleOff)
	if !parsed || enabled {
		t.Fatalf("expected disabled proxy to parse cleanly, got parsed=%v enabled=%v", parsed, enabled)
	}
}
