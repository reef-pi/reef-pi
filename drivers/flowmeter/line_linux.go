//go:build linux

package flowmeter

import (
	"io"

	"github.com/warthog618/go-gpiocdev"
)

const gpioChip = "gpiochip0"

// gpioRequester watches a Raspberry Pi GPIO line for falling edges. Hall
// effect flow meters pull the signal line low once per pulse.
func gpioRequester(gpio int, pullUp bool, onPulse func()) (io.Closer, error) {
	opts := []gpiocdev.LineReqOption{
		gpiocdev.WithConsumer("reef-pi-flow-meter"),
		gpiocdev.WithFallingEdge,
		gpiocdev.WithEventHandler(func(gpiocdev.LineEvent) { onPulse() }),
	}
	if pullUp {
		opts = append(opts, gpiocdev.WithPullUp)
	}
	return gpiocdev.RequestLine(gpioChip, gpio, opts...)
}
