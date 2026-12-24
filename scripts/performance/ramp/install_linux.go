package main

import (
	"context"
	"fmt"
	gpio "github.com/warthog618/go-gpiocdev"
	"strconv"
	"strings"
)

func (a *api) nativeJob(ctx context.Context, pid int, j job) error {
	var s struct{ Capabilities map[string]bool }
	if e := a.call("GET", "settings", nil, &s); e != nil {
		return e
	}
	if !s.Capabilities["equipment"] || s.Capabilities["dev_mode"] {
		return unsafeGraph
	}
	chip, e := gpio.NewChip("gpiochip0")
	if e != nil {
		return e
	}
	defer chip.Close()
	models := map[string]string{"Raspberry Pi 4 Model B Rev 1.2": "pinctrl-bcm2711", "Raspberry Pi 3 Model B Rev 1.2": "pinctrl-bcm2835", "Raspberry Pi 5 Model B Rev 1.0": "pinctrl-rp1", "Raspberry Pi 3 Model A Plus Rev 1.0": "pinctrl-bcm2835", "Raspberry Pi Zero W Rev 1.1": "pinctrl-bcm2835"}
	if chip.Label == "" || models[read("/proc/device-tree/model")] != chip.Label {
		return unsafeGraph
	}
	pin := j.UnwiredBCM
	verify := func(driven bool) bool {
		if _, err := inspect(pid, "/var/lib/reef-pi"); err != nil {
			return false
		}
		line, err := chip.LineInfo(pin)
		if err != nil || line.Name != fmt.Sprintf("GPIO%d", pin) {
			return false
		}
		if !padLow(cmd("pinctrl", "get", strconv.Itoa(pin)), pin, driven) {
			return false
		}
		if driven {
			return line.Used && line.Consumer == fmt.Sprintf("gpiocdev-%d", pid)
		}
		return !line.Used && line.Consumer == ""
	}
	apply := j.Action == "native-install"
	if err := a.installNative(ctx, pin, candidate(pin), apply, verify); err != nil {
		return err
	}
	emit(map[string]any{"bcm": pin, "installed": apply, "low": true})
	return nil
}

// Output status may include a drive field before the pull setting.
// Parse the pad level after the separator and ignore the human-readable comment.
func padLow(line string, pin int, driven bool) bool {
	status, _, _ := strings.Cut(line, "//")
	config, level, ok := strings.Cut(status, "|")
	f := strings.Fields(config)
	if !ok || strings.TrimSpace(level) != "lo" || len(f) < 3 || f[0] != fmt.Sprintf("%d:", pin) {
		return false
	}
	if driven {
		return f[1] == "op"
	}
	return f[1] == "ip"
}
