// Package gpiochip finds the GPIO character device that drives the
// Raspberry Pi 40-pin header.
//
// The header is gpiochip0 on current kernels for every model, but early
// Raspberry Pi 5 kernels (before about 6.6.45) exposed it as gpiochip4, and
// chip numbers are assigned in probe order. Matching on the chip label keeps
// reef-pi working on any of them.
package gpiochip

import "sync"

// Fallback is used when no chip with a known header label is found.
const Fallback = "gpiochip0"

// HeaderLabels are the labels of the chips behind the 40-pin header:
// RP1 on Pi 5, 500 and CM5, BCM2711 on Pi 4, 400 and CM4, BCM2835 on
// Pi 1, 2, 3 and Zero.
var HeaderLabels = []string{"pinctrl-rp1", "pinctrl-bcm2711", "pinctrl-bcm2835"}

var (
	once   sync.Once
	header string
)

// Header returns the name of the header GPIO chip, looked up once.
func Header() string {
	once.Do(func() { header = find(chips(), label) })
	return header
}

// find returns the first chip whose label matches HeaderLabels, preferring
// labels in their listed order, or Fallback.
func find(names []string, label func(string) (string, error)) string {
	labels := make(map[string]string, len(names))
	for _, n := range names {
		l, err := label(n)
		if err != nil {
			continue
		}
		labels[l] = n
	}
	for _, want := range HeaderLabels {
		if n, ok := labels[want]; ok {
			return n
		}
	}
	return Fallback
}
