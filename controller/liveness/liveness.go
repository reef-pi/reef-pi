// Package liveness tracks whether reef-pi's control loops still make
// progress. Each watched loop beats after every iteration. A loop that has
// not beaten for three of its periods plus a grace period counts as stalled,
// and the systemd watchdog withholds its ping so systemd restarts reef-pi.
//
// A nil *Registry and a nil *Heart are valid and do nothing, so code that
// runs without a registry (tests, tools) needs no special case.
package liveness

import (
	"sort"
	"sync"
	"time"
)

const (
	// MissedPeriods is how many periods a loop may miss before it is stalled.
	MissedPeriods = 3
	// Grace is added to the missed periods, so a short period does not
	// count a slow driver read as a stall.
	Grace = 30 * time.Second
)

// Registry holds the watched loops.
type Registry struct {
	mu     sync.Mutex
	hearts map[*Heart]struct{}
	now    func() time.Time
}

// Heart is one watched loop.
type Heart struct {
	r      *Registry
	name   string
	period time.Duration
	last   time.Time // guarded by r.mu
}

func New() *Registry {
	return newRegistry(time.Now)
}

// NewWithClock returns a registry that reads the time from now. Tests use it
// to move time forward without waiting.
func NewWithClock(now func() time.Time) *Registry {
	return newRegistry(now)
}

func newRegistry(now func() time.Time) *Registry {
	return &Registry{
		hearts: make(map[*Heart]struct{}),
		now:    now,
	}
}

// Watch starts watching a loop that should beat at least once per period.
// The loop counts as having beaten now. Call Stop when the loop exits.
func (r *Registry) Watch(name string, period time.Duration) *Heart {
	if r == nil {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	h := &Heart{r: r, name: name, period: period, last: r.now()}
	r.hearts[h] = struct{}{}
	return h
}

// Beat records that the loop finished an iteration.
func (h *Heart) Beat() {
	if h == nil {
		return
	}
	h.r.mu.Lock()
	defer h.r.mu.Unlock()
	h.last = h.r.now()
}

// Stop stops watching the loop. A stopped loop never counts as stalled.
func (h *Heart) Stop() {
	if h == nil {
		return
	}
	h.r.mu.Lock()
	defer h.r.mu.Unlock()
	delete(h.r.hearts, h)
}

// Stalled returns the sorted names of the loops that have not beaten for
// MissedPeriods of their period plus Grace.
func (r *Registry) Stalled() []string {
	if r == nil {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	now := r.now()
	var stalled []string
	for h := range r.hearts {
		if now.Sub(h.last) > MissedPeriods*h.period+Grace {
			stalled = append(stalled, h.name)
		}
	}
	sort.Strings(stalled)
	return stalled
}
