package temperature

import (
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller"
)

// lockedEquipment is an equipment subsystem that remembers each switch and
// is safe to use from the controller's loops.
type lockedEquipment struct {
	mu    sync.Mutex
	state map[string]bool
}

func (r *lockedEquipment) Setup() error                           { return nil }
func (r *lockedEquipment) LoadAPI(chi.Router)                     {}
func (r *lockedEquipment) Start()                                 {}
func (r *lockedEquipment) Stop()                                  {}
func (r *lockedEquipment) InUse(string, string) ([]string, error) { return nil, nil }
func (r *lockedEquipment) GetEntity(string) (controller.Entity, error) {
	return nil, nil
}
func (r *lockedEquipment) On(id string, b bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.state[id] = b
	return nil
}
func (r *lockedEquipment) isOn(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.state[id]
}

func newLockedTempController(t *testing.T) (*Controller, *lockedEquipment) {
	t.Helper()
	eq := &lockedEquipment{state: map[string]bool{}}
	con, err := controller.TestControllerWithSubsystems(func(string) (controller.Subsystem, error) { return eq, nil })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	c, err := New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	return c, eq
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// The dev sensor starts near 78.5 F, below this range, so the loop heats.
func heatingTC() *TC {
	return &TC{Name: "Tank", Enable: true, Control: true, Heater: "heater", Min: 90, Max: 95, Period: 1}
}

func TestReleasedHeaterIsTurnedOff(t *testing.T) {
	for name, release := range map[string]func(c *Controller, tc *TC) error{
		"delete":  func(c *Controller, tc *TC) error { return c.Delete(tc.ID) },
		"disable": func(c *Controller, tc *TC) error { return c.On(tc.ID, false) },
		"move": func(c *Controller, tc *TC) error {
			moved := heatingTC()
			moved.Heater = "other-heater"
			return c.Update(tc.ID, moved)
		},
	} {
		t.Run(name, func(t *testing.T) {
			c, eq := newLockedTempController(t)
			tc := heatingTC()
			if err := c.Create(tc); err != nil {
				t.Fatal(err)
			}
			defer c.Stop()
			waitFor(t, "heater on", func() bool { return eq.isOn("heater") })
			if err := release(c, tc); err != nil {
				t.Fatal(err)
			}
			if eq.isOn("heater") {
				t.Fatal("heater still on after its controller let go of it")
			}
		})
	}
}

// A restart must not switch the heater off: it keeps its own thermostat
// while reef-pi is down.
func TestStopLeavesHeaterAlone(t *testing.T) {
	c, eq := newLockedTempController(t)
	if err := c.Create(heatingTC()); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "heater on", func() bool { return eq.isOn("heater") })
	c.Stop()
	if !eq.isOn("heater") {
		t.Fatal("Stop switched the heater off")
	}
}

func TestOnRestartsTheLoopWithoutTwoLoops(t *testing.T) {
	c, eq := newLockedTempController(t)
	tc := heatingTC()
	if err := c.Create(tc); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "heater on", func() bool { return eq.isOn("heater") })
	// A macro or timer "temperature on" step on an enabled controller.
	for i := 0; i < 3; i++ {
		if err := c.On(tc.ID, true); err != nil {
			t.Fatal(err)
		}
	}
	if n := c.workers.Count(); n != 1 {
		t.Fatalf("expected one loop, found %d", n)
	}
	c.Stop()
}
