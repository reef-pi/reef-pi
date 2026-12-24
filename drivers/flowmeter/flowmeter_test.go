package flowmeter

import (
	"errors"
	"io"
	"math"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/hal"
)

type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

type fakeLine struct{ closed bool }

func (l *fakeLine) Close() error { l.closed = true; return nil }

type fakeGPIO struct {
	handlers map[int]func()
	lines    map[int]*fakeLine
	pullUps  map[int]bool
	busy     map[int]bool
}

func newFakeGPIO() *fakeGPIO {
	return &fakeGPIO{handlers: map[int]func(){}, lines: map[int]*fakeLine{}, pullUps: map[int]bool{}, busy: map[int]bool{}}
}

func (g *fakeGPIO) request(gpio int, pullUp bool, onPulse func()) (io.Closer, error) {
	if g.busy[gpio] {
		return nil, errors.New("device or resource busy")
	}
	g.handlers[gpio] = onPulse
	g.pullUps[gpio] = pullUp
	l := &fakeLine{}
	g.lines[gpio] = l
	return l, nil
}

// pulses fires n evenly spaced pulses on gpio over the duration d.
func (g *fakeGPIO) pulses(clock *fakeClock, gpio, n int, d time.Duration) {
	step := d / time.Duration(n)
	for i := 0; i < n; i++ {
		clock.advance(step)
		g.handlers[gpio]()
	}
}

