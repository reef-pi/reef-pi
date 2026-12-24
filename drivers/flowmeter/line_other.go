//go:build !linux

package flowmeter

import (
	"fmt"
	"io"
)

func gpioRequester(gpio int, _ bool, _ func()) (io.Closer, error) {
	return nil, fmt.Errorf("flow meter on GPIO %d needs Linux GPIO support; enable Dev Mode on this system", gpio)
}
