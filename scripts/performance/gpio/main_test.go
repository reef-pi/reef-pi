//go:build linux

package main

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestReject(t *testing.T) {
	good := permit{Model: pi4, Chip: "pinctrl-bcm2711", BCM: 17, Unwired: true, Unused: true, Pulses: 2}
	if !good.valid() {
		t.Fatal("valid fixture rejected")
	}
	for _, change := range []func(*permit){
		func(p *permit) { p.Model = "other" }, func(p *permit) { p.Unwired = false }, func(p *permit) { p.Unused = false }, func(p *permit) { p.Chip = "pinctrl-rp1" }, func(p *permit) { p.Pulses = 6 },
	} {
		p := good
		change(&p)
		if p.valid() {
			t.Fatal(p)
		}
	}
	for _, n := range []int{2, 3, 4, 10, 14, 18, 21} {
		p := good
		p.BCM = n
		if p.valid() {
			t.Fatal(n)
		}
	}
}

func TestCancelledLow(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var states []bool
	err := pulse(ctx, 2, func(v bool) error {
		states = append(states, v)
		if v {
			cancel()
		}
		return nil
	}, func(bool) error { return nil }, time.Second)
	if !errors.Is(err, context.Canceled) || len(states) != 3 || states[2] {
		t.Fatal(states, err)
	}
}