func params(pins, factors string) map[string]interface{} {
	return map[string]interface{}{
		pinsParam:   pins,
		factorParam: factors,
		windowParam: 5,
	}
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestFactoryMetadata(t *testing.T) {
	f := Factory()
	if f.Metadata().Name != "flow-meter" {
		t.Fatalf("unexpected name %q", f.Metadata().Name)
	}
	if !f.Metadata().HasCapability(hal.AnalogInput) || f.Metadata().HasCapability(hal.DigitalInput) {
		t.Fatal("flow meter should only offer analog inputs")
	}
	defaults := map[string]interface{}{}
	for _, p := range f.GetParameters() {
		defaults[p.Name] = p.Default
	}
	if ok, failures := f.ValidateParameters(defaults); !ok {
		t.Fatalf("defaults should validate: %v", failures)
	}
}

func TestValidateParameters(t *testing.T) {
	f := newFactory(newFakeGPIO().request, time.Now)
	cases := []struct {
		name   string
		mutate func(map[string]interface{})
		key    string
		msg    string
	}{
		{"missing pins", func(p map[string]interface{}) { delete(p, pinsParam) }, pinsParam, "required"},
		{"empty pins", func(p map[string]interface{}) { p[pinsParam] = " , " }, pinsParam, "at least one"},
		{"bad pin", func(p map[string]interface{}) { p[pinsParam] = "17,x" }, pinsParam, "not a GPIO"},
		{"pin out of range", func(p map[string]interface{}) { p[pinsParam] = "1" }, pinsParam, "2 to 27"},
		{"duplicate pin", func(p map[string]interface{}) { p[pinsParam] = "17, 17" }, pinsParam, "more than once"},
		{"zero factor", func(p map[string]interface{}) { p[factorParam] = "0" }, factorParam, "positive"},
		{"factor count", func(p map[string]interface{}) { p[pinsParam] = "17,27,22"; p[factorParam] = "7.5,4.5" }, factorParam, "3 pins but 2 factors"},
		{"window too big", func(p map[string]interface{}) { p[windowParam] = 301 }, windowParam, "1 to 300"},
		{"window missing", func(p map[string]interface{}) { delete(p, windowParam) }, windowParam, "required"},
		{"pull-up not bool", func(p map[string]interface{}) { p[pullUpParam] = "yes" }, pullUpParam, "boolean"},
	}
	for _, c := range cases {
		p := params("17", "7.5")
		c.mutate(p)
		ok, failures := f.ValidateParameters(p)
		if ok {
			t.Errorf("%s: expected failure", c.name)
			continue
		}
		if got := strings.Join(failures[c.key], " "); !strings.Contains(got, c.msg) {
			t.Errorf("%s: failure %q should mention %q", c.name, got, c.msg)
		}
	}

	// A single numeric value from the UI is accepted for pins and factors.
	p := params("", "")
	p[pinsParam] = float64(17)
	p[factorParam] = 7.5
	if ok, failures := f.ValidateParameters(p); !ok {
		t.Errorf("numeric pin and factor should validate: %v", failures)
	}
}

func TestFlowRate(t *testing.T) {
	g := newFakeGPIO()
	clock := &fakeClock{t: time.Unix(1000, 0)}
	f := newFactory(g.request, clock.now)
	p := params("17, 27", "7.5, 4.5")
	p[pullUpParam] = true
	d, err := f.NewDriver(p, nil)
	if err != nil {
		t.Fatal(err)
	}
	ad := d.(hal.AnalogInputDriver)
	if len(ad.AnalogInputPins()) != 2 {
		t.Fatalf("expected two meters, got %d", len(ad.AnalogInputPins()))
	}
	if !g.pullUps[17] || !g.pullUps[27] {
		t.Error("pull-up should be requested on every line")
	}

	m17, err := ad.AnalogInputPin(17)
	if err != nil {
		t.Fatal(err)
	}
	if m17.Number() != 17 || m17.Name() != "GP17 flow" {
		t.Errorf("unexpected pin identity %d %q", m17.Number(), m17.Name())
	}
	m27, _ := ad.AnalogInputPin(27)

	// 375 pulses in 5 s = 75 Hz; at 7.5 Hz per L/min that is 10 L/min.
	g.pulses(clock, 17, 375, 5*time.Second)
	v, _ := m17.Value()
	if !near(v, 10) {
		t.Errorf("GPIO 17: expected 10 L/min, got %v", v)
	}
	// GPIO 27 has its own factor: 225 pulses in 5 s = 45 Hz / 4.5 = 10 L/min.
	g.pulses(clock, 27, 225, 5*time.Second)
	if v, _ := m27.Value(); !near(v, 10) {
		t.Errorf("GPIO 27: expected 10 L/min, got %v", v)
	}
	// GPIO 17 saw nothing in the last 5 s, so its flow dropped to zero.
	clock.advance(time.Millisecond)
	if v, _ := m17.Value(); v != 0 {
		t.Errorf("GPIO 17: expected 0 after pump stopped, got %v", v)
	}
	if m := d.(*driver).pins[17]; m.counter.count() != 375 {
		t.Errorf("expected 375 total pulses, got %d", m.counter.count())
	}

	if _, err := ad.AnalogInputPin(5); err == nil || !strings.Contains(err.Error(), "17, 27") {
		t.Errorf("unknown pin error should list watched pins, got %v", err)
	}
	if _, err := d.Pins(hal.DigitalInput); err == nil {
		t.Error("expected error for digital input capability")
	}
	if pins, _ := d.Pins(hal.AnalogInput); len(pins) != 2 || pins[0].Number() != 17 {
		t.Errorf("unexpected analog pins %v", pins)
	}

	if err := d.Close(); err != nil {
		t.Fatal(err)
	}
	if !g.lines[17].closed || !g.lines[27].closed {
		t.Error("close should release every GPIO line")
	}
}

func TestCalibrate(t *testing.T) {
	g := newFakeGPIO()
	clock := &fakeClock{t: time.Unix(1000, 0)}
	d, err := newFactory(g.request, clock.now).NewDriver(params("17", "7.5"), nil)
	if err != nil {
		t.Fatal(err)
	}
	m, _ := d.(hal.AnalogInputDriver).AnalogInputPin(17)
	g.pulses(clock, 17, 375, 5*time.Second) // 10 L/min raw
	if v, _ := m.Measure(); !near(v, 10) {
		t.Errorf("uncalibrated measure should match value, got %v", v)
	}
	// The meter reads 10 L/min, but a bucket test showed 12.
	if err := m.Calibrate([]hal.Measurement{{Expected: 12, Observed: 10}}); err != nil {
		t.Fatal(err)
	}
	if v, _ := m.Measure(); !near(v, 12) {
		t.Errorf("calibrated measure: expected 12, got %v", v)
	}
}

func TestBusyPinReleasesEarlierLines(t *testing.T) {
	g := newFakeGPIO()
	g.busy[27] = true
	_, err := newFactory(g.request, time.Now).NewDriver(params("17,27", "7.5"), nil)
	if err == nil || !strings.Contains(err.Error(), "GPIO 27") || !strings.Contains(err.Error(), "inlet") {
		t.Fatalf("expected busy GPIO 27 error naming inlets, got %v", err)
	}
	if !g.lines[17].closed {
		t.Error("GPIO 17 should be released when a later pin fails")
	}
}

func TestDevModeSkipsGPIO(t *testing.T) {
	g := newFakeGPIO()
	p := params("17", "7.5")
	p[devModeParam] = true
	d, err := newFactory(g.request, time.Now).NewDriver(p, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(g.handlers) != 0 {
		t.Error("dev mode should not touch GPIO lines")
	}
	m, _ := d.(hal.AnalogInputDriver).AnalogInputPin(17)
	if v, _ := m.Value(); v != 0 {
		t.Errorf("dev mode meter should read 0, got %v", v)
	}
}

func TestInvalidParametersRejected(t *testing.T) {
	if _, err := newFactory(newFakeGPIO().request, time.Now).NewDriver(params("x", "7.5"), nil); err == nil {
		t.Fatal("expected invalid parameters to fail")
	}
}

func TestCounterBoundsMemory(t *testing.T) {
	clock := &fakeClock{t: time.Unix(1000, 0)}
	c := newCounter(time.Second, clock.now)
	for i := 0; i < 3*maxPulses; i++ {
		c.pulse() // all at the same instant
	}
	if c.len() != maxPulses {
		t.Errorf("expected window capped at %d pulses, got %d", maxPulses, c.len())
	}
	if len(c.pulses) > 2*maxPulses {
		t.Errorf("backing slice grew to %d entries", len(c.pulses))
	}
	clock.advance(2 * time.Second)
	if c.frequency() != 0 {
		t.Error("pulses older than the window should not count")
	}
	if c.count() != uint64(3*maxPulses) {
		t.Errorf("total should count every pulse, got %d", c.count())
	}
}
