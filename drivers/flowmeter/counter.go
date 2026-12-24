package flowmeter

import (
	"sync"
	"time"
)

// maxPulses bounds the memory a counter uses: 1 kHz over the longest
// window, well above what hobby hall-effect meters produce.
const maxPulses = 1000 * maxWindowSeconds

// counter keeps the arrival time of every pulse seen within a sliding window,
// so the flow rate can be computed for the most recent window at any time.
type counter struct {
	mu     sync.Mutex
	window time.Duration
	now    func() time.Time
	pulses []time.Time
	start  int // index of the oldest pulse still in the window
	total  uint64
}

func newCounter(window time.Duration, now func() time.Time) *counter {
	return &counter{window: window, now: now}
}

// pulse records one pulse at the current time.
func (c *counter) pulse() {
	c.mu.Lock()
	defer c.mu.Unlock()
	t := c.now()
	c.total++
	c.pulses = append(c.pulses, t)
	c.pruneLocked(t)
	if c.len() > maxPulses {
		c.start = len(c.pulses) - maxPulses
	}
	// Compact once the dropped head is larger than what is kept, so pruning
	// stays cheap per pulse.
	if c.start > 0 && c.start >= c.len() {
		n := copy(c.pulses, c.pulses[c.start:])
		c.pulses = c.pulses[:n]
		c.start = 0
	}
}

// frequency returns the average pulse frequency in Hz over the window.
func (c *counter) frequency() float64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.pruneLocked(c.now())
	return float64(c.len()) / c.window.Seconds()
}

// count returns the number of pulses seen since the counter was created.
func (c *counter) count() uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.total
}

func (c *counter) len() int { return len(c.pulses) - c.start }

func (c *counter) pruneLocked(now time.Time) {
	cutoff := now.Add(-c.window)
	for c.start < len(c.pulses) && !c.pulses[c.start].After(cutoff) {
		c.start++
	}
}
