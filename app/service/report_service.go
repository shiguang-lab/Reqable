package service

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/askable/askable/app/entitlement"
	"github.com/askable/askable/app/eventbus"
)

// ReportServerStatus describes the local report receiver.
type ReportServerStatus struct {
	Running bool   `json:"running"`
	Addr    string `json:"addr"`
}

// ReportEntry is one JSON report accepted by the local report server.
type ReportEntry struct {
	ID         string `json:"id"`
	ReceivedAt int64  `json:"receivedAt"`
	Payload    any    `json:"payload"`
}

// ReportService receives HAR/report uploads from clients and forwards them to the UI.
type ReportService struct {
	mu          sync.Mutex
	server      *http.Server
	addr        string
	bus         *eventbus.Bus
	entitlement *entitlement.Manager
	reports     []ReportEntry
}

// SetEntitlement attaches the entitlement manager for report server gating.
func (s *ReportService) SetEntitlement(mgr *entitlement.Manager) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entitlement = mgr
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
	if s.entitlement != nil {
		if err := s.entitlement.RequireFeature(entitlement.FeatureReportServer); err != nil {
			return ReportServerStatus{Running: false, Addr: s.addr}, err
		}
	}
	if s.server != nil {
		return ReportServerStatus{Running: true, Addr: s.addr}, nil
	}
	addr := "127.0.0.1:0"
	if port > 0 {
		addr = fmt.Sprintf("127.0.0.1:%d", port)
	}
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
		entry := ReportEntry{
			ID:         fmt.Sprintf("report-%d", time.Now().UnixNano()),
			ReceivedAt: time.Now().UnixMilli(),
			Payload:    payload,
		}
		s.mu.Lock()
		s.reports = append([]ReportEntry{entry}, s.reports...)
		if len(s.reports) > 100 {
			s.reports = s.reports[:100]
		}
		s.mu.Unlock()
		if s.bus != nil {
			s.bus.Emit("report:received", map[string]any{"payload": payload, "id": entry.ID})
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	})
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return ReportServerStatus{Running: false, Addr: addr}, err
	}
	srv := &http.Server{Addr: addr, Handler: mux}
	s.server = srv
	s.addr = ln.Addr().String()
	go func() {
		_ = srv.Serve(ln)
		s.mu.Lock()
		if s.server == srv {
			s.server = nil
		}
		s.mu.Unlock()
	}()
	return ReportServerStatus{Running: true, Addr: s.addr}, nil
}

// ListReports returns reports accepted since the app started, newest first.
func (s *ReportService) ListReports() []ReportEntry {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]ReportEntry, len(s.reports))
	copy(out, s.reports)
	return out
}

// ClearReports removes stored reports.
func (s *ReportService) ClearReports() []ReportEntry {
	s.mu.Lock()
	s.reports = nil
	s.mu.Unlock()
	return []ReportEntry{}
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
