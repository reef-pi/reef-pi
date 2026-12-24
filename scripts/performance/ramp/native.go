package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type sample struct {
	UnixMS                               int64
	Ticks, RSSKiB, AvailableKiB, DiskMiB int64
	Start                                string
	Celsius                              float64
	Throttle                             string
	WriteBytes                           *int64
}

func read(path string) string { b, _ := os.ReadFile(path); return strings.Trim(string(b), " \n\x00") }
func cmd(bin string, args ...string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	b, e := exec.CommandContext(ctx, bin, args...).Output()
	if e != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
func number(s string) int64 { v, _ := strconv.ParseInt(s, 10, 64); return v }
func metric(text, key string) int64 {
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, key+":") {
			fields := strings.Fields(line)
			if len(fields) > 1 {
				return number(fields[1])
			}
		}
	}
	return -1
}
func inspect(pid int, dir string) (sample, error) {
	s := sample{UnixMS: time.Now().UnixMilli()}
	base := fmt.Sprintf("/proc/%d/", pid)
	f := strings.Fields(read(base + "stat"))
	if len(f) < 24 || f[1] != "(reef-pi)" {
		return s, errors.New("controller unavailable")
	}
	s.Ticks = number(f[13]) + number(f[14])
	s.RSSKiB = number(f[23]) * int64(os.Getpagesize()) / 1024
	s.Start = f[21]
	if n := metric(read(base+"io"), "write_bytes"); n >= 0 {
		s.WriteBytes = &n
	}
	s.AvailableKiB = metric(read("/proc/meminfo"), "MemAvailable")
	var fs syscall.Statfs_t
	if e := syscall.Statfs(dir, &fs); e != nil {
		return s, e
	}
	s.DiskMiB = int64(fs.Bavail) * int64(fs.Bsize) >> 20
	s.Celsius = float64(number(read("/sys/class/thermal/thermal_zone0/temp"))) / 1000
	if s.AvailableKiB < 32000 || s.DiskMiB < 24 || s.Celsius >= 78 {
		return s, errors.New("resource threshold")
	}
	if read("/proc/device-tree/model") != "" {
		if s.Celsius <= 0 {
			return s, errors.New("temperature unavailable")
		}
		s.Throttle = cmd("vcgencmd", "get_throttled")
		if strings.HasPrefix(s.Throttle, "throttled=0x") {
			v, e := strconv.ParseUint(strings.TrimPrefix(s.Throttle, "throttled=0x"), 16, 32)
			if e != nil || v&15 != 0 {
				return s, errors.New("active throttle")
			}
		} else {
			alarms, _ := filepath.Glob("/sys/class/hwmon/hwmon*/in0_lcrit_alarm")
			if len(alarms) == 0 {
				return s, errors.New("no voltage alarm")
			}
			for _, p := range alarms {
				if read(p) != "0" {
					return s, errors.New("voltage alarm")
				}
			}
			s.Throttle = "voltage alarm clear only"
		}
	}
	return s, nil
}

func emit(v any) { _ = json.NewEncoder(os.Stdout).Encode(v) }

type receipt struct {
	Trial       string
	CancelCause string `json:",omitempty"`
	Result
	Passed     bool
	CPUPercent float64
	Samples    []sample
}

func measure(ctx context.Context, a *api, p Profile, pid int, dir string, owner uint32) error {
	if !p.valid() {
		return errors.New("invalid rate profile")
	}
	req, e := a.workload()
	if e != nil {
		return e
	}
	hz := number(cmd("getconf", "CLK_TCK"))
	if hz < 1 {
		return errors.New("clock ticks unavailable")
	}
	first, e := inspect(pid, dir)
	if e != nil {
		return e
	}
	passed := false
	for _, rate := range p.Rates {
		row, err := trial(ctx, "read", pid, dir, first, hz, p, rate, req, nil)
		if err != nil {
			return err
		}
		passed = row.Passed
		if !passed {
			break
		}
	}
	before, e := inspect(pid, dir)
	if e != nil {
		return e
	}
	time.Sleep(2 * time.Second)
	after, e := inspect(pid, dir)
	if e != nil || after.Start != first.Start {
		return errors.New("idle check failed")
	}
	for i := range routes {
		if err := req(i); err != nil {
			return err
		}
	}
	n, e := a.idle(dir, owner)
	if e != nil {
		return e
	}
	emit(map[string]any{"off": n, "idle": after, "idleTicks": after.Ticks - before.Ticks})
	if !passed {
		return errors.New("stage threshold")
	}
	return nil
}

func trial(ctx context.Context, label string, pid int, dir string, first sample, hz int64, p Profile, rate int, req func(int) error, exercise func(context.Context) error) (receipt, error) {
	c, cancel := context.WithCancel(ctx)
	var row receipt
	row.Trial = fmt.Sprintf("%d-%s", time.Now().UnixNano(), label)
	done := make(chan error, 1)
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			s, e := inspect(pid, dir)
			if e != nil || s.Start != first.Start {
				cancel()
				done <- errors.New("process or resource guard")
				return
			}
			row.Samples = append(row.Samples, s)
			select {
			case <-c.Done():
				done <- nil
				return
			case <-ticker.C:
			}
		}
	}()
	activity := make(chan error, 1)
	if exercise != nil {
		go func() {
			err := exercise(c)
			if err != nil {
				cancel()
			}
			activity <- err
		}()
	} else {
		activity <- nil
	}
	row.Result = stage(c, rate, p.Inflight, time.Duration(p.Seconds)*time.Second, req, nil)
	activityErr := <-activity
	cancel()
	guardErr := <-done
	if len(row.Samples) > 0 {
		start, last := row.Samples[0], row.Samples[len(row.Samples)-1]
		if last.UnixMS > start.UnixMS {
			row.CPUPercent = 100000 * float64(last.Ticks-start.Ticks) / float64(hz*(last.UnixMS-start.UnixMS))
		}
	}
	err := errors.Join(activityErr, guardErr, ctx.Err())
	if ctx.Err() != nil {
		row.CancelCause = ctx.Err().Error()
	} else if guardErr != nil {
		row.CancelCause = "resource guard"
	} else if activityErr != nil {
		row.CancelCause = "exercise failed"
	}
	row.Passed = err == nil && row.pass(p)
	emit(row)
	return row, err
}
