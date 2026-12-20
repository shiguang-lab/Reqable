package service

import (
	"strings"
	"testing"
)

func TestParseDigestChallenge(t *testing.T) {
	ch, ok := parseDigestChallenge(`Digest realm="test", nonce="abc123", qop="auth,auth-int", algorithm=SHA-256, opaque="op"`)
	if !ok {
		t.Fatal("expected parse ok")
	}
	if ch.Realm != "test" || ch.Nonce != "abc123" || ch.QOP != "auth" || ch.Algorithm != "SHA-256" || ch.Opaque != "op" {
		t.Fatalf("unexpected challenge: %+v", ch)
	}
}

func TestBuildDigestAuthorization(t *testing.T) {
	ch := digestChallenge{
		Realm:     "testrealm@host.com",
		Nonce:     "dcd98b7102dd2f0e8b11d0f600bfb0c093",
		Opaque:    "5ccc069c403ebaf9f0171e9517f40e41",
		Algorithm: "MD5",
		QOP:       "auth",
	}
	auth := buildDigestAuthorization("Mufasa", "Circle Of Life", "GET", "/dir/index.html", nil, ch, 1, "0a4f113b")
	if !strings.Contains(auth, `username="Mufasa"`) {
		t.Fatalf("missing username: %s", auth)
	}
	if !strings.Contains(auth, `response="`) {
		t.Fatalf("missing response: %s", auth)
	}
	// RFC 2617 example response for these inputs.
	if !strings.Contains(auth, `response="6629fae49393a05397450978507c4ef1"`) {
		t.Fatalf("unexpected response digest: %s", auth)
	}
}
