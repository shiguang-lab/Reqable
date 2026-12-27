package storage

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"

	"github.com/askable/askable/engine/model"
)

// MaxWALPersistedRecords caps the number of capture records persisted per WAL session.
const MaxWALPersistedRecords = 50000

const (
	walOpIcon   = "icon"
	walOpUpsert = "upsert"
	walOpDelete = "delete"
	walOpClear  = "clear"
)

type walEntry struct {
	Op         string               `json:"op"`
	IconKey    string               `json:"iconKey,omitempty"`
	AppIcon    string               `json:"appIcon,omitempty"`
	Record     *model.TrafficRecord `json:"record,omitempty"`
	BlobOffset int64                `json:"blobOffset,omitempty"`
	BlobLength int64                `json:"blobLength,omitempty"`
	ReqBody    []byte               `json:"reqBody,omitempty"`
	IDs        []string             `json:"ids,omitempty"`
}

// CaptureWAL manages an append-only JSONL write-ahead log of TrafficRecord metadata
// paired with a BlobStore for cold payload storage.
type CaptureWAL struct {
	mu           sync.Mutex
	path         string
	file         *os.File
	writtenIcons map[string]string
	lineCount    int
}

// OpenCaptureWAL opens or creates a CaptureWAL at path.
func OpenCaptureWAL(path string) (*CaptureWAL, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR|os.O_APPEND, 0o600)
	if err != nil {
		return nil, err
	}
	return &CaptureWAL{
		path:         path,
		file:         f,
		writtenIcons: make(map[string]string),
	}, nil
}

// Path returns the filesystem path of the WAL file.
const maxWALLineBytes = 32 << 20

func readBoundedLine(br *bufio.Reader, maxBytes int) ([]byte, bool, error) {
	var buf []byte
	oversized := false
	for {
		chunk, isPrefix, err := br.ReadLine()
		if len(chunk) > 0 && !oversized {
			if len(buf)+len(chunk) > maxBytes {
				oversized = true
				buf = nil
			} else {
				buf = append(buf, chunk...)
			}
		}
		if err != nil {
			return buf, oversized, err
		}
		if !isPrefix {
			return buf, oversized, nil
		}
	}
}

func (w *CaptureWAL) Path() string {
	return w.path
}

// LineCount returns the number of entries currently recorded in the WAL.
func (w *CaptureWAL) LineCount() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.lineCount
}

// ShouldCompact reports whether the WAL has accumulated enough superseded/deleted lines
// relative to liveCount to merit rewriting a clean snapshot.
func (w *CaptureWAL) ShouldCompact(liveCount int) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.lineCount <= 2000 {
		return false
	}
	return w.lineCount > liveCount*2+2000 || liveCount >= MaxWALPersistedRecords && w.lineCount > MaxWALPersistedRecords+5000
}

// RecordIconKey returns the canonical icon deduplication key for rec.
func RecordIconKey(rec *model.TrafficRecord) string {
	if rec == nil {
		return ""
	}
	if rec.AppID != "" {
		return rec.AppID
	}
	return rec.AppName
}

// Load reads and replays all WAL entries from disk, returning the live ordered records
// (capped at MaxWALPersistedRecords) and the map of deduplicated app icons.
func (w *CaptureWAL) Load() ([]*model.TrafficRecord, map[string]string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	records, icons, lines, err := ReadWALFile(w.path)
	if err != nil {
		return nil, nil, err
	}
	w.lineCount = lines
	w.writtenIcons = make(map[string]string, len(icons))
	for k, v := range icons {
		w.writtenIcons[k] = v
	}
	return records, icons, nil
}

