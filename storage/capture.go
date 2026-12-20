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

// MaxPersistedRecords caps the number of capture records persisted per snapshot.
const maxPersistedRecords = MaxWALPersistedRecords

// LiveWALPath returns the path to the live incremental capture WAL file.
func (s *Store) LiveWALPath() string {
	return filepath.Join(s.dataDir, "live_meta.jsonl")
}

// LiveBlobPath returns the path to the live persistent cold-payload blob store.
func (s *Store) LiveBlobPath() string {
	return filepath.Join(s.dataDir, "live_blobs.dat")
}

// RemoveLegacyCapturedTraffic deletes legacy capture.json.gz if present.
func (s *Store) RemoveLegacyCapturedTraffic() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	err := os.Remove(filepath.Join(s.dataDir, "capture.json.gz"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

type capturedTrafficArchive struct {
	AppIcons map[string]string      `json:"appIcons,omitempty"`
	Records  []*model.TrafficRecord `json:"records"`
}

// PersistedRecordCount returns the effective record count written by MarshalCompactCapture.
func PersistedRecordCount(total int) int {
	if total > maxPersistedRecords {
		return maxPersistedRecords
	}
	return total
}

// MarshalCompactCapture serializes and gzip-compresses captured traffic records,
// deduplicating repeated app icons and streaming JSON directly into the gzip writer.
func MarshalCompactCapture(records []*model.TrafficRecord) ([]byte, error) {
	return MarshalCompactCaptureWithHydrate(records, nil)
}

// MarshalCompactCaptureWithHydrate serializes and gzip-compresses records one at a time,
// optionally hydrating cold payloads per record so large sessions do not spike RAM during save.
func MarshalCompactCaptureWithHydrate(records []*model.TrafficRecord, hydrate func(*model.TrafficRecord) *model.TrafficRecord) ([]byte, error) {
	if len(records) > maxPersistedRecords {
		records = records[len(records)-maxPersistedRecords:]
	}
	return marshalCompactCapture(records, hydrate)
}

// SaveCapturedTraffic atomically writes captured traffic snapshots to capture.json.gz,
// deduplicating repeated app icons so restarts preserve full traffic history compactly.
func (s *Store) SaveCapturedTraffic(records []*model.TrafficRecord) error {
	compressed, err := MarshalCompactCapture(records)
	if err != nil {
		return err
	}
	return s.SaveCapturedTrafficBytes(compressed)
}

// SaveCapturedTrafficBytes atomically writes pre-compressed capture archive bytes to capture.json.gz.
func (s *Store) SaveCapturedTrafficBytes(compressed []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	path := filepath.Join(s.dataDir, "capture.json.gz")
	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, compressed, 0o644); err != nil {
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
	return UnmarshalCompactCapture(data)
}

func marshalCompactCapture(records []*model.TrafficRecord, hydrate func(*model.TrafficRecord) *model.TrafficRecord) ([]byte, error) {
	appIcons := make(map[string]string)
	for _, rec := range records {
		if rec == nil {
			continue
		}
		iconKey := rec.AppID
		if iconKey == "" {
			iconKey = rec.AppName
		}
		if rec.AppIcon != "" && iconKey != "" {
			if _, ok := appIcons[iconKey]; !ok {
				appIcons[iconKey] = rec.AppIcon
			}
		}
	}

	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)

	iconsJSON, err := json.Marshal(appIcons)
	if err != nil {
		_ = gz.Close()
		return nil, err
	}
	if _, err := gz.Write([]byte(`{"appIcons":`)); err != nil {
		_ = gz.Close()
		return nil, err
	}
	if _, err := gz.Write(iconsJSON); err != nil {
		_ = gz.Close()
		return nil, err
	}
	if _, err := gz.Write([]byte(`,"records":[`)); err != nil {
		_ = gz.Close()
		return nil, err
	}

	enc := json.NewEncoder(gz)
	enc.SetEscapeHTML(false)
	wrote := 0
	for _, rec := range records {
		if rec == nil {
			continue
		}
		src := rec
		if hydrate != nil && rec.BlobLength > 0 {
			if h := hydrate(rec); h != nil {
				src = h
			}
		}
		cp := *src
		iconKey := cp.AppID
		if iconKey == "" {
			iconKey = cp.AppName
		}
		if iconKey != "" {
			if _, ok := appIcons[iconKey]; ok {
				cp.AppIcon = ""
			}
		}
		if wrote > 0 {
			if _, err := gz.Write([]byte{','}); err != nil {
				_ = gz.Close()
				return nil, err
			}
		}
		if err := enc.Encode(&cp); err != nil {
			_ = gz.Close()
			return nil, err
		}
		wrote++
	}
	if _, err := gz.Write([]byte(`]}`)); err != nil {
		_ = gz.Close()
		return nil, err
	}
	if err := gz.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func unmarshalCompactCapture(data []byte) ([]*model.TrafficRecord, error) {
	return UnmarshalCompactCapture(data)
}

// UnmarshalCompactCapture decodes a gzip-compressed capture archive into TrafficRecord slices.
func UnmarshalCompactCapture(data []byte) ([]*model.TrafficRecord, error) {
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
