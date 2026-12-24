//go:build linux

// Command gpio probes the production Raspberry Pi digital driver in isolation.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/reef-pi/reef-pi/hal"
	rpi "github.com/reef-pi/reef-pi/rpi/hal"
	gpio "github.com/warthog618/go-gpiocdev"
)

const pi4 = "Raspberry Pi 4 Model B Rev 1.2"

type permit struct {
	Model, Chip     string
	BCM, Pulses     int
	Unwired, Unused bool
}

func (p permit) valid() bool {
	return p.Model == pi4 && p.Chip == "pinctrl-bcm2711" && p.BCM == 17 && p.Pulses >= 1 && p.Pulses <= 5 && p.Unwired && p.Unused
}
func pulse(ctx context.Context, n int, write func(bool) error, observe func(bool) error, period time.Duration) (err error) {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err = write(false); err != nil {
		return err
	}
	defer func() { err = errors.Join(err, write(false)) }()
	if err = observe(false); err != nil {
		return err
	}
	for i := 0; i < n; i++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err = write(true); err != nil {
			return err
		}
		if err = observe(true); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(period / 10):
		}
		if err = write(false); err != nil {
			return err
		}
		if err = observe(false); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(period):
		}
	}
	return nil
}
func query(name string, args ...string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 250*time.Millisecond)
	defer cancel()
	b, e := exec.CommandContext(ctx, name, args...).Output()
	if e != nil {
		return ""
	}
	return strings.Join(strings.Fields(string(b)), " ")
}
func run(ctx context.Context, p permit) (err error) {
	model, e := os.ReadFile("/proc/device-tree/model")
	if e != nil {
		return e
	}
	chip, e := gpio.NewChip("gpiochip0")
	if e != nil {
		return e
	}
	defer chip.Close()
	p.Model = strings.TrimRight(string(model), "\x00\n")
	p.Chip = chip.Label
	info, e := chip.LineInfo(17)
	if e != nil {
		return e
	}
	pad := func() string { return query("pinctrl", "get", "17") }
	before := pad()
	fmt.Printf("model=%s chip=%s name=%s used=%t pad=%s\n", p.Model, p.Chip, info.Name, info.Used, before)
	if p.Pulses == 0 {
		return nil
	}
	if !p.valid() || info.Name != "GPIO17" || info.Used || info.Consumer != "" || before != "17: ip pd | lo // GPIO17 = input" {
		return errors.New("unsafe line or inventory")
	}
	healthy := func() bool {
		temp, e := os.ReadFile("/sys/class/thermal/thermal_zone0/temp")
		var t int
		_, parse := fmt.Sscan(string(temp), &t)
		return e == nil && parse == nil && t > 0 && t < 75000 && query("vcgencmd", "get_throttled") == "throttled=0x0"
	}
	if !healthy() {
		return errors.New("health gate")
	}
	driver, e := rpi.RpiFactory().NewDriver(map[string]any{"Dev Mode": false, "Frequency": 200}, nil)
	if e != nil {
		return e
	}
	defer func() {
		err = errors.Join(err, driver.Close())
		after, e := chip.LineInfo(17)
		if e != nil || after.Used || pad() != before || !healthy() {
			err = errors.Join(err, errors.New("release or recovery unverified"))
		}
	}()
	out, e := driver.(hal.DigitalOutputDriver).DigitalOutputPin(17)
	if e != nil {
		return e
	}
	return pulse(ctx, p.Pulses, out.Write, func(high bool) error {
		level := " | lo "
		if high {
			level = " | hi "
		}
		got := pad()
		if !strings.HasPrefix(got, "17: op ") || !strings.Contains(got, level) {
			return errors.New("pad mismatch")
		}
		if !high && !healthy() {
			return errors.New("health guard")
		}
		fmt.Println("verified_high=", high)
		return nil
	}, time.Second)
}
func main() {
	p := permit{BCM: 17}
	flag.BoolVar(&p.Unwired, "confirmed-unwired", false, "physically inspected isolated BCM17 with no external load")
	flag.BoolVar(&p.Unused, "confirmed-unused", false, "verified no configured consumer or shared function")
	flag.IntVar(&p.Pulses, "pulses", 0, "zero audits only, otherwise 1-5")
	flag.Parse()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
	defer stop()
	if err := run(ctx, p); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
