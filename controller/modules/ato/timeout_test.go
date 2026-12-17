package ato

import (
	"testing"
	"time"
)

func TestOneShotTimeout(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	p := &alertPump{}
	c.c = alertController{Controller: c.c, pump: p}
	a := ATO{Name: "deadline", OneShot: true, Control: true, Pump: "1", Inlet: "1", Period: 1, OneShotTimeout: -1}
	if c.Create(a) == nil {
		t.Fatal("negative timeout accepted")
	}
	a.OneShotTimeout = 2
	if err := c.Create(a); err != nil {
		t.Fatal(err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		got, err := c.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		if !got.Enable {
			if p.off.Load() != 1 || p.on.Load() != 1 {
				t.Fatal("unexpected commands", p.on.Load(), p.off.Load())
			}
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("low inlet extended deadline")
}
