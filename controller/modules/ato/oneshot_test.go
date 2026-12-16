package ato

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/modules/macro"
	"github.com/reef-pi/reef-pi/controller/storage"
)

// Regression test for #1356: turning on a one-shot ATO (e.g. from a macro step)
// must return immediately and leave a loop that can be stopped, instead of
// blocking the caller until the sensor reads full.
func TestOneShotOnDoesNotBlock(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()

	a := ATO{Name: "oneshot", Control: true, Inlet: "1", Period: 1, Pump: "1", OneShot: true, Enable: false}
	if err := c.Create(a); err != nil {
		t.Fatal("Failed to create ato:", err)
	}

	done := make(chan error, 1)
	go func() { done <- c.On("1", true) }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal("On returned error:", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("On(oneshot, true) blocked: one-shot loop must run in the background")
	}

	if c.workers.Count() != 1 {
		t.Fatal("one-shot loop was not registered, so it could never be stopped")
	}

	got, err := c.Get("1")
	if err != nil || !got.Enable {
		t.Fatalf("one-shot not visible: %+v %v", got, err)
	}
	list, err := c.List()
	if err != nil || len(list) != 1 || !list[0].Enable {
		t.Fatalf("one-shot list: %+v %v", list, err)
	}
	saved, err := c.repo.Get("1")
	if err != nil || saved.Enable {
		t.Fatal("command armed a fill across restart")
	}
	// Turning it off must stop the loop.
	if err := c.On("1", false); err != nil {
		t.Fatal(err)
	}
	if c.workers.Count() != 0 {
		t.Fatal("one-shot loop still registered after turning it off")
	}

	stopped := make(chan struct{})
	go func() { c.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		t.Fatal("Stop did not return: an ATO loop was left running")
	}
}

func TestDeleteAndResetStopLoop(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()

	a := ATO{Name: "loop", OneShot: true, Control: true, Inlet: "1", Period: 1, Pump: "1", Enable: true}
	if err := c.Create(a); err != nil {
		t.Fatal("Failed to create ato:", err)
	}
	if err := c.Reset("1"); err != nil {
		t.Fatal("Reset failed:", err)
	}
	if err := c.Delete("1"); err != nil {
		t.Fatal("Delete failed:", err)
	}
	n := c.workers.Count()
	if n != 0 {
		t.Fatalf("expected no running loops after delete, got %d", n)
	}

	stopped := make(chan struct{})
	go func() { c.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		t.Fatal("Stop did not return after Reset/Delete")
	}
}

type macroATOController struct {
	controller.Controller
	ato  *Controller
	next *alertPump
}

func (m macroATOController) Subsystem(name string) (controller.Subsystem, error) {
	switch name {
	case storage.ATOBucket:
		return m.ato, nil
	case storage.EquipmentBucket:
		return m.next, nil
	}
	return m.Controller.Subsystem(name)
}

func TestOneShotMacroAdvancesAndRepeatedTriggerKeepsWorker(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	a := ATO{Name: "fill", Control: true, Pump: "1", Inlet: "1", Period: 60, OneShot: true}
	if err := c.Create(a); err != nil {
		t.Fatal(err)
	}
	next := &alertPump{}
	m, err := macro.New(true, macroATOController{Controller: c.c, ato: c, next: next})
	if err != nil {
		t.Fatal(err)
	}
	steps := []macro.Step{
		{Type: storage.ATOBucket, Config: json.RawMessage(`{"id":"1","on":true}`)},
		{Type: storage.EquipmentBucket, Config: json.RawMessage(`{"id":"2","on":true}`)},
	}
	done := make(chan error, 1)
	go func() { done <- m.Run(macro.Macro{Steps: steps}, false) }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("macro blocked on sensor")
	}
	if next.on.Load() != 1 || c.workers.Count() != 1 {
		t.Fatal("macro did not advance while the ATO was active")
	}
	worker := c.shutdowns["1"]
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	if c.shutdowns["1"] != worker {
		t.Fatal("retrigger replaced active worker")
	}
	c.Stop()
	c.Start()
	if c.workers.Count() != 0 {
		t.Fatal("restart replayed one-shot command")
	}
}

func TestOneShotCompletion(t *testing.T) {
	for _, kind := range []string{"full", "sensor only", "read failure", "disable on alert"} {
		t.Run(kind, func(t *testing.T) {
			c := setupATOController(t)
			defer c.c.Store().Close()
			defer c.Stop()
			pump := &alertPump{}
			c.c = alertController{Controller: c.c, pump: pump, reported: make(chan string, 2)}
			a := ATO{Name: "fill", Control: true, Pump: "1", Inlet: "1", Period: 1, OneShot: true}
			switch kind {
			case "full":
				inlet, err := c.inlets.Get("1")
				if err != nil {
					t.Fatal(err)
				}
				inlet.Reverse = true
				if err := c.inlets.Update("1", inlet); err != nil {
					t.Fatal(err)
				}
			case "sensor only":
				a.Control = false
			case "read failure":
				a.Inlet = "missing"
			case "disable on alert":
				a.DisableOnAlert = true
				a.Notify = Notify{Enable: true, Max: 1}
			}
			if err := c.Create(a); err != nil {
				t.Fatal(err)
			}
			if err := c.On("1", true); err != nil {
				t.Fatal(err)
			}
			deadline := time.Now().Add(4 * time.Second)
			for {
				got, err := c.Get("1")
				if err != nil {
					t.Fatal(err)
				}
				if !got.Enable {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("one-shot did not finish")
				}
				time.Sleep(10 * time.Millisecond)
			}
			var on, off int32
			if a.Control {
				off = 1
			}
			if a.DisableOnAlert {
				on = 1
			}
			if pump.on.Load() != on || pump.off.Load() != off {
				t.Fatalf("ON=%d OFF=%d", pump.on.Load(), pump.off.Load())
			}
		})
	}
}

func TestOneShotEditCannotPersistTransientEnable(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	if err := c.Create(ATO{Name: "fill", Inlet: "1", Period: 60, OneShot: true}); err != nil {
		t.Fatal(err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	a, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	a.Name = "edited"
	if err := c.Update("1", a); err == nil {
		t.Fatal("saved a transient command as permanently enabled")
	}
	a.Enable = false
	if err := c.Update("1", a); err != nil {
		t.Fatal(err)
	}
	c.Stop()
	c.Start()
	got, err := c.Get("1")
	if err != nil || got.Enable || got.Name != "edited" || c.workers.Count() != 0 {
		t.Fatalf("unexpected saved state: %+v %v", got, err)
	}
}
