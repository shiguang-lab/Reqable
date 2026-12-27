package storage

import (
	"container/list"
	"encoding/binary"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"github.com/askable/askable/engine/model"
)

const (
	blobMagicByte     byte  = 0xA5
	blobFormatVersion byte  = 1
	defaultBlobLRUCap int64 = 32 * 1024 * 1024 // 32 MB hot payload LRU
)

func coldPayloadBytes(p *model.ColdPayload) int64 {
	n := int64(128 + len(p.ReqBody) + len(p.ReqBodyText) + len(p.ReqBodyHex) + len(p.RespBodyText) + len(p.RespBodyHex) + len(p.CertPEM))
	for _, f := range p.WSFrames {
		n += int64(len(f.PayloadText) + len(f.PayloadHex) + 64)
	}
	return n
}

func cloneColdPayload(p model.ColdPayload) model.ColdPayload {
	cp := p
	if len(p.ReqBody) > 0 {
		cp.ReqBody = append([]byte(nil), p.ReqBody...)
	}
	if len(p.WSFrames) > 0 {
		cp.WSFrames = append([]model.WSFrame(nil), p.WSFrames...)
	}
	return cp
}

type blobLRUEntry struct {
	offset  int64
	size    int64
	payload model.ColdPayload
}

// BlobStore persists cold TrafficRecord payloads in an append-only file backed by a bounded in-memory LRU cache.
type BlobStore struct {
	mu          sync.Mutex
	path        string
	file        *os.File
	readOnly    bool
	writeOffset int64
	generation  uint64
	lruMaxBytes int64
	lruBytes    int64
	lruList     *list.List
	lruMap      map[int64]*list.Element
}

// NewBlobStore opens or creates a fresh append-only payload blob store at path.
func NewBlobStore(path string) (*BlobStore, error) {
	return OpenBlobStore(path, true)
}

// OpenBlobStore opens or creates an append-only payload blob store. When truncate is false, existing
// offsets remain valid and new blobs append at the end of the file.
func OpenBlobStore(path string, truncate bool) (*BlobStore, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	flags := os.O_CREATE | os.O_RDWR
	if truncate {
		flags |= os.O_TRUNC
	}
	f, err := os.OpenFile(path, flags, 0o600)
	if err != nil {
		return nil, err
	}
	var writeOffset int64
	if !truncate {
		info, statErr := f.Stat()
		if statErr != nil {
			_ = f.Close()
			return nil, statErr
		}
		writeOffset = info.Size()
	}
	return &BlobStore{
		path:        path,
		file:        f,
		writeOffset: writeOffset,
		lruMaxBytes: defaultBlobLRUCap,
		lruList:     list.New(),
		lruMap:      make(map[int64]*list.Element),
	}, nil
}

// NewReadOnlyBlobStore opens an existing blob file in read-only mode with an LRU cache.
func NewReadOnlyBlobStore(path string) (*BlobStore, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	return &BlobStore{
		path:        path,
		file:        f,
		readOnly:    true,
		writeOffset: info.Size(),
		lruMaxBytes: defaultBlobLRUCap,
		lruList:     list.New(),
		lruMap:      make(map[int64]*list.Element),
	}, nil
}

// Path returns the filesystem path backing this BlobStore.
func (b *BlobStore) Path() string {
	return b.path
}

// WriteOffset returns the current append offset in bytes.
func (b *BlobStore) WriteOffset() int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.writeOffset
}

