package ato

import (
	"testing"
	"time"
)

func TestUnconfirmedOff(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	p := &alertPump{}
	c.c = alertController{Controller: c.c, pump: p}
	defer c.Stop()
	if err := c.Create(ATO{Name: "test", OneShot: true, Control: true, Period: 60, Pump: "1", Inlet: "1"}); err != nil {
		t.Fatal(err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	p.fail.Store(true)
	if c.On("1", false) == nil {
		t.Fatal("lost OFF failure")
	}
	a, err := c.Get("1")
	if err != nil || !a.Enable {
		t.Fatal("prematurely disabled", err)
	}
	list, err := c.List()
	if err != nil || len(list) != 1 || !list[0].Enable {
		t.Fatal(list, err)
	}
	if c.On("1", true) == nil {
		t.Fatal("accepted ON")
	}
	if c.StopWithError() == nil || c.workers.Count() != 0 {
		t.Fatal("silent shutdown failure or leaked worker")
	}
	n := p.off.Load()
	go func() { time.Sleep(150 * time.Millisecond); p.fail.Store(false) }()
	if err := c.StopWithError(); err != nil {
		t.Fatal(err)
	}
	if p.off.Load() < n+2 || p.on.Load() != 0 {
		t.Fatal("expected OFF retries only")
	}
	a, err = c.Get("1")
	if err != nil || a.Enable {
		t.Fatal("unresolved after successful OFF", err)
	}
}
