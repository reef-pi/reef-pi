package main

import (
	"context"
	"errors"
	"strconv"
	"sync"
	"time"
)

func validEdges(values []string, pulses int) bool {
	if len(values) != 2*pulses {
		return false
	}
	for i, x := range values {
		if x != []string{"1", "0"}[i%2] {
			return false
		}
	}
	return true
}

// Exercise is independent of read-only capacity measurement. Arm two waves,
// then execute concurrent flush routines. Never reuse user-provided jobs.
func (a *api) exercise(ctx context.Context, pid int, dir string, owner uint32, n int) (err error) {
	if n < 1 || n > 32 {
		return unsafeGraph
	}
	if err = a.setup(dir, owner, n, false); err != nil {
		return err
	}
	g, err := a.inventory()
	if err != nil {
		return err
	}
	defer func() {
		stopErr := a.stop(dir, owner)
		off, idleErr := a.idle(dir, owner)
		err = errors.Join(err, stopErr, idleErr)
		if stopErr == nil && idleErr == nil {
			emit(map[string]int{"verified_off": off})
		}
	}()
	due := time.Now().Add(time.Duration(5+n/4) * time.Second).Truncate(time.Second)
	var macros []string
	for i := 0; i < n; i++ {
		name := nameAt(i)
		_, eq, e := g.resolve(name, stateFile(dir, i))
		if e != nil || eq == "" {
			return unsafeGraph
		}
		for k, suffix := range []string{" A", " B"} {
			for _, job := range g.timers {
				if job.Name != name+suffix {
					continue
				}
				if time.Until(due) < time.Second || ctx.Err() != nil {
					return errors.New("arming deadline")
				}
				at := due.Add(time.Duration(k) * 3 * time.Second)
				body := timer(job.Name, eq)
				body.Enable = new(true)
				body.Hour = strconv.Itoa(at.Hour())
				body.Minute = strconv.Itoa(at.Minute())
				body.Second = strconv.Itoa(at.Second())
				if e = a.call("POST", "timers/"+id(job.Id), body, nil); e != nil {
					return e
				}
			}
		}
		if i%2 == 0 {
			for _, m := range g.macros {
				if m.Name == name+" flush" && id(m.Id) != "" {
					macros = append(macros, id(m.Id))
				}
			}
		}
	}
	if len(macros) != (n+1)/2 {
		return unsafeGraph
	}
	edges := make([][]string, n)
	var drift []float64
	observe := func(end time.Time) error {
		next := time.Now()
		for time.Now().Before(end) {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if time.Now().After(next) {
				if _, e := inspect(pid, dir); e != nil {
					return e
				}
				next = time.Now().Add(time.Second)
			}
			for i, series := range edges {
				bit := read(stateFile(dir, i))
				if bit == "" {
					continue
				} // a file write can briefly expose an empty file
				last := "0"
				if len(series) > 0 {
					last = series[len(series)-1]
				}
				if bit != last {
					if bit == "1" && len(series) < 4 {
						drift = append(drift, float64(time.Since(due.Add(time.Duration(len(series)/2)*3*time.Second)))/1e6)
					}
					edges[i] = append(series, bit)
				}
			}
			time.Sleep(60 * time.Millisecond)
		}
		return nil
	}
	if err = observe(due.Add(5 * time.Second)); err != nil {
		return err
	}
	for _, v := range edges {
		if !validEdges(v, 2) {
			return errors.New("timer edges incomplete")
		}
	}
	var wg sync.WaitGroup
	failures := make(chan error, len(macros))
	for _, key := range macros {
		wg.Go(func() { failures <- a.call("POST", "macros/"+key+"/run", struct{}{}, nil) })
	}
	err = observe(time.Now().Add(2 * time.Second))
	wg.Wait()
	close(failures)
	for e := range failures {
		if e != nil {
			return e
		}
	}
	if err != nil {
		return err
	}
	for i, v := range edges {
		if !validEdges(v, 2+(1-i%2)) {
			return errors.New("macro edges incomplete")
		}
	}
	emit(map[string]any{"sampled_timer_starts": len(drift), "onset_ms": percentiles(drift), "macro_calls": len(macros)})
	return nil
}
