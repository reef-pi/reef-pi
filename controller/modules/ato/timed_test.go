package ato

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller/modules/timer"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestTimerRevertOwnership(t *testing.T) {
	for _, mode := range []string{"expiry", "stop", "replace"} {
		t.Run(mode, func(t *testing.T) {
			c := setupATOController(t)
			defer c.c.Store().Close()
			defer c.Stop()
			if err := c.Create(ATO{Name: "test", Period: 60, OneShot: true, Inlet: "1"}); err != nil {
				t.Fatal(err)
			}
			on := mode != "stop"
			target, err := json.Marshal(timer.Trigger{ID: "1", On: on, Revert: true, Duration: 1})
			if err != nil {
				t.Fatal(err)
			}
			job, err := timer.NewSubSystemRunner(timer.Job{Type: storage.ATOBucket, Target: target}, macroATOController{Controller: c.c, ato: c})
			if err != nil {
				t.Fatal(err)
			}
			done := make(chan struct{})
			go func() { defer close(done); job.Run() }()
			deadline := time.Now().Add(2 * time.Second)
			for {
				c.lifecycleMu.Lock()
				armed := c.reverts["1"] != nil
				c.lifecycleMu.Unlock()
				if armed {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("timer never armed")
				}
				time.Sleep(time.Millisecond)
			}
			switch mode {
			case "stop":
				c.Stop()
				c.Start()
			case "replace":
				for _, b := range []bool{false, true} {
					if err := c.On("1", b); err != nil {
						t.Fatal(err)
					}
				}
			}
			select {
			case <-done:
			case <-time.After(3 * time.Second):
				t.Fatal("timer stalled")
			}
			a, err := c.Get("1")
			if err != nil || a.Enable != (mode == "replace") {
				t.Fatal(mode, a, err)
			}
		})
	}
}
