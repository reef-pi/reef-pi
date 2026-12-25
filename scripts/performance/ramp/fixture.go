package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"

	"github.com/reef-pi/reef-pi/controller/api/gen"
)

const tag = "Lab3452 "

var roles = []string{"Wave pump", "Skimmer", "Return", "Heater", "Chiller", "Refugium", "Feeder", "UV"}
var unsafeGraph = errors.New("unexpected tagged graph")

func safeDriver(kind string, params map[string]any, path string) bool {
	return kind == "file-digital" && params["Path"] == path
}
func nameAt(i int) string { return fmt.Sprintf("%s%02d %s (Virtual)", tag, i+1, roles[i%len(roles)]) }
func stateFile(dir string, i int) string {
	return filepath.Join(dir, fmt.Sprintf("virtual-ramp-3452-%02d.state", i))
}
func checkFile(path string, owner uint32, allowMissing bool) error {
	info, err := os.Lstat(path)
	if allowMissing && os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	sys := info.Sys().(*syscall.Stat_t)
	if !info.Mode().IsRegular() || info.Mode()&0022 != 0 || sys.Uid != owner || sys.Nlink != 1 || info.Size() != 1 {
		return unsafeGraph
	}
	b, e := os.ReadFile(path)
	if e != nil || string(b) != "0" {
		return errors.New("virtual output not OFF")
	}
	return nil
}

type graph struct {
	drivers   []gen.Driver
	outlets   []gen.Outlet
	equipment []gen.Equipment
	timers    []gen.TimerJob
	macros    []gen.Macro
}

func (a *api) inventory() (*graph, error) {
	g := new(graph)
	for route, rows := range map[string]any{"drivers": &g.drivers, "outlets": &g.outlets, "equipment": &g.equipment, "timers": &g.timers, "macros": &g.macros} {
		if err := a.call("GET", route, nil, rows); err != nil {
			return nil, err
		}
	}
	return g, nil
}
func id(p *string) string {
	if p != nil {
		if n, e := strconv.Atoi(*p); e == nil && n > 0 {
			return *p
		}
	}
	return ""
}
func timer(name, eq string) gen.TimerJob {
	return gen.TimerJob{Name: name, Type: "equipment", Enable: new(false), Month: "*", Day: "*", Week: "*", Hour: "*", Minute: "*", Second: "0", Target: map[string]any{"id": eq, "on": true, "revert": true, "duration": 1}}
}
func macro(name, eq string) gen.Macro {
	step := func(on bool) map[string]any {
		return map[string]any{"type": "equipment", "config": map[string]any{"id": eq, "on": on}}
	}
	return gen.Macro{Name: name, Steps: &[]map[string]any{step(true), {"type": "wait", "config": map[string]any{"duration": 1}}, step(false)}}
}

// Resolve every reference by the expected name and backing driver, never by
// prefix or a remembered numeric ID alone.
func (g *graph) resolve(name, path string) (string, string, error) {
	driver, out, eq := "", "", ""
	for _, v := range g.drivers {
		if v.Name != name {
			continue
		}
		if driver != "" || v.Parameters == nil || !safeDriver(v.Type, *v.Parameters, path) || id(v.Id) == "" {
			return "", "", unsafeGraph
		}
		driver = id(v.Id)
	}
	for _, v := range g.outlets {
		if v.Name != name+"-0" && (driver == "" || v.Driver != driver) {
			continue
		}
		if driver == "" || v.Driver != driver || v.Name != name+"-0" || out != "" || id(v.Id) == "" || v.Pin == nil || *v.Pin != 0 || v.Reverse == nil || *v.Reverse {
			return "", "", unsafeGraph
		}
		out = id(v.Id)
	}
	for _, v := range g.equipment {
		if v.Name != name && (out == "" || v.Outlet != out) {
			continue
		}
		if out == "" || v.Outlet != out || v.Name != name || eq != "" || id(v.Id) == "" {
			return "", "", unsafeGraph
		}
		eq = id(v.Id)
	}
	return out, eq, nil
}

// addOutlet gives a driver created just now its outlet, unless the controller
// already did. Controllers since reef-pi#3466 leave that to the caller.
func (a *api) addOutlet(name string) error {
	g, err := a.inventory()
	if err != nil {
		return err
	}
	driver := ""
	for _, d := range g.drivers {
		if d.Name == name {
			driver = id(d.Id)
		}
	}
	if driver == "" {
		return unsafeGraph
	}
	for _, o := range g.outlets {
		if o.Driver == driver || o.Name == name+"-0" {
			return nil // the next pass checks it
		}
	}
	return a.call("PUT", "outlets", gen.Outlet{Name: name + "-0", Driver: driver, Pin: new(0), Reverse: new(false)}, nil)
}

