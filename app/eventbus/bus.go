package eventbus

import (
	"sync"
	"time"
)

// Emitter abstracts Wails event emission so app services stay testable without a GUI window.
type Emitter interface {
	Emit(name string, data ...any) bool
}

// Bus coordinates throttled notifications from backend engines to the UI layer.
type Bus struct {
	mu           sync.Mutex
	emitter      Emitter
	trafficDirty bool
	stopCh       chan struct{}
	once         sync.Once
}

// NewBus creates a Bus and starts its 150ms coalescing ticker.
func NewBus() *Bus {
	b := &Bus{
		stopCh: make(chan struct{}),
	}
	go b.loop()
	return b
}

// SetEmitter attaches the active Wails EventManager.
func (b *Bus) SetEmitter(e Emitter) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.emitter = e
}

// NotifyTrafficChanged marks traffic state dirty for the next coalesced UI tick.
func (b *Bus) NotifyTrafficChanged() {
	b.mu.Lock()
	b.trafficDirty = true
	b.mu.Unlock()
}

// Emit sends an immediate named event to the frontend.
func (b *Bus) Emit(name string, data any) {
	b.mu.Lock()
	em := b.emitter
	b.mu.Unlock()
	if em != nil {
		em.Emit(name, data)
	}
}

// Close stops the background coalescing loop.
func (b *Bus) Close() {
	b.once.Do(func() {
		close(b.stopCh)
	})
}

func (b *Bus) loop() {
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-b.stopCh:
			return
		case <-ticker.C:
			b.mu.Lock()
			dirty := b.trafficDirty
			b.trafficDirty = false
			em := b.emitter
			b.mu.Unlock()

			if dirty && em != nil {
				em.Emit("traffic:updated", map[string]any{"ts": time.Now().UnixMilli()})
			}
		}
	}
}
