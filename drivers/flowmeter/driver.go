package flowmeter

import (
	"fmt"
	"io"
	"strings"
	"sync"

	"github.com/reef-pi/reef-pi/hal"
)

type driver struct {
	meta  hal.Metadata
	pins  map[int]*meter
	order []int
}

func (d *driver) Metadata() hal.Metadata { return d.meta }

func (d *driver) Close() error {
	var errs []string
	for _, m := range d.pins {
		if err := m.Close(); err != nil {
			errs = append(errs, err.Error())
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("closing flow meter lines: %s", strings.Join(errs, "; "))
	}
	return nil
}

func (d *driver) AnalogInputPins() []hal.AnalogInputPin {
	pins := make([]hal.AnalogInputPin, 0, len(d.order))
	for _, gpio := range d.order {
		pins = append(pins, d.pins[gpio])
	}
	return pins
}

// AnalogInputPin returns the meter on the given GPIO number.
func (d *driver) AnalogInputPin(gpio int) (hal.AnalogInputPin, error) {
	m, ok := d.pins[gpio]
	if !ok {
		return nil, fmt.Errorf("no flow meter on GPIO %d; this driver watches GPIO %s", gpio, d.pinList())
	}
	return m, nil
}

func (d *driver) Pins(cap hal.Capability) ([]hal.Pin, error) {
	if cap != hal.AnalogInput {
		return nil, fmt.Errorf("unsupported capability:%s", cap.String())
	}
	pins := make([]hal.Pin, 0, len(d.order))
	for _, gpio := range d.order {
		pins = append(pins, d.pins[gpio])
	}
	return pins, nil
}

func (d *driver) pinList() string {
	s := make([]string, len(d.order))
	for i, g := range d.order {
		s[i] = fmt.Sprint(g)
	}
	return strings.Join(s, ", ")
}

// meter is one flow meter on one GPIO line.
type meter struct {
	gpio    int
	factor  float64
	counter *counter

	mu         sync.Mutex
	line       io.Closer
	calibrator hal.Calibrator
}

func (m *meter) Name() string { return fmt.Sprintf("GP%d flow", m.gpio) }
func (m *meter) Number() int  { return m.gpio }

func (m *meter) Close() error {
	m.mu.Lock()
	line := m.line
	m.line = nil
	m.mu.Unlock()
	if line == nil {
		return nil
	}
	return line.Close()
}

// Value returns the average flow rate over the window in liters per minute.
func (m *meter) Value() (float64, error) {
	return m.counter.frequency() / m.factor, nil
}

func (m *meter) Measure() (float64, error) {
	v, err := m.Value()
	if err != nil {
		return 0, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.calibrator.Calibrate(v), nil
}

func (m *meter) Calibrate(points []hal.Measurement) error {
	cal, err := hal.CalibratorFactory(points)
	if err != nil {
		return err
	}
	m.mu.Lock()
	m.calibrator = cal
	m.mu.Unlock()
	return nil
}
