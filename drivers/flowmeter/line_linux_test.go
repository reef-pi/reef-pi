//go:build linux

package flowmeter

import (
	"testing"

	"github.com/warthog618/go-gpiocdev"
)

func TestSeqnoHandlerCountsDroppedEvents(t *testing.T) {
	pulses := 0
	h := seqnoHandler(func() { pulses++ })
	for _, seq := range []uint32{1, 2, 3, 7, 8} {
		h(gpiocdev.LineEvent{LineSeqno: seq})
	}
	if pulses != 8 {
		t.Fatalf("expected 8 pulses including 3 dropped events, got %d", pulses)
	}
}
