package temperature

import (
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/modules/equipment"
)

// recordingEquipment records every equipment switch the temperature
// controller asks for.
type recordingEquipment struct {
	controller.Subsystem
	calls []string
}

func (r *recordingEquipment) On(id string, on bool) error {
	state := "off"
	if on {
		state = "on"
	}
	r.calls = append(r.calls, id+":"+state)
	return nil
}

type recordingEquipmentController struct {
	controller.Controller
	equipment *recordingEquipment
}

func (c recordingEquipmentController) Subsystem(name string) (controller.Subsystem, error) {
	if name == equipment.Bucket {
		return c.equipment, nil
	}
	return c.Controller.Subsystem(name)
}

// A failed sensor read must leave the heater and cooler as they are. Heaters
// carry their own thermostat, so switching one off because reef-pi could not
// read its probe is riskier than leaving it alone.
func TestReadFailureLeavesHeaterAndCoolerAlone(t *testing.T) {
	c := setupTempController(t)
	defer c.c.Store().Close()
	rec := &recordingEquipment{}
	c.c = recordingEquipmentController{Controller: c.c, equipment: rec}
	c.devMode = false

	tc := &TC{
		ID:      "read-failure",
		Name:    "ReadFailure",
		Enable:  true,
		Control: true,
		Heater:  "1",
		Cooler:  "2",
		Sensor:  "28-missing",
		Min:     24,
		Max:     26,
	}
	if _, err := c.Check(tc); err == nil {
		t.Fatal("expected an error for a missing sensor")
	}
	if len(rec.calls) != 0 {
		t.Fatalf("read failure switched equipment %v; want no change", rec.calls)
	}
}
