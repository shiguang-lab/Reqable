package proxy

import "testing"

func TestSplitHostPortDefault(t *testing.T) {
	tests := []struct {
		hostport string
		scheme   string
		wantHost string
		wantPort string
	}{
		{hostport: "plasmic-studio.shiguanglab.com", scheme: "wss", wantHost: "plasmic-studio.shiguanglab.com", wantPort: "443"},
		{hostport: "plasmic-studio.shiguanglab.com", scheme: "WSS", wantHost: "plasmic-studio.shiguanglab.com", wantPort: "443"},
		{hostport: "example.com", scheme: "https", wantHost: "example.com", wantPort: "443"},
		{hostport: "example.com", scheme: "ws", wantHost: "example.com", wantPort: "80"},
		{hostport: "example.com", scheme: "http", wantHost: "example.com", wantPort: "80"},
		{hostport: "example.com:8443", scheme: "wss", wantHost: "example.com", wantPort: "8443"},
	}
	for _, tc := range tests {
		gotHost, gotPort := splitHostPortDefault(tc.hostport, tc.scheme)
		if gotHost != tc.wantHost || gotPort != tc.wantPort {
			t.Fatalf("splitHostPortDefault(%q, %q) = (%q, %q), want (%q, %q)",
				tc.hostport, tc.scheme, gotHost, gotPort, tc.wantHost, tc.wantPort)
		}
	}
}
