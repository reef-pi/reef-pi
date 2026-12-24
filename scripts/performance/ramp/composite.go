package main

import (
	"context"
	"errors"
	"strings"
	"time"
)

type counts struct{ Equipment, Timers, Macros int }

func (g *graph) tagged() counts {
	var n counts
	for _, x := range g.equipment {
		if strings.HasPrefix(x.Name, tag) {
			n.Equipment++
		}
	}
	for _, x := range g.timers {
		if strings.HasPrefix(x.Name, tag) {
			n.Timers++
		}
	}
	for _, x := range g.macros {
		if strings.HasPrefix(x.Name, tag) {
			n.Macros++
		}
	}
	return n
}

// Each trial has the same offered schedule. Inventory size varies by board.
// Control measures scheduler overhead without issuing any HTTP requests.
func (a *api) composite(ctx context.Context, pid int, dir string, owner uint32, n int) error {
	if n < 1 || n > 32 {
		return unsafeGraph
	}
	g, err := a.inventory()
	if err != nil {
		return err
	}
	actual := g.tagged()
	emit(actual)
	if actual != (counts{n, 2 * n, (n + 1) / 2}) {
		return unsafeGraph
	}
	if err = a.setup(dir, owner, n, false); err != nil {
		return err
	}
	req, err := a.workload()
	if err != nil {
		return err
	}
	hz := number(cmd("getconf", "CLK_TCK"))
	if hz < 1 {
		return errors.New("clock ticks unavailable")
	}
	first, err := inspect(pid, dir)
	if err != nil {
		return err
	}
	p := Profile{Rates: []int{20}, Seconds: 20, Inflight: 4, LimitMS: 150, LossPct: 2}
	var failed bool
	for _, label := range []string{"control", "read-1", "read-2", "mixed"} {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		request := req
		var exercise func(context.Context) error
		switch label {
		case "control":
			request = func(int) error { return nil }
		case "mixed":
			exercise = func(c context.Context) error { return a.exercise(c, pid, dir, owner, min(n, 8)) }
		}
		row, runErr := trial(ctx, label, pid, dir, first, hz, p, p.Rates[0], request, exercise)
		off, idleErr := a.idle(dir, owner)
		emit(map[string]any{"trial": row.Trial, "final_off": off})
		if runErr != nil || idleErr != nil || off != n {
			return errors.Join(runErr, idleErr, errors.New("trial incomplete"))
		}
		if row.Sent != row.Completed {
			return errors.New("read failures")
		}
		if !row.Passed {
			failed = true
		}
		time.Sleep(2 * time.Second)
		s, e := inspect(pid, dir)
		if e != nil || s.Start != first.Start {
			return errors.New("idle guard failed")
		}
		for i := range routes {
			if err := req(i); err != nil {
				return err
			}
		}
	}
	if failed {
		return errors.New("trial threshold exceeded")
	}
	return nil
}
