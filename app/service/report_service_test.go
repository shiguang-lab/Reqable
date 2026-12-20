package service

import (
	"net/http"
	"strings"
	"testing"
)

func TestReportServerStoresPostedReports(t *testing.T) {
	svc := NewReportService(nil)
	started, err := svc.Start(0)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Stop()
	if started.Addr == "" {
		t.Fatal("missing report addr")
	}
	resp, err := http.Post("http://"+started.Addr+"/report", "application/json", strings.NewReader(`{"title":"checkout"}`))
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	reports := svc.ListReports()
	if len(reports) != 1 {
		t.Fatalf("reports = %#v", reports)
	}
	svc.ClearReports()
	if len(svc.ListReports()) != 0 {
		t.Fatal("reports were not cleared")
	}
}
