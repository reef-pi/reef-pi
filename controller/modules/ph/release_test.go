package ph

import (
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller"
)

type switchLog struct {
	mu    sync.Mutex
	state map[string]bool
}

func (s *switchLog) Setup() error                                { return nil }
func (s *switchLog) LoadAPI(chi.Router)                          {}
func (s *switchLog) Start()                                      {}
func (s *switchLog) Stop()                                       {}
func (s *switchLog) InUse(string, string) ([]string, error)      { return nil, nil }
func (s *switchLog) GetEntity(string) (controller.Entity, error) { return nil, nil }
func (s *switchLog) On(id string, b bool) error {
	s.mu.Lock()
	s.state[id] = b
	s.mu.Unlock()
	return nil
}
func (s *switchLog) isOn(id string) bool { s.mu.Lock(); defer s.mu.Unlock(); return s.state[id] }

func TestReleasedEquipmentIsSwitchedOff(t *testing.T) {
	for name, release := range map[string]func(c *Controller, p Probe) error{
		"delete": func(c *Controller, p Probe) error { return c.Delete(p.ID) },
		"disable": func(c *Controller, p Probe) error {
			p.Enable = false
			return c.Update(p.ID, p)
		},
		"move": func(c *Controller, p Probe) error {
			p.DownerEq = "other-co2"
			return c.Update(p.ID, p)
		},
	} {
		t.Run(name, func(t *testing.T) {
			eq := &switchLog{state: map[string]bool{}}
			con, err := controller.TestControllerWithSubsystems(func(string) (controller.Subsystem, error) { return eq, nil })
			if err != nil {
				t.Fatal(err)
			}
			defer con.Store().Close()
			c := New(true, con)
			if err := c.Setup(); err != nil {
				t.Fatal(err)
			}
			c.pollerRunner = func(_ Probe, quit <-chan struct{}) error { <-quit; return nil }
			defer c.Stop()
			if err := c.Create(Probe{Name: "tank", Enable: true, Control: true, Period: 1, Min: 7.8, Max: 8.3, DownerEq: "co2"}); err != nil {
				t.Fatal(err)
			}
			eq.On("co2", true) // the loop had opened the CO2 solenoid
			probes, err := c.List()
			if err != nil || len(probes) != 1 {
				t.Fatal(probes, err)
			}
			if err := release(c, probes[0]); err != nil {
				t.Fatal(err)
			}
			if eq.isOn("co2") {
				t.Fatal("CO2 solenoid still on after its probe let go of it")
			}
		})
	}
}

// fixedReading replaces the dev probe's reading.
type fixedReading float64

func (f fixedReading) Calibrate(float64) float64 { return float64(f) }

// Hysteresis keeps the equipment on when the reading enters the range, which
// is also when a one-shot run ends.
func TestOneShotLeavesEquipmentOff(t *testing.T) {
	eq := &switchLog{state: map[string]bool{}}
	con, err := controller.TestControllerWithSubsystems(func(string) (controller.Subsystem, error) { return eq, nil })
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	c := New(true, con)
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	defer c.Stop()
	read := func(v float64) {
		c.Lock()
		defer c.Unlock()
		c.calibrators["1"] = fixedReading(v)
	}
	waitFor := func(what string, cond func() bool) {
		t.Helper()
		for deadline := time.Now().Add(5 * time.Second); !cond(); time.Sleep(20 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("timed out waiting for", what)
			}
		}
	}
	read(9)
	if err := c.Create(Probe{Name: "tank", Enable: true, OneShot: true, Control: true, Period: 1,
		Min: 7.8, Max: 8.3, Hysteresis: 0.2, DownerEq: "co2"}); err != nil {
		t.Fatal(err)
	}
	waitFor("CO2 on", func() bool { return eq.isOn("co2") })
	read(8.2)
	waitFor("one-shot to finish", func() bool { p, err := c.Get("1"); return err == nil && !p.Enable })
	if eq.isOn("co2") {
		t.Fatal("CO2 still on after the one-shot run ended")
	}
}
