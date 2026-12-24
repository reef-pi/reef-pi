//go:build linux

// Command observe samples BCM17 without requesting or reconfiguring the line.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"

	gpio "github.com/warthog618/go-gpiocdev"
)

type receipt struct {
	Samples    int
	HighMS     []int64
	MaxGapMS   int64
	Final      string
	last, rise time.Duration
}

func (r *receipt) add(now time.Duration, status string) error {
	raw, _, _ := strings.Cut(status, "//")
	left, right, ok := strings.Cut(raw, "|")
	f := strings.Fields(left)
	level := strings.TrimSpace(right)
	if !ok || len(f) < 3 || f[0] != "17:" || f[1] != "op" || (level != "hi" && level != "lo") || (r.Samples == 0 && level != "lo") {
		return errors.New("unexpected BCM17 mode or level")
	}
	if r.Samples > 0 && (now-r.last).Milliseconds() > r.MaxGapMS {
		r.MaxGapMS = (now - r.last).Milliseconds()
	}
	if level != r.Final {
		if level == "hi" {
			r.rise = now
		} else if r.Final == "hi" {
			r.HighMS = append(r.HighMS, (now - r.rise).Milliseconds())
		}
		fmt.Fprintln(os.Stderr, now.Milliseconds(), level)
	}
	r.last = now
	r.Final = level
	r.Samples++
	return nil
}
func (r receipt) complete(n int) bool { return r.Final == "lo" && len(r.HighMS) == n }

func read(name string, args ...string) string {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	b, err := exec.CommandContext(ctx, name, args...).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
func run(r *receipt, d time.Duration, n int) error {
	if d < time.Second || d > 100*time.Second || n < 0 || n > 3 {
		return errors.New("require 1–100 seconds and 0–3 expected pulses")
	}
	c, err := gpio.NewChip("gpiochip0")
	if err != nil {
		return err
	}
	defer c.Close()
	pid := read("systemctl", "show", "reef-pi", "-p", "MainPID", "--value")
	health := func() bool {
		l, e := c.LineInfo(17)
		return e == nil && l.Used && l.Name == "GPIO17" && pid != "" && pid != "0" && l.Consumer == "gpiocdev-"+pid && read("systemctl", "show", "reef-pi", "-p", "MainPID", "--value") == pid && read("vcgencmd", "get_throttled") == "throttled=0x0"
	}
	start := time.Now()
	for time.Since(start) < d {
		if r.Samples%100 == 0 && !health() {
			return errors.New("ownership or power check failed")
		}
		status := read("pinctrl", "get", "17")
		if err := r.add(time.Since(start), status); err != nil {
			return err
		}
		time.Sleep(40 * time.Millisecond)
	}
	if !health() || !r.complete(n) {
		return errors.New("verify service, pulse count and final LOW independently")
	}
	return nil
}
func main() {
	d := flag.Duration("duration", 30*time.Second, "observation window")
	n := flag.Int("expect", 0, "expected complete HIGH intervals")
	flag.Parse()
	var r receipt
	err := run(&r, *d, *n)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if json.NewEncoder(os.Stdout).Encode(r) != nil {
		os.Exit(1)
	}
}
