package service

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/askable/askable/engine/model"
)

func TestDeviceSetupAndCollabAuth(t *testing.T) {
	prefs := model.DefaultPrefs()
	prefs.LocalhostOnly = false
	prefs.DeviceCollab = true
	prefs.DeviceToken = "secret-device-token"
	svc := NewDeviceService(nil, nil, &prefs, nil, nil)

	setup := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://192.168.1.8:9000/askable/setup", nil)
	req.Host = "192.168.1.8:9000"
	if !svc.HandleDirect(setup, req) {
		t.Fatal("setup route was not handled")
	}
	body := setup.Body.String()
	if setup.Code != http.StatusOK || !strings.Contains(body, "/ca.crt") || strings.Contains(body, prefs.DeviceToken) {
		t.Fatalf("setup page status=%d body=%s", setup.Code, body)
	}

	denied := httptest.NewRecorder()
	bad := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:9000/askable/collab/info", nil)
	bad.RemoteAddr = "192.168.1.20:1234"
	if !svc.HandleDirect(denied, bad) || denied.Code != http.StatusUnauthorized {
		t.Fatalf("missing token status=%d", denied.Code)
	}

	ok := httptest.NewRecorder()
	good := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:9000/askable/collab/info", nil)
	good.RemoteAddr = "192.168.1.20:1234"
	good.Header.Set(deviceTokenHeader, prefs.DeviceToken)
	if !svc.HandleDirect(ok, good) || ok.Code != http.StatusOK {
		t.Fatalf("valid token status=%d body=%s", ok.Code, ok.Body.String())
	}
	if strings.Contains(ok.Body.String(), "capture") {
		t.Fatalf("collab info leaked capture data: %s", ok.Body.String())
	}

	prefs.DeviceCollab = false
	off := httptest.NewRecorder()
	if !svc.HandleDirect(off, good) || off.Code != http.StatusForbidden {
		t.Fatalf("disabled collab status=%d", off.Code)
	}
}

func TestDeviceCollabRequiresTokenOnEnable(t *testing.T) {
	prefs := model.DefaultPrefs()
	prefs.LocalhostOnly = false
	svc := NewDeviceService(nil, nil, &prefs, nil, nil)
	saved, err := svc.SetCollab(true)
	if err != nil {
		t.Fatal(err)
	}
	if !saved.DeviceCollab || strings.TrimSpace(saved.DeviceToken) == "" || saved.DeviceToken == "askable_device_token" {
		t.Fatalf("collab prefs = %+v", saved)
	}
}