// ReadWALFile reads and replays a WAL JSONL file without mutating any CaptureWAL handle.
func ReadWALFile(path string) ([]*model.TrafficRecord, map[string]string, int, error) {
	f, err := os.Open(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, make(map[string]string), 0, nil
		}
		return nil, nil, 0, err
	}
	defer f.Close()

	br := bufio.NewReaderSize(f, 64*1024)

	byID := make(map[string]*model.TrafficRecord)
	order := make([]string, 0)
	appIcons := make(map[string]string)
	lines := 0

	for {
		line, oversized, readErr := readBoundedLine(br, maxWALLineBytes)
		line = bytes.TrimSpace(line)
		if !oversized && len(line) > 0 {
			lines++
			var ent walEntry
			if err := json.Unmarshal(line, &ent); err == nil {
				switch ent.Op {
				case walOpClear:
					clear(byID)
					order = order[:0]
				case walOpIcon:
					if ent.IconKey != "" && ent.AppIcon != "" {
						appIcons[ent.IconKey] = ent.AppIcon
					}
				case walOpDelete:
					for _, id := range ent.IDs {
						delete(byID, id)
					}
				case walOpUpsert:
					rec := ent.Record
					if rec != nil && rec.ID != "" {
						rec.BlobOffset = ent.BlobOffset
						rec.BlobLength = ent.BlobLength
						if len(ent.ReqBody) > 0 {
							rec.ReqBody = ent.ReqBody
						} else if rec.BlobLength == 0 && !rec.ReqIsBinary && rec.ReqBodyText != "" {
							rec.ReqBody = []byte(rec.ReqBodyText)
						}
						normalizeLoadedRecord(rec, appIcons)
						if _, exists := byID[rec.ID]; !exists {
							order = append(order, rec.ID)
						}
						byID[rec.ID] = rec
					}
				}
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			return nil, nil, lines, readErr
		}
	}

	records := make([]*model.TrafficRecord, 0, len(byID))
	seen := make(map[string]struct{}, len(byID))
	for _, id := range order {
		if _, dup := seen[id]; dup {
			continue
		}
		if rec, ok := byID[id]; ok && rec != nil {
			seen[id] = struct{}{}
			if rec.AppIcon == "" {
				if key := RecordIconKey(rec); key != "" {
					if icon, has := appIcons[key]; has {
						rec.AppIcon = icon
					}
				}
			}
			records = append(records, rec)
		}
	}
	if len(records) > MaxWALPersistedRecords {
		records = records[len(records)-MaxWALPersistedRecords:]
	}
	return records, appIcons, lines, nil
}

