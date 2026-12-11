package storage

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"github.com/askable/askable/engine/model"
)

const maxPersistedRecords = 5000

type capturedTrafficArchive struct {
	AppIcons map[string]string      `json:"appIcons,omitempty"`
	Records  []*model.TrafficRecord `json:"records"`
}

// SaveCapturedTraffic atomically writes captured traffic snapshots to capture.json.gz,
// deduplicating repeated app icons so restarts preserve full traffic history compactly.
func (s *Store) SaveCapturedTraffic(records []*model.TrafficRecord) error {
	if len(records) > maxPersistedRecords {
		records = records[len(records)-maxPersistedRecords:]
	}

	appIcons := make(map[string]string)
	compact := make([]*model.TrafficRecord, 0, len(records))
	for _, rec := range records {
		if rec == nil {
			continue
		}
		cp := *rec
		iconKey := cp.AppID
		if iconKey == "" {
			iconKey = cp.AppName
		}
		if cp.AppIcon != "" && iconKey != "" {
			if _, ok := appIcons[iconKey]; !ok {
				appIcons[iconKey] = cp.AppIcon
			}
			cp.AppIcon = ""
		}
		compact = append(compact, &cp)
	}

	payload, err := json.Marshal(capturedTrafficArchive{
		AppIcons: appIcons,
		Records:  compact,
	})
	if err != nil {
		return err
	}

	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	if _, err := gz.Write(payload); err != nil {
		_ = gz.Close()
		return err
	}
	if err := gz.Close(); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	path := filepath.Join(s.dataDir, "capture.json.gz")
	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, buf.Bytes(), 0o644); err != nil {
		return err
	}
	return os.Rename(tmpPath, path)
}

// LoadCapturedTraffic restores previously captured traffic records from capture.json.gz.
func (s *Store) LoadCapturedTraffic() ([]*model.TrafficRecord, error) {
	s.mu.RLock()
	path := filepath.Join(s.dataDir, "capture.json.gz")
	data, err := os.ReadFile(path)
	s.mu.RUnlock()
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}

	gz, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	defer gz.Close()

	var archive capturedTrafficArchive
	if err := json.NewDecoder(gz).Decode(&archive); err != nil {
		return nil, err
	}

	for _, rec := range archive.Records {
		if rec == nil {
			continue
		}
		if rec.AppIcon == "" {
			iconKey := rec.AppID
			if iconKey == "" {
				iconKey = rec.AppName
			}
			if icon, ok := archive.AppIcons[iconKey]; ok {
				rec.AppIcon = icon
			}
		}
		if len(rec.ReqBody) == 0 && !rec.ReqIsBinary && rec.ReqBodyText != "" {
			rec.ReqBody = []byte(rec.ReqBodyText)
		}
		if p := model.NormalizeProtocol(rec.Protocol); p != "" {
			rec.Protocol = p
		}
		rec.ReqRaw = model.NormalizeRawHTTPProtocol(rec.ReqRaw)
		rec.RespRaw = model.NormalizeRawHTTPProtocol(rec.RespRaw)
		switch rec.State {
		case model.StateConnecting, model.StateSending, model.StateReceiving:
			rec.State = model.StateAborted
		}
		if rec.Timing.TotalMs <= 0 && !rec.UpdatedAt.IsZero() && !rec.CreatedAt.IsZero() {
			if ms := float64(rec.UpdatedAt.Sub(rec.CreatedAt).Microseconds()) / 1000.0; ms > 0 {
				rec.Timing.TotalMs = ms
			}
		}
	}
	return archive.Records, nil
}
