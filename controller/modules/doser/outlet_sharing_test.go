package doser_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/modules/doser"
	"github.com/reef-pi/reef-pi/controller/modules/equipment"
	"github.com/reef-pi/reef-pi/controller/storage"
)

// newSharingModules loads the doser and equipment modules on one controller,
// each able to look the other up, with outlets "1" and "2".
func newSharingModules(t *testing.T) (*doser.Controller, *equipment.Controller) {
	t.Helper()
	var d *doser.Controller
	var e *equipment.Controller
	con, err := controller.TestControllerWithSubsystems(func(name string) (controller.Subsystem, error) {
		switch name {
		case storage.DoserBucket:
			return d, nil
		case storage.EquipmentBucket:
			return e, nil
		}
		return nil, fmt.Errorf("subsystem %s not loaded", name)
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	outlets := con.DM().Outlets()
	if err := outlets.Setup(); err != nil {
		t.Fatal(err)
	}
	for i, name := range []string{"return", "ferts"} {
		if err := outlets.Create(connectors.Outlet{Name: name, Pin: 23 + i, Driver: "rpi"}); err != nil {
			t.Fatal(err)
		}
	}
	e = equipment.New(con)
	if err := e.Setup(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(e.Stop)
	d, err = doser.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := d.Setup(); err != nil {
		t.Fatal(err)
	}
	return d, e
}

func relayPumpOn(name, outlet string) doser.Pump {
	return doser.Pump{
		Name:   name,
		Type:   doser.RelayType,
		Outlet: outlet,
		Regiment: doser.DosingRegiment{
			Duration: 10,
			Schedule: doser.Schedule{Second: "0", Minute: "0", Hour: "11", Day: "*", Month: "*", Week: "*"},
		},
	}
}

func expectRefused(t *testing.T, what string, err error, want string) {
	t.Helper()
	if err == nil {
		t.Fatalf("%s: expected it to be refused", what)
	}
	if !strings.Contains(err.Error(), want) {
		t.Fatalf("%s: got %q, want it to name %q", what, err, want)
	}
}

func pumpID(t *testing.T, d *doser.Controller, name string) string {
	t.Helper()
	pumps, err := d.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range pumps {
		if p.Name == name {
			return p.ID
		}
	}
	t.Fatalf("no pump %s", name)
	return ""
}

// A dose switches its outlet off when it ends, so a relay pump must not share
// an outlet with equipment (it would switch a return pump off) or with
// another doser, whichever of them was saved first.
func TestRelayPumpAndEquipmentDoNotShareAnOutlet(t *testing.T) {
	d, e := newSharingModules(t)

	if err := e.Create(equipment.Equipment{Name: "Return", Outlet: "1"}); err != nil {
		t.Fatal(err)
	}
	expectRefused(t, "relay pump on the equipment's outlet",
		d.Create(relayPumpOn("Kalk", "1")), "equipment 'Return'")

	if err := d.Create(relayPumpOn("Ferts", "2")); err != nil {
		t.Fatalf("relay pump on a free outlet: %v", err)
	}
	expectRefused(t, "equipment on the doser's outlet",
		e.Create(equipment.Equipment{Name: "Heater", Outlet: "2"}), "doser 'Ferts'")
	expectRefused(t, "another relay pump on the doser's outlet",
		d.Create(relayPumpOn("Kalk", "2")), "doser 'Ferts'")

	ferts := pumpID(t, d, "Ferts")
	kept := relayPumpOn("Ferts", "2")
	kept.Regiment.Duration = 20
	if err := d.Update(ferts, kept); err != nil {
		t.Fatalf("editing a relay pump that keeps its outlet: %v", err)
	}
	expectRefused(t, "moving the relay pump onto the equipment's outlet",
		d.Update(ferts, relayPumpOn("Ferts", "1")), "equipment 'Return'")

	eqs, err := e.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(eqs) != 1 {
		t.Fatalf("expected only the return pump to be saved, got %+v", eqs)
	}
	ret := eqs[0]
	ret.Outlet = "2"
	expectRefused(t, "moving the equipment onto the doser's outlet",
		e.Update(ret.ID, ret), "doser 'Ferts'")

	if err := d.Delete(ferts); err != nil {
		t.Fatal(err)
	}
	if err := e.Update(ret.ID, ret); err != nil {
		t.Fatalf("equipment onto an outlet the doser no longer uses: %v", err)
	}
}