func (a *api) setup(dir string, owner uint32, n int, create bool) error {
	// Work in layers. Each pass re-reads server assigned IDs.
	for layer := 0; layer < 4; layer++ {
		g, err := a.inventory()
		if err != nil {
			return err
		}
		for i := 0; i < n; i++ {
			name, path := nameAt(i), stateFile(dir, i)
			out, eq, err := g.resolve(name, path)
			if err != nil {
				return err
			}
			if layer == 0 {
				if err := checkFile(path, owner, create && eq == ""); err != nil {
					return err
				}
				if out == "" {
					if !create {
						return unsafeGraph
					}
					for _, d := range g.drivers {
						if d.Name == name {
							return unsafeGraph
						}
					}
					if _, err := os.Lstat(path); !os.IsNotExist(err) {
						return unsafeGraph
					}
					err = a.call("PUT", "drivers", gen.Driver{Name: name, Type: "file-digital", Config: map[string]string{"Path": path}}, nil)
					if err != nil {
						return err
					}
					if err = a.addOutlet(name); err != nil {
						return err
					}
				}
				continue
			}
			if out == "" {
				return unsafeGraph
			}
			if layer == 1 && eq == "" && create {
				if err := a.call("PUT", "equipment", gen.Equipment{Name: name, Outlet: out, StayOffOnBoot: new(true)}, nil); err != nil {
					return err
				}
				continue
			}
			if eq == "" {
				return unsafeGraph
			}
			if layer < 2 {
				continue
			}
			for _, suffix := range []string{" A", " B"} {
				want := timer(name+suffix, eq)
				found := false
				for _, v := range g.timers {
					if v.Name != want.Name {
						continue
					}
					target, ok := v.Target.(map[string]any)
					if found || !ok || v.Type != "equipment" || target["id"] != eq || id(v.Id) == "" || v.Enable == nil {
						return unsafeGraph
					}
					if *v.Enable {
						return errors.New("tagged timer enabled, run stop first")
					}
					found = true
				}
				if !found {
					if !create || layer == 3 {
						return unsafeGraph
					}
					if err := a.call("PUT", "timers", want, nil); err != nil {
						return err
					}
				}
			}
			if i%2 == 0 {
				want := macro(name+" flush", eq)
				found := false
				for _, v := range g.macros {
					if v.Name == want.Name {
						if found || v.Steps == nil || len(*v.Steps) != 3 {
							return unsafeGraph
						}
						for j, s := range *v.Steps {
							c, ok := s["config"].(map[string]any)
							if !ok || s["type"] != (*want.Steps)[j]["type"] {
								return unsafeGraph
							}
							if j == 1 {
								if fmt.Sprint(c["duration"]) != "1" {
									return unsafeGraph
								}
							} else if c["id"] != eq || c["on"] != (j == 0) {
								return unsafeGraph
							}
						}
						found = true
					}
				}
				if !found {
					if !create || layer == 3 {
						return unsafeGraph
					}
					if err := a.call("PUT", "macros", want, nil); err != nil {
						return err
					}
				}
			}
			if err := checkFile(path, owner, false); err != nil {
				return err
			}
		}
	}
	return nil
}

func (a *api) stop(dir string, owner uint32) error {
	g, e := a.inventory()
	if e != nil {
		return e
	}
	var failures []error
	for i := 0; i < 32; i++ {
		name, path := nameAt(i), stateFile(dir, i)
		_, eq, e := g.resolve(name, path)
		if e != nil {
			failures = append(failures, e)
			continue
		}
		if eq == "" {
			continue
		}
		for _, v := range g.timers {
			if v.Name != name+" A" && v.Name != name+" B" {
				continue
			}
			target, ok := v.Target.(map[string]any)
			if !ok || target["id"] != eq || v.Type != "equipment" || id(v.Id) == "" {
				failures = append(failures, unsafeGraph)
				continue
			}
			if v.Enable != nil && *v.Enable {
				failures = append(failures, a.call("POST", "timers/"+id(v.Id), timer(v.Name, eq), nil))
			}
		}
		failures = append(failures, a.call("POST", "equipment/"+eq+"/control", map[string]bool{"on": false}, nil), checkFile(path, owner, false))
	}
	return errors.Join(failures...)
}
func (a *api) idle(dir string, owner uint32) (int, error) {
	g, e := a.inventory()
	if e != nil {
		return 0, e
	}
	n := 0
	for _, v := range g.timers {
		if strings.HasPrefix(v.Name, tag) && (v.Enable == nil || *v.Enable) {
			return 0, unsafeGraph
		}
	}
	for _, v := range g.equipment {
		if !strings.HasPrefix(v.Name, tag) {
			continue
		}
		if v.On == nil || *v.On {
			return 0, unsafeGraph
		}
		matched := false
		for i := 0; i < 32; i++ {
			if v.Name == nameAt(i) {
				path := stateFile(dir, i)
				_, eq, err := g.resolve(v.Name, path)
				if err != nil || eq == "" {
					return 0, unsafeGraph
				}
				if err = checkFile(path, owner, false); err != nil {
					return 0, err
				}
				n++
				matched = true
				break
			}
		}
		if !matched {
			return 0, unsafeGraph
		}
	}
	return n, nil
}
