package temperature

import (
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/liveness"
)

type livenessController struct {
	controller.Controller
	registry *liveness.Registry
}

func (c livenessController) Liveness() *liveness.Registry { return c.registry }

type testClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *testClock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *testClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

// A running temperature loop is watched and beats after each check, and is
// no longer watched once it exits (#3493).
func TestTemperatureLoopBeatsLiveness(t *testing.T) {
	c := setupTempController(t)
	defer c.c.Store().Close()
	clock := &testClock{t: time.Unix(0, 0)}
	registry := liveness.NewWithClock(clock.now)
	c.c = livenessController{Controller: c.c, registry: registry}

	tc := &TC{ID: "liveness", Name: "Tank", Enable: true, Period: 1}
	quit := make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- c.Run(tc, quit) }()

	want := []string{"temperature controller Tank"}
	// Once the loop is watched, an hour without a beat counts as stalled.
	waitFor(t, "loop is watched", func() bool {
		clock.advance(time.Hour)
		return reflect.DeepEqual(registry.Stalled(), want)
	})
	// The next check beats at the advanced time, so the loop is alive again.
	waitFor(t, "loop beats after a check", func() bool {
		return len(registry.Stalled()) == 0
	})

	close(quit)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	clock.advance(time.Hour)
	if s := registry.Stalled(); len(s) != 0 {
		t.Fatalf("an exited loop is still watched: %v", s)
	}
}
