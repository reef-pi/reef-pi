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
		fields := strings.Fields(cmd("pinctrl", "get", strconv.Itoa(pin)))
		if len(fields) < 5 || fields[0] != fmt.Sprintf("%d:", pin) || fields[3] != "|" || fields[4] != "lo" {
			return false
		}
		if driven {
			return fields[1] == "op" && line.Used && line.Consumer == fmt.Sprintf("gpiocdev-%d", pid)
		}
		return fields[1] == "ip" && !line.Used && line.Consumer == ""
	}
	apply := j.Action == "native-install"
	if err := a.installNative(ctx, pin, candidate(pin), apply, verify); err != nil {
		return err
	}
	emit(map[string]any{"bcm": pin, "installed": apply, "low": true})
	return nil
}
