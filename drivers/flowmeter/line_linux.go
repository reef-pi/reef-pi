//go:build linux

package flowmeter

import (
	"io"

	"github.com/warthog618/go-gpiocdev"

	"github.com/reef-pi/reef-pi/rpi/gpiochip"
)

// eventBufferSize is the kernel's per-line edge queue (default 16, max 1024).
// At 1 kHz it absorbs about a second of delay in reef-pi before any edge is
// dropped.
const eventBufferSize = 1024

// gpioRequester watches a Raspberry Pi GPIO line for falling edges. Hall
// effect flow meters pull the signal line low once per pulse.
func gpioRequester(gpio int, pullUp bool, onPulse func()) (io.Closer, error) {
	opts := []gpiocdev.LineReqOption{
		gpiocdev.WithConsumer("reef-pi-flow-meter"),
		gpiocdev.WithFallingEdge,
		gpiocdev.WithEventBufferSize(eventBufferSize),
		gpiocdev.WithEventHandler(seqnoHandler(onPulse)),
	}
	if pullUp {
		opts = append(opts, gpiocdev.WithPullUp)
	}
	return gpiocdev.RequestLine(gpiochip.Header(), gpio, opts...)
}

// seqnoHandler counts one pulse per edge event. If the kernel queue
// overflowed, it drops the oldest events but keeps numbering them, so a gap
// in LineSeqno is counted as that many missed pulses and the total stays
// exact. Events for one line are delivered from a single goroutine.
func seqnoHandler(onPulse func()) gpiocdev.EventHandler {
	var last uint32
	return func(evt gpiocdev.LineEvent) {
		if last != 0 && evt.LineSeqno > last+1 {
			for missed := evt.LineSeqno - last - 1; missed > 0; missed-- {
				onPulse()
			}
		}
		last = evt.LineSeqno
		onPulse()
	}
}
