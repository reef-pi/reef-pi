package ato

import (
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/modules/equipment"
	"github.com/reef-pi/reef-pi/controller/storage"
)

// equipmentController routes ATO pump commands to the real equipment
// subsystem, so a test can read the pump state the ATO left behind.
type equipmentController struct {
	controller.Controller
	eqs *equipment.Controller
}

func (e equipmentController) Subsystem(name string) (controller.Subsystem, error) {
	if name == storage.EquipmentBucket {
		return e.eqs, nil
	}
	return e.Controller.Subsystem(name)
}

func TestDisableOnUsageAlertStopsWorkerAndPump(t *testing.T) {
	ctrl := setupATOController(t)
	defer ctrl.c.Store().Close()
	eqs := equipment.New(ctrl.c)
	ctrl.c = equipmentController{Controller: ctrl.c, eqs: eqs}

	// The test inlet reads low, so the first check turns the pump on and
	// records one second of usage, which reaches Notify.Max.
	a := ATO{
		Name:           "usage-alert",
		Control:        true,
		Inlet:          "1",
		Pump:           "1",
		Period:         1,
		Enable:         true,
		DisableOnAlert: true,
		Notify:         Notify{Enable: true, Max: 1},
	}
	if err := ctrl.Create(a); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(5 * time.Second)
	for {
		got, err := ctrl.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		if !got.Enable {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("usage alert did not disable the ATO")
		}
		time.Sleep(10 * time.Millisecond)
	}

	stopped := make(chan struct{})
	go func() {
		ctrl.Stop()
		close(stopped)
	}()
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		pump, err := eqs.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		t.Fatalf("ATO worker did not exit after disable on alert; Stop is blocked, pump on: %v", pump.On)
	}
	pump, err := eqs.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	if pump.On {
		t.Fatal("pump left on after the ATO disabled itself on alert")
	}
}