// Put appends payload to the blob file, caches it in the hot LRU, and returns its (offset, length).
func (b *BlobStore) Put(p model.ColdPayload) (int64, int64, error) {
	raw, err := encodeColdPayload(p)
	if err != nil {
		return 0, 0, err
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	if b.file == nil {
		return 0, 0, errors.New("blob store closed")
	}
	if b.readOnly {
		return 0, 0, errors.New("blob store is read-only")
	}
	off := b.writeOffset
	n, err := b.file.WriteAt(raw, off)
	if err != nil {
		return 0, 0, err
	}
	b.writeOffset = off + int64(n)
	b.putLRULocked(off, cloneColdPayload(p))
	return off, int64(n), nil
}

// PutRaw appends pre-encoded blob bytes without populating the hot LRU cache.
func (b *BlobStore) PutRaw(raw []byte) (int64, int64, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.file == nil {
		return 0, 0, errors.New("blob store closed")
	}
	if b.readOnly {
		return 0, 0, errors.New("blob store is read-only")
	}
	off := b.writeOffset
	n, err := b.file.WriteAt(raw, off)
	if err != nil {
		return 0, 0, err
	}
	b.writeOffset = off + int64(n)
	return off, int64(n), nil
}

// ReadRaw reads encoded blob bytes at (offset, length) directly from disk.
func (b *BlobStore) ReadRaw(offset, length int64) ([]byte, error) {
	if offset < 0 || length <= 0 {
		return nil, errors.New("invalid blob range")
	}
	b.mu.Lock()
	f := b.file
	b.mu.Unlock()
	if f == nil {
		return nil, errors.New("blob store closed")
	}
	buf := make([]byte, length)
	n, err := f.ReadAt(buf, offset)
	if err != nil && int64(n) < length {
		return nil, err
	}
	return buf[:n], nil
}

// Get returns the ColdPayload at (offset, length) from the hot LRU cache or disk.
func (b *BlobStore) Get(offset, length int64) (model.ColdPayload, bool) {
	if offset < 0 || length <= 0 {
		return model.ColdPayload{}, false
	}
	b.mu.Lock()
	if elem, ok := b.lruMap[offset]; ok {
		b.lruList.MoveToFront(elem)
		p := cloneColdPayload(elem.Value.(*blobLRUEntry).payload)
		b.mu.Unlock()
		return p, true
	}
	f := b.file
	gen := b.generation
	if f == nil {
		b.mu.Unlock()
		return model.ColdPayload{}, false
	}
	buf := make([]byte, length)
	n, err := f.ReadAt(buf, offset)
	b.mu.Unlock()

	if err != nil && int64(n) < length {
		return model.ColdPayload{}, false
	}
	p, err := decodeColdPayload(buf[:n])
	if err != nil {
		return model.ColdPayload{}, false
	}

	b.mu.Lock()
	if b.file != nil && b.generation == gen && offset < b.writeOffset {
		b.putLRULocked(offset, cloneColdPayload(p))
	}
	b.mu.Unlock()
	return p, true
}

// Reset truncates the backing blob file and clears the hot LRU cache.
func (b *BlobStore) Reset() error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.readOnly {
		return errors.New("blob store is read-only")
	}
	b.generation++
	b.lruList.Init()
	b.lruMap = make(map[int64]*list.Element)
	b.lruBytes = 0
	b.writeOffset = 0
	if b.file != nil {
		return b.file.Truncate(0)
	}
	return nil
}

// Close closes the underlying blob file.
func (b *BlobStore) Close() error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.lruList.Init()
	b.lruMap = make(map[int64]*list.Element)
	b.lruBytes = 0
	if b.file != nil {
		err := b.file.Close()
		b.file = nil
		return err
	}
	return nil
}

func (b *BlobStore) putLRULocked(offset int64, p model.ColdPayload) {
	sz := coldPayloadBytes(&p)
	if sz > b.lruMaxBytes {
		return
	}
	if elem, exists := b.lruMap[offset]; exists {
		old := elem.Value.(*blobLRUEntry)
		b.lruBytes -= old.size
		old.size = sz
		old.payload = p
		b.lruBytes += sz
		b.lruList.MoveToFront(elem)
	} else {
		elem := b.lruList.PushFront(&blobLRUEntry{offset: offset, size: sz, payload: p})
		b.lruMap[offset] = elem
		b.lruBytes += sz
	}
	for b.lruBytes > b.lruMaxBytes && b.lruList.Len() > 0 {
		back := b.lruList.Back()
		if back == nil {
			break
		}
		b.lruList.Remove(back)
		ent := back.Value.(*blobLRUEntry)
		delete(b.lruMap, ent.offset)
		b.lruBytes -= ent.size
	}
}

