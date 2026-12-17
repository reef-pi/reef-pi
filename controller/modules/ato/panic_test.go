package ato

import (
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

type panicPump struct{ alertPump }

func (p *panicPump) On(_ string, b bool) error {
	if b {
		p.on.Add(1)
		panic("after ON")
	}
	if p.off.Add(1) == 1 {
		panic("first OFF")
	}
	return nil
}

type panicHost struct {
	controller.Controller
	p *panicPump
}

func (h panicHost) Subsystem(k string) (controller.Subsystem, error) {
	if k == storage.EquipmentBucket {
		return h.p, nil
	}
	return h.Controller.Subsystem(k)
}
func TestPanicShutsDownPump(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	p := &panicPump{}
	c.c = panicHost{c.c, p}
	if err := c.Create(ATO{Name: "test", Enable: true, OneShot: true, Control: true, Period: 1, Pump: "1", Inlet: "1"}); err != nil {
		t.Fatal(err)
	}
	until := time.Now().Add(5 * time.Second)
	for time.Now().Before(until) {
		a, err := c.repo.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		if !a.Enable && p.off.Load() == 2 && p.on.Load() == 1 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("panic did not disable after OFF retry")
}