func normalizeLoadedRecord(rec *model.TrafficRecord, appIcons map[string]string) {
	if rec.AppIcon != "" {
		if key := RecordIconKey(rec); key != "" {
			if _, ok := appIcons[key]; !ok {
				appIcons[key] = rec.AppIcon
			}
		}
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

// AppendUpserts writes incremental upsert entries (and any newly seen app icons) to the WAL.
// appIcons provides interned icon strings when records already had rec.AppIcon cleared in memory.
func (w *CaptureWAL) AppendUpserts(records []*model.TrafficRecord, appIcons map[string]string) error {
	if len(records) == 0 {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil {
		return errors.New("wal closed")
	}

	bw := bufio.NewWriterSize(w.file, 64*1024)
	linesAdded := 0
	for _, rec := range records {
		if rec == nil || rec.ID == "" {
			continue
		}
		iconKey := RecordIconKey(rec)
		iconVal := rec.AppIcon
		if iconVal == "" && iconKey != "" && appIcons != nil {
			iconVal = appIcons[iconKey]
		}
		if iconKey != "" && iconVal != "" && w.writtenIcons[iconKey] != iconVal {
			if err := writeWALLine(bw, walEntry{
				Op:      walOpIcon,
				IconKey: iconKey,
				AppIcon: iconVal,
			}); err != nil {
				return err
			}
			w.writtenIcons[iconKey] = iconVal
			linesAdded++
		}

		cp := *rec
		cp.AppIcon = ""
		ent := walEntry{
			Op:         walOpUpsert,
			Record:     &cp,
			BlobOffset: rec.BlobOffset,
			BlobLength: rec.BlobLength,
		}
		if rec.BlobLength == 0 && rec.ReqIsBinary && len(rec.ReqBody) > 0 {
			ent.ReqBody = rec.ReqBody
		}
		if err := writeWALLine(bw, ent); err != nil {
			return err
		}
		linesAdded++
	}
	if err := bw.Flush(); err != nil {
		return err
	}
	w.lineCount += linesAdded
	return nil
}

// AppendDeletes writes a delete batch entry for deleted record IDs.
func (w *CaptureWAL) AppendDeletes(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil {
		return errors.New("wal closed")
	}
	if err := writeWALLine(w.file, walEntry{Op: walOpDelete, IDs: ids}); err != nil {
		return err
	}
	w.lineCount++
	return nil
}

// Reset truncates the WAL file and clears tracked icon/line state.
func (w *CaptureWAL) Reset() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	clear(w.writtenIcons)
	w.lineCount = 0
	if w.file != nil {
		_ = w.file.Close()
		w.file = nil
	}
	f, err := os.OpenFile(w.path, os.O_CREATE|os.O_RDWR|os.O_TRUNC|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	w.file = f
	return nil
}

// Compact atomically rewrites the WAL to contain only the current live records and icons.
func (w *CaptureWAL) Compact(records []*model.TrafficRecord, appIcons map[string]string) error {
	w.mu.Lock()
	defer w.mu.Unlock()

	if len(records) > MaxWALPersistedRecords {
		records = records[len(records)-MaxWALPersistedRecords:]
	}
	if err := os.MkdirAll(filepath.Dir(w.path), 0o755); err != nil {
		return err
	}

	tmpPath := w.path + ".tmp"
	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_RDWR|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}

	bw := bufio.NewWriterSize(f, 64*1024)
	newIcons := make(map[string]string)
	lines := 0
	for _, rec := range records {
		if rec == nil || rec.ID == "" {
			continue
		}
		iconKey := RecordIconKey(rec)
		iconVal := rec.AppIcon
		if iconVal == "" && iconKey != "" && appIcons != nil {
			iconVal = appIcons[iconKey]
		}
		if iconKey != "" && iconVal != "" && newIcons[iconKey] != iconVal {
			if err := writeWALLine(bw, walEntry{
				Op:      walOpIcon,
				IconKey: iconKey,
				AppIcon: iconVal,
			}); err != nil {
				_ = f.Close()
				_ = os.Remove(tmpPath)
				return err
			}
			newIcons[iconKey] = iconVal
			lines++
		}

		cp := *rec
		cp.AppIcon = ""
		ent := walEntry{
			Op:         walOpUpsert,
			Record:     &cp,
			BlobOffset: rec.BlobOffset,
			BlobLength: rec.BlobLength,
		}
		if rec.BlobLength == 0 && rec.ReqIsBinary && len(rec.ReqBody) > 0 {
			ent.ReqBody = rec.ReqBody
		}
		if err := writeWALLine(bw, ent); err != nil {
			_ = f.Close()
			_ = os.Remove(tmpPath)
			return err
		}
		lines++
	}
	if err := bw.Flush(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	_ = f.Sync()
	if err := f.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}

	if w.file != nil {
		_ = w.file.Close()
		w.file = nil
	}
	if err := os.Rename(tmpPath, w.path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	reopened, err := os.OpenFile(w.path, os.O_CREATE|os.O_RDWR|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	w.file = reopened
	w.writtenIcons = newIcons
	w.lineCount = lines
	return nil
}

// Close closes the underlying WAL file handle.
func (w *CaptureWAL) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file != nil {
		err := w.file.Close()
		w.file = nil
		return err
	}
	return nil
}

func writeWALLine(dst interface{ Write([]byte) (int, error) }, ent walEntry) error {
	data, err := json.Marshal(ent)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	_, err = dst.Write(data)
	return err
}
