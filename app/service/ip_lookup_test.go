package service

import "testing"

func TestExtractLookupHost(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"198.18.0.99:443", "198.18.0.99"},
		{"[2001:db8::1]:443", "2001:db8::1"},
		{"https://api.example.com:8443/path", "api.example.com"},
		{"139.226.158.56", "139.226.158.56"},
		{"", ""},
	}
	for _, tc := range cases {
		if got := extractLookupHost(tc.in); got != tc.want {
			t.Fatalf("extractLookupHost(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestLookupIPReservedAndEmpty(t *testing.T) {
	svc := NewToolboxService()

	empty := svc.LookupIP("   ")
	if empty.Found {
		t.Fatalf("expected empty query not found: %+v", empty)
	}

	fake := svc.LookupIP("198.18.0.99:443")
	if fake.Found || fake.IP != "198.18.0.99" {
		t.Fatalf("expected RFC2544/fake IP not found with normalized IP, got %+v", fake)
	}

	local := svc.LookupIP("127.0.0.1")
	if local.Found || local.IP != "127.0.0.1" {
		t.Fatalf("expected loopback IP not found, got %+v", local)
	}
}
