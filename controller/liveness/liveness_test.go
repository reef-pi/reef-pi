package liveness

import (
	"reflect"
	"sync"
	"testing"
	"time"
)

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *clock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

func TestLoopStallsAfterThreePeriodsPlusGrace(t *testing.T) {
	c := &clock{t: time.Unix(0, 0)}
	r := newRegistry(c.now)
	r.Watch("temperature:Tank", 10*time.Second)

	c.advance(3*10*time.Second + Grace)
	if s := r.Stalled(); len(s) != 0 {
		t.Fatalf("stalled at the limit: %v", s)
	}
	c.advance(time.Millisecond)
	if s := r.Stalled(); !reflect.DeepEqual(s, []string{"temperature:Tank"}) {
		t.Fatalf("got %v, want the tank loop", s)
	}
}

func TestBeatKeepsLoopAlive(t *testing.T) {
	c := &clock{t: time.Unix(0, 0)}
	r := newRegistry(c.now)
	h := r.Watch("health", time.Minute)
	for i := 0; i < 10; i++ {
		c.advance(2 * time.Minute)
		h.Beat()
		if s := r.Stalled(); len(s) != 0 {
			t.Fatalf("iteration %d: stalled %v", i, s)
		}
	}
}

func TestStoppedLoopIsNotStalled(t *testing.T) {
	c := &clock{t: time.Unix(0, 0)}
	r := newRegistry(c.now)
	h := r.Watch("temperature:Tank", time.Second)
	h.Stop()
	c.advance(time.Hour)
	if s := r.Stalled(); len(s) != 0 {
		t.Fatalf("stopped loop reported stalled: %v", s)
	}
	h.Beat() // a late beat after Stop must not bring it back
	c.advance(time.Hour)
	if s := r.Stalled(); len(s) != 0 {
		t.Fatalf("beat after stop revived the loop: %v", s)
	}
}

func TestStalledIsSortedAndOnlyNamesStalledLoops(t *testing.T) {
	c := &clock{t: time.Unix(0, 0)}
	r := newRegistry(c.now)
	r.Watch("b", time.Second)
	r.Watch("a", time.Second)
	slow := r.Watch("slow", time.Hour)
	c.advance(time.Minute)
	slow.Beat()
	if s := r.Stalled(); !reflect.DeepEqual(s, []string{"a", "b"}) {
		t.Fatalf("got %v, want [a b]", s)
	}
}

func TestNilRegistryAndHeartAreNoOps(t *testing.T) {
	var r *Registry
	h := r.Watch("x", time.Second)
	if h != nil {
		t.Fatal("nil registry returned a heart")
	}
	h.Beat()
	h.Stop()
	if s := r.Stalled(); s != nil {
		t.Fatalf("nil registry reported %v", s)
	}
}

func TestConcurrentUse(t *testing.T) {
	r := New()
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			h := r.Watch("loop", time.Second)
			for j := 0; j < 100; j++ {
				h.Beat()
				r.Stalled()
			}
			h.Stop()
		}()
	}
	wg.Wait()
	if s := r.Stalled(); len(s) != 0 {
		t.Fatalf("got %v after all loops stopped", s)
	}
}
