package main

import (
	"context"
	"fmt"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"slices"
)

func candidate(pin int) bool { return pin == 17 || pin >= 22 && pin <= 25 }

// Only process a single explicitly inspected BCM per host. No edits, deletes,
// control requests or automatic retry after a partial creation.
func (a *api) installNative(ctx context.Context, pin int, confirmed, apply bool, pad func(bool) bool) error {
	if !confirmed || !candidate(pin) || !pad(false) {
		return unsafeGraph
	}
	name := fmt.Sprintf("Lab GPIO %d %s", pin, map[int]string{17: "Return pump", 22: "Skimmer", 23: "Refugium", 24: "Circulation", 25: "Feeder"}[pin])
	var outlet string
	for step := 0; step < 3; step++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var ins []gen.Inlet
		var analog []gen.AnalogInput
		var jacks []gen.Jack
		var outs []gen.Outlet
		var eq []gen.Equipment
		for route, dst := range map[string]any{"inlets": &ins, "analog_inputs": &analog, "jacks": &jacks, "outlets": &outs, "equipment": &eq} {
			if e := a.call("GET", route, nil, dst); e != nil {
				return e
			}
		}
		for _, v := range ins {
			if v.Driver == "rpi" && (v.Pin == nil || *v.Pin == pin) {
				return unsafeGraph
			}
		}
		for _, v := range analog {
			if v.Driver == "rpi" && (v.Pin == nil || *v.Pin == pin) {
				return unsafeGraph
			}
		}
		for _, v := range jacks {
			if v.Driver == "rpi" && (v.Pins == nil || slices.Contains(*v.Pins, pin)) {
				return unsafeGraph
			}
		}
		found := false
		for _, v := range outs {
			if v.Name != name && (v.Driver != "rpi" || v.Pin != nil && *v.Pin != pin) {
				continue
			}
			if step == 0 || found || v.Name != name || v.Driver != "rpi" || v.Pin == nil || *v.Pin != pin || v.Reverse == nil || *v.Reverse || id(v.Id) == "" || step == 2 && outlet != id(v.Id) {
				return unsafeGraph
			}
			found = true
			outlet = id(v.Id)
		}
		if step > 0 && !found {
			return unsafeGraph
		}
		mapped := false
		for _, v := range eq {
			if v.Name != name && (outlet == "" || v.Outlet != outlet) {
				continue
			}
			if step != 2 || mapped || id(v.Id) == "" || v.Outlet != outlet || v.Name != name || v.On == nil || *v.On || v.StayOffOnBoot == nil || !*v.StayOffOnBoot {
				return unsafeGraph
			}
			mapped = true
		}
		if ctx.Err() != nil || !pad(step == 2) {
			return unsafeGraph
		}
		switch step {
		case 0:
			if !apply {
				return nil
			}
			if e := a.call("PUT", "outlets", gen.Outlet{Name: name, Driver: "rpi", Pin: &pin, Reverse: new(false)}, nil); e != nil {
				return e
			}
		case 1:
			if e := a.call("PUT", "equipment", gen.Equipment{Name: name, Outlet: outlet, On: new(false), StayOffOnBoot: new(true)}, nil); e != nil {
				return e
			}
		case 2:
			if !mapped {
				return unsafeGraph
			}
		}
	}
	return nil
}
