package shelly

import (
	"errors"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

func TestShelly1(t *testing.T) {
	d, err := NewShelly1("127.0.0.1", true)
	if err != nil {
		t.Error(err)
	}
	if d.Metadata().Name == "" {
		t.Error("HAL metadata should not have empty name")
	}

	d1 := d.(hal.DigitalOutputDriver)

	if len(d1.DigitalOutputPins()) != 1 {
		t.Error("Expected exactly two output pin")
	}
	pin, err := d1.DigitalOutputPin(0)
	if err != nil {
		t.Error(err)
	}
	if written(t, pin) != false {
		t.Error("Expected initial state to be false")
	}
	if err := pin.Write(true); err != nil {
		t.Error(err)
	}
}

// written returns the state a latch-only output last wrote. Such a driver
// cannot ask the device, so LastState must say so.
func written(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if !errors.Is(err, hal.ErrStateNotReported) {
		t.Fatalf("LastState error = %v, want ErrStateNotReported", err)
	}
	return on
}