func encodeColdPayload(p model.ColdPayload) ([]byte, error) {
	var wsBytes []byte
	if len(p.WSFrames) > 0 {
		var err error
		wsBytes, err = json.Marshal(p.WSFrames)
		if err != nil {
			return nil, err
		}
	}
	total := 2 + 4*7 +
		len(p.ReqBody) +
		len(p.ReqBodyText) +
		len(p.ReqBodyHex) +
		len(p.RespBodyText) +
		len(p.RespBodyHex) +
		len(p.CertPEM) +
		len(wsBytes)

	buf := make([]byte, total)
	buf[0] = blobMagicByte
	buf[1] = blobFormatVersion
	pos := 2

	writePart := func(data []byte) {
		binary.LittleEndian.PutUint32(buf[pos:pos+4], uint32(len(data)))
		pos += 4
		copy(buf[pos:pos+len(data)], data)
		pos += len(data)
	}
	writeStr := func(s string) {
		binary.LittleEndian.PutUint32(buf[pos:pos+4], uint32(len(s)))
		pos += 4
		copy(buf[pos:pos+len(s)], s)
		pos += len(s)
	}

	writePart(p.ReqBody)
	writeStr(p.ReqBodyText)
	writeStr(p.ReqBodyHex)
	writeStr(p.RespBodyText)
	writeStr(p.RespBodyHex)
	writeStr(p.CertPEM)
	writePart(wsBytes)
	return buf, nil
}

func decodeColdPayload(raw []byte) (model.ColdPayload, error) {
	if len(raw) < 2+4*7 || raw[0] != blobMagicByte || raw[1] != blobFormatVersion {
		return model.ColdPayload{}, errors.New("corrupt payload blob header")
	}
	pos := 2
	readSlice := func() ([]byte, error) {
		if pos+4 > len(raw) {
			return nil, errors.New("truncated blob length")
		}
		n := int(binary.LittleEndian.Uint32(raw[pos : pos+4]))
		pos += 4
		if n < 0 || pos+n > len(raw) {
			return nil, errors.New("truncated blob body")
		}
		if n == 0 {
			return nil, nil
		}
		out := append([]byte(nil), raw[pos:pos+n]...)
		pos += n
		return out, nil
	}
	readStr := func() (string, error) {
		if pos+4 > len(raw) {
			return "", errors.New("truncated blob length")
		}
		n := int(binary.LittleEndian.Uint32(raw[pos : pos+4]))
		pos += 4
		if n < 0 || pos+n > len(raw) {
			return "", errors.New("truncated blob body")
		}
		if n == 0 {
			return "", nil
		}
		s := string(raw[pos : pos+n])
		pos += n
		return s, nil
	}

	var p model.ColdPayload
	var err error
	if p.ReqBody, err = readSlice(); err != nil {
		return model.ColdPayload{}, err
	}
	if p.ReqBodyText, err = readStr(); err != nil {
		return model.ColdPayload{}, err
	}
	if p.ReqBodyHex, err = readStr(); err != nil {
		return model.ColdPayload{}, err
	}
	if p.RespBodyText, err = readStr(); err != nil {
		return model.ColdPayload{}, err
	}
	if p.RespBodyHex, err = readStr(); err != nil {
		return model.ColdPayload{}, err
	}
	if p.CertPEM, err = readStr(); err != nil {
		return model.ColdPayload{}, err
	}
	wsBytes, err := readSlice()
	if err != nil {
		return model.ColdPayload{}, err
	}
	if len(wsBytes) > 0 {
		if err := json.Unmarshal(wsBytes, &p.WSFrames); err != nil {
			return model.ColdPayload{}, err
		}
	}
	return p, nil
}
