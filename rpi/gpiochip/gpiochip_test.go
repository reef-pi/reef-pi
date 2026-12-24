package gpiochip

import (
	"errors"
	"testing"
)

func TestFindByLabel(t *testing.T) {
	labels := map[string]string{
		"gpiochip0":  "pinctrl-rp1",
		"gpiochip10": "gpio-brcmstb@107d508500",
		"gpiochip11": "gpio-brcmstb@107d508520",
	}
	lookup := func(n string) (string, error) {
		l, ok := labels[n]
		if !ok {
			return "", errors.New("no such chip")
		}
		return l, nil
	}
	if got := find([]string{"gpiochip10", "gpiochip0", "gpiochip11"}, lookup); got != "gpiochip0" {
		t.Fatalf("Pi 5 header chip: got %s", got)
	}

	labels = map[string]string{"gpiochip0": "gpio-brcmstb@107d508500", "gpiochip4": "pinctrl-rp1"}
	if got := find([]string{"gpiochip0", "gpiochip4"}, lookup); got != "gpiochip4" {
		t.Fatalf("early Pi 5 kernel numbering: got %s", got)
	}

	labels = map[string]string{"gpiochip0": "pinctrl-bcm2711", "gpiochip1": "raspberrypi-exp-gpio"}
	if got := find([]string{"gpiochip1", "gpiochip0"}, lookup); got != "gpiochip0" {
		t.Fatalf("Pi 4 header chip: got %s", got)
	}
}

func TestFindFallsBack(t *testing.T) {
	lookup := func(string) (string, error) { return "gpio-mockup", nil }
	if got := find([]string{"gpiochip3"}, lookup); got != Fallback {
		t.Fatalf("expected fallback, got %s", got)
	}
	if got := find(nil, lookup); got != Fallback {
		t.Fatalf("expected fallback with no chips, got %s", got)
	}
}
