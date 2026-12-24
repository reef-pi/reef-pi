package flowmeter

import "io"

// lineRequester starts watching a GPIO line and calls onPulse for every
// pulse edge. Closing the returned io.Closer releases the line.
type lineRequester func(gpio int, pullUp bool, onPulse func()) (io.Closer, error)

type noopLine struct{}

func (noopLine) Close() error { return nil }

func noopRequester(_ int, _ bool, _ func()) (io.Closer, error) {
	return noopLine{}, nil
}
