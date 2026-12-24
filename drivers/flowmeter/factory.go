// Package flowmeter is a reef-pi driver for pulse output (hall effect) water
// flow meters wired to Raspberry Pi GPIO pins. Each meter shows up as an
// analog input whose value is the flow rate in liters per minute.
package flowmeter

import (
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/hal"
)

const (
	pinsParam    = "GPIO Pins"
	factorParam  = "Calibration Factor"
	windowParam  = "Window Seconds"
	pullUpParam  = "Pull Up"
	devModeParam = "Dev Mode"

	maxWindowSeconds = 300
)

type factory struct {
	meta       hal.Metadata
	parameters []hal.ConfigParameter
	requester  lineRequester
	now        func() time.Time
}

var (
	flowFactory *factory
	once        sync.Once
)

// Factory returns a singleton flow meter driver factory.
func Factory() hal.DriverFactory {
	once.Do(func() {
		flowFactory = newFactory(gpioRequester, time.Now)
	})
	return flowFactory
}

func newFactory(r lineRequester, now func() time.Time) *factory {
	return &factory{
		meta: hal.Metadata{
			Name:         "flow-meter",
			Description:  "Pulse output (hall effect) water flow meters on Raspberry Pi GPIO pins. Reads liters per minute.",
			Capabilities: []hal.Capability{hal.AnalogInput},
		},
		parameters: []hal.ConfigParameter{
			{Name: pinsParam, Type: hal.String, Order: 0, Default: "17"},
			{Name: factorParam, Type: hal.String, Order: 1, Default: "7.5"},
			{Name: windowParam, Type: hal.Integer, Order: 2, Default: 5},
			{Name: pullUpParam, Type: hal.Boolean, Order: 3, Default: false},
			{Name: devModeParam, Type: hal.Boolean, Order: 4, Default: false},
		},
		requester: r,
		now:       now,
	}
}

func (f *factory) Metadata() hal.Metadata               { return f.meta }
func (f *factory) GetParameters() []hal.ConfigParameter { return f.parameters }

type config struct {
	pins    []int
	factors []float64
	window  time.Duration
	pullUp  bool
	devMode bool
}

func (f *factory) ValidateParameters(parameters map[string]interface{}) (bool, map[string][]string) {
	_, failures := parse(parameters)
	return len(failures) == 0, failures
}

func parse(parameters map[string]interface{}) (config, map[string][]string) {
	failures := make(map[string][]string)
	fail := func(k, msg string) { failures[k] = append(failures[k], msg) }
	var c config

	if s, ok := stringParam(parameters, pinsParam, fail); ok {
		seen := make(map[int]bool)
		for _, part := range splitList(s) {
			n, err := strconv.Atoi(part)
			if err != nil {
				fail(pinsParam, fmt.Sprintf("%q is not a GPIO number.", part))
				continue
			}
			if n < 2 || n > 27 {
				fail(pinsParam, fmt.Sprintf("GPIO %d is not a usable Raspberry Pi GPIO pin (2 to 27).", n))
				continue
			}
			if seen[n] {
				fail(pinsParam, fmt.Sprintf("GPIO %d is listed more than once.", n))
				continue
			}
			seen[n] = true
			c.pins = append(c.pins, n)
		}
		if len(c.pins) == 0 && len(failures[pinsParam]) == 0 {
			fail(pinsParam, pinsParam+" needs at least one GPIO number, such as 17 or 17,27.")
		}
	}

	if s, ok := stringParam(parameters, factorParam, fail); ok {
		for _, part := range splitList(s) {
			v, err := strconv.ParseFloat(part, 64)
			if err != nil || v <= 0 {
				fail(factorParam, fmt.Sprintf("%q is not a positive number.", part))
				continue
			}
			c.factors = append(c.factors, v)
		}
		switch {
		case len(c.factors) == 0 && len(failures[factorParam]) == 0:
			fail(factorParam, factorParam+" needs a number, such as 7.5, or one number per pin.")
		case len(failures[factorParam]) == 0 && len(c.pins) > 0 && len(c.factors) != 1 && len(c.factors) != len(c.pins):
			fail(factorParam, fmt.Sprintf("Give one calibration factor for all pins or one per pin: %d pins but %d factors.", len(c.pins), len(c.factors)))
		}
	}

	if v, ok := parameters[windowParam]; ok {
		n, ok := hal.ConvertToInt(v)
		if !ok || n < 1 || n > maxWindowSeconds {
			fail(windowParam, fmt.Sprintf("%s must be a whole number from 1 to %d. %v was received.", windowParam, maxWindowSeconds, v))
		} else {
			c.window = time.Duration(n) * time.Second
		}
	} else {
		fail(windowParam, windowParam+" is required parameter, but was not received.")
	}

	c.pullUp = boolParam(parameters, pullUpParam, fail)
	c.devMode = boolParam(parameters, devModeParam, fail)
	return c, failures
}

func stringParam(parameters map[string]interface{}, k string, fail func(string, string)) (string, bool) {
	v, ok := parameters[k]
	if !ok {
		fail(k, k+" is required parameter, but was not received.")
		return "", false
	}
	switch t := v.(type) {
	case string:
		return t, true
	case float64, int:
		// The UI may send a single number for a single pin or factor.
		return fmt.Sprint(t), true
	}
	fail(k, fmt.Sprint(k, " is not a string. ", v, " was received."))
	return "", false
}

// boolParam reads an optional boolean, defaulting to false.
func boolParam(parameters map[string]interface{}, k string, fail func(string, string)) bool {
	v, ok := parameters[k]
	if !ok {
		return false
	}
	b, ok := v.(bool)
	if !ok {
		fail(k, fmt.Sprint(k, " is not a boolean. ", v, " was received."))
	}
	return b
}

func splitList(s string) []string {
	var out []string
	for _, p := range strings.FieldsFunc(s, func(r rune) bool { return r == ',' || r == ' ' }) {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func (f *factory) NewDriver(parameters map[string]interface{}, _ interface{}) (hal.Driver, error) {
	c, failures := parse(parameters)
	if len(failures) > 0 {
		return nil, errors.New(hal.ToErrorString(failures))
	}
	req := f.requester
	if c.devMode {
		req = noopRequester
	}
	d := &driver{meta: f.meta, pins: make(map[int]*meter)}
	for i, gpio := range c.pins {
		factor := c.factors[0]
		if len(c.factors) > 1 {
			factor = c.factors[i]
		}
		cal, err := hal.CalibratorFactory(nil)
		if err != nil {
			return nil, err
		}
		m := &meter{
			gpio:       gpio,
			factor:     factor,
			counter:    newCounter(c.window, f.now),
			calibrator: cal,
		}
		line, err := req(gpio, c.pullUp, m.counter.pulse)
		if err != nil {
			d.Close()
			return nil, fmt.Errorf("flow meter can't watch GPIO %d: %w. Check that no inlet or other driver uses this pin", gpio, err)
		}
		m.line = line
		d.pins[gpio] = m
		d.order = append(d.order, gpio)
	}
	sort.Ints(d.order)
	return d, nil
}

var _ io.Closer = (*driver)(nil)
