package ato

import (
	"testing"

	"github.com/reef-pi/reef-pi/controller/modules/equipment"
)

func TestBootAfterInterruptedFill(t *testing.T) {
	for _, tc := range []struct {
		name                   string
		macro, control, wantOn bool
	}{
		{"direct pump", false, true, false}, {"macro with matching ID", true, true, true}, {"sensor only", false, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := setupATOController(t)
			defer c.c.Store().Close()
			if err := c.Create(ATO{OneShot: true, Period: 1, Control: tc.control, IsMacro: tc.macro, Pump: "1", Inlet: "1"}); err != nil {
				t.Fatal(err)
			}
			// Simulate a lost process after the outlet was switched on but before OFF.
			if err := equipment.New(c.c).On("1", true); err != nil {
				t.Fatal(err)
			}
			rebooted := equipment.New(c.c)
			rebooted.Start()
			got, err := rebooted.Get("1")
			if err != nil || got.On != tc.wantOn || got.StayOffOnBoot {
				t.Fatalf("unexpected restored state %+v, %v", got, err)
			}
		})
	}
}
