package daemon

import (
	"log"
	"sync"
	"time"
)

// errorLogInterval is the shortest time between two database writes for the
// same error id.
const errorLogInterval = time.Minute

type pendingError struct {
	msg       string
	count     int
	scheduled bool
}

// errorLogLimiter writes each error id to the database at most once per
// interval. Repeats in between are counted in memory and written together by
// one delayed flush, so a sensor that fails on every tick, or an MQTT broker
// that is down, costs one write a minute instead of one per reading. That
// matters on an SD card, where every write is an fsync.
type errorLogLimiter struct {
	mu        sync.Mutex
	writeMu   sync.Mutex // serializes writes so counts are not lost
	interval  time.Duration
	write     func(id, msg string, count int) error
	lastWrite map[string]time.Time
	pending   map[string]*pendingError
	now       func() time.Time
	afterFunc func(time.Duration, func())
}

func newErrorLogLimiter(interval time.Duration, write func(id, msg string, count int) error) *errorLogLimiter {
	return &errorLogLimiter{
		interval:  interval,
		write:     write,
		lastWrite: make(map[string]time.Time),
		pending:   make(map[string]*pendingError),
		now:       time.Now,
		afterFunc: func(d time.Duration, f func()) { time.AfterFunc(d, f) },
	}
}

func (l *errorLogLimiter) Log(id, msg string) error {
	l.mu.Lock()
	now := l.now()
	last, seen := l.lastWrite[id]
	if !seen || now.Sub(last) >= l.interval {
		count := 1
		if p := l.pending[id]; p != nil {
			count += p.count
			p.count = 0
		}
		l.lastWrite[id] = now
		l.mu.Unlock()
		return l.doWrite(id, msg, count)
	}
	p := l.pending[id]
	if p == nil {
		p = &pendingError{}
		l.pending[id] = p
	}
	p.msg = msg
	p.count++
	if !p.scheduled {
		p.scheduled = true
		l.afterFunc(l.interval-now.Sub(last), func() { l.flush(id) })
	}
	l.mu.Unlock()
	return nil
}

func (l *errorLogLimiter) flush(id string) {
	l.mu.Lock()
	p := l.pending[id]
	if p == nil {
		l.mu.Unlock()
		return
	}
	p.scheduled = false
	if p.count == 0 {
		l.mu.Unlock()
		return
	}
	msg, count := p.msg, p.count
	p.count = 0
	l.lastWrite[id] = l.now()
	l.mu.Unlock()
	if err := l.doWrite(id, msg, count); err != nil {
		log.Println("ERROR: failed to record error", id, ":", err)
	}
}

func (l *errorLogLimiter) doWrite(id, msg string, count int) error {
	l.writeMu.Lock()
	defer l.writeMu.Unlock()
	return l.write(id, msg, count)
}
