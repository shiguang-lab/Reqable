package service

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync"

	"github.com/askable/askable/app/eventbus"
)

// ReportServerStatus describes the local report receiver.
type ReportServerStatus struct {
	Running bool   `json:"running"`
	Addr    string `json:"addr"`
}

// ReportService receives HAR/report uploads from clients and forwards them to the UI.
type ReportService struct {
	mu     sync.Mutex
	server *http.Server
	addr   string
	bus    *eventbus.Bus
}

// NewReportService constructs a ReportService.
func NewReportService(bus *eventbus.Bus) *ReportService {
	return &ReportService{bus: bus}
}

// Status returns the current report server state.
func (s *ReportService) Status() ReportServerStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return ReportServerStatus{Running: s.server != nil, Addr: s.addr}
}

// Start launches a local HTTP endpoint accepting JSON reports.
func (s *ReportService) Start(port int) (ReportServerStatus, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.server != nil {
		return s.Status(), nil
	}
	if port <= 0 {
		port = 9091
	}
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	mux := http.NewServeMux()
	mux.HandleFunc("/report", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(io.LimitReader(r.Body, 32<<20))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		var payload any
		if err := json.Unmarshal(body, &payload); err != nil {
			payload = map[string]any{"raw": string(body)}
		}
		if s.bus != nil {
			s.bus.Emit("report:received", map[string]any{"payload": payload})
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	})
	srv := &http.Server{Addr: addr, Handler: mux}
	go func() { _ = srv.ListenAndServe() }()
	s.server = srv
	s.addr = addr
	return ReportServerStatus{Running: true, Addr: addr}, nil
}

// Stop shuts down the local report receiver.
func (s *ReportService) Stop() ReportServerStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.server != nil {
		_ = s.server.Close()
		s.server = nil
	}
	return ReportServerStatus{Running: false, Addr: s.addr}
}
