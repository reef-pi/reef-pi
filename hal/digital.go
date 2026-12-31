package hal

import "errors"

// ErrStateNotReported is returned by LastState when the driver cannot ask the
// device for its state. The bool is then the state reef-pi last wrote, which
// says nothing about a change made outside reef-pi.
var ErrStateNotReported = errors.New("output state is not reported by the device")

// InputPin represents an input pin with a single digital input
// value.
type DigitalInputPin interface {
	Pin
	// Read returns whether this input is logical high (true) or low (false)
	Read() (bool, error)
}

type DigitalInputDriver interface {
	Driver
	DigitalInputPins() []DigitalInputPin
	DigitalInputPin(int) (DigitalInputPin, error)
}

type DigitalOutputPin interface {
	Pin
	Write(state bool) error
	// LastState returns whether the output is on. A driver that asks the
	// device returns its answer, or an error when the device does not answer.
	// A driver that cannot ask returns the state it last wrote together with
	// ErrStateNotReported.
	LastState() (bool, error)
}

// DeviceStateReader marks an output pin whose LastState asks the device over
// the network and keeps no state shared with Write, so a caller may read it
// while a write runs. The pins of other drivers return a state they keep in
// memory, and must not be read while Write runs.
type DeviceStateReader interface {
	ReadsDeviceState()
}

type DigitalOutputDriver interface {
	Driver
	DigitalOutputPins() []DigitalOutputPin
	DigitalOutputPin(int) (DigitalOutputPin, error)
}
