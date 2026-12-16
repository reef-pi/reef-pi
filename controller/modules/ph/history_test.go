package ph

import (
	"testing"

	"github.com/reef-pi/reef-pi/controller"
)

func TestDisabledProbeHistoryAfterRestart(t *testing.T) {
	c := setupPHController(t)
	defer c.c.Store().Close()
	p, err := c.repo.Create(Probe{Name: "ADC", Period: 5})
	if err != nil {
		t.Fatal(err)
	}
	empty, err := c.repo.Create(Probe{Name: "Unused", Period: 5})
	if err != nil {
		t.Fatal(err)
	}
	c.statsMgr.Initialize(p.ID)
	c.statsMgr.Update(p.ID, controller.NewObservation(-32768))
	if err := c.Update(p.ID, p); err != nil {
		t.Fatal(err)
	}
	c.Stop()

	next := New(true, c.c)
	if err := next.Setup(); err != nil {
		t.Fatal(err)
	}
	next.Start()
	defer next.Stop()
	for id, want := range map[string]int{p.ID: 1, empty.ID: 0} {
		s, err := next.Readings(id)
		if err != nil || len(s.Current) != want {
			t.Errorf("probe %s: want %d samples, got %v, error %v", id, want, s.Current, err)
		}
	}
}
