package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// Keep every raw stack and profile inside the disposable private directory.
func (a *api) capture(dir, name, path string) error {
	if a.base != "http://127.0.0.1:19346" {
		return unsafeGraph
	}
	req, e := http.NewRequest("GET", a.base+"/debug/pprof/"+path, nil)
	if e != nil {
		return e
	}
	req.Header.Set("Cookie", a.cookie)
	r, e := a.http.Do(req)
	if e != nil {
		return e
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("profile %s status %d", name, r.StatusCode)
	}
	f, e := os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	const limit = 16 << 20
	n, e := io.Copy(f, io.LimitReader(r.Body, limit))
	e = errors.Join(e, f.Close())
	if n == 0 || n >= limit {
		return errors.New("empty or oversized profile")
	}
	return e
}
func (a *api) snapshot(dir, phase string) error {
	for _, kind := range []string{"heap", "goroutine"} {
		path := kind + "?debug=1"
		if kind == "heap" {
			path += "&gc=1"
		}
		if e := a.capture(dir, phase+"-"+kind, path); e != nil {
			return e
		}
	}
	return nil
}
func (a *api) createNamed(route, name string, body any) (string, error) {
	var rows []struct{ ID, Name string }
	if e := a.call("GET", route, nil, &rows); e != nil {
		return "", e
	}
	for _, v := range rows {
		if v.Name == name {
			return "", unsafeGraph
		}
	}
	if e := a.call("PUT", route, body, nil); e != nil {
		return "", e
	}
	if e := a.call("GET", route, nil, &rows); e != nil {
		return "", e
	}
	for _, v := range rows {
		if v.Name == name && id(&v.ID) != "" {
			return v.ID, nil
		}
	}
	return "", unsafeGraph
}

// Only called after listener PID, development marker and fixture checks.
func (a *api) routine(dir string) (string, error) {
	g, e := a.inventory()
	if e != nil {
		return "", e
	}
	_, eq, e := g.resolve(nameAt(0), stateFile(dir, 0))
	if e != nil || eq == "" {
		return "", unsafeGraph
	}
	var tid string
	for _, v := range g.timers {
		if v.Name == nameAt(0)+" A" {
			tid = id(v.Id)
		}
	}
	if tid == "" {
		return "", unsafeGraph
	}
	nameGPIO := "Simulation circulation"
	out, e := a.createNamed("outlets", nameGPIO, gen.Outlet{Name: nameGPIO, Driver: "rpi", Pin: new(17), Reverse: new(false)})
	if e != nil {
		return "", e
	}
	digital, e := a.createNamed("equipment", nameGPIO, gen.Equipment{Name: nameGPIO, Outlet: out, StayOffOnBoot: new(true)})
	if e != nil {
		return "", e
	}
	var jacks [2]string
	for pin := range jacks {
		name := fmt.Sprintf("Simulation PWM %d", pin)
		jacks[pin], e = a.createNamed("jacks", name, gen.Jack{Name: name, Driver: "rpi", Pins: &[]int{pin}, Reverse: new(false)})
		if e != nil {
			return "", e
		}
	}
	light := "Simulation reef blue"
	lid, e := a.createNamed("lights", light, gen.Light{Name: light, Jack: &jacks[0], Enable: new(false), Channels: &map[string]any{"0": map[string]any{"name": "Blue", "manual": true, "max": 100, "value": 25, "pin": 0}}})
	if e != nil {
		return "", e
	}
	pump := "Simulation alkalinity"
	reg := map[string]any{"enable": false, "speed": 20, "duration": 1, "schedule": map[string]string{"second": "0", "minute": "0", "hour": "0", "day": "*", "month": "*", "week": "*"}}
	did, e := a.createNamed("doser/pumps", pump, gen.DoserPump{Name: pump, Jack: &jacks[1], Pin: new(1), Regiment: &reg})
	if e != nil {
		return "", e
	}
	var steps []map[string]any
	add := func(kind, key string, on bool) {
		steps = append(steps, map[string]any{"type": kind, "config": map[string]any{"id": key, "on": on}})
	}
	// Disable the synthetic timer. Never arm a recurring job during profiling.
	add("timers", tid, false)
	add("lightings", lid, true)
	add("equipment", eq, true)
	add("equipment", digital, true)
	add("doser", did, true)
	steps = append(steps, map[string]any{"type": "wait", "config": map[string]any{"duration": 1}})
	add("doser", did, false)
	add("equipment", eq, false)
	add("equipment", digital, false)
	add("lightings", lid, false)
	name := "Simulation maintenance"
	return a.createNamed("macros", name, gen.Macro{Name: name, Steps: &steps})
}

func (a *api) profileFixture(ctx context.Context, pid int, dir string, owner uint32, p Profile) (err error) {
	if !p.valid() || len(p.Rates) != 1 || p.Seconds < 3 {
		return errors.New("use one rate and at least three seconds")
	}
	out, err := os.MkdirTemp(dir, "profiles-")
	if err != nil {
		return err
	}
	key, err := a.routine(dir)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, a.stop(dir, owner)) }()
	if err = a.snapshot(out, "before"); err != nil {
		return err
	}
	for round := 1; round <= 2; round++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		prefix := fmt.Sprintf("cycle-%d", round)
		done := make(chan error, 2)
		go func() { done <- a.capture(out, prefix+".cpu", "profile?seconds=2") }()
		go func() { time.Sleep(500 * time.Millisecond); done <- a.snapshot(out, prefix) }()
		req, e := a.workload()
		if e != nil {
			return errors.Join(e, <-done, <-done)
		}
		result := make(chan Result, 1)
		go func() { result <- stage(ctx, p.Rates[0], p.Inflight, time.Duration(p.Seconds)*time.Second, req, nil) }()
		e = a.call("POST", "macros/"+key+"/run", struct{}{}, nil)
		row := <-result
		emit(row)
		if err = errors.Join(e, <-done, <-done, ctx.Err()); err != nil {
			return err
		}
		if !row.pass(p) {
			return errors.New("read threshold")
		}
		time.Sleep(time.Second)
		if _, err = inspect(pid, dir); err != nil {
			return err
		}
		n, e := a.idle(dir, owner)
		if e != nil {
			return e
		}
		if e := a.checkSimulation(); e != nil {
			return e
		}
		emit(map[string]int{"cycle": round, "off": n})
		if err = a.snapshot(out, prefix+"-recovery"); err != nil {
			return err
		}
	}
	return nil
}

func (a *api) checkSimulation() error {
	var equipment []gen.Equipment
	if e := a.call("GET", "equipment", nil, &equipment); e != nil {
		return e
	}
	var lights []gen.Light
	if e := a.call("GET", "lights", nil, &lights); e != nil {
		return e
	}
	for _, v := range equipment {
		if v.Name == "Simulation circulation" && v.On != nil && !*v.On && len(lights) == 1 && lights[0].Enable != nil && !*lights[0].Enable {
			return nil
		}
	}
	return unsafeGraph
}
