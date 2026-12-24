package hal

import (
	"fmt"
	"runtime"
	"testing"

	"path/filepath"

	"github.com/reef-pi/reef-pi/hal"
	"github.com/reef-pi/reef-pi/rpi/pwm"
)

var params = map[string]interface{}{
	"Frequency": 100,
	"Dev Mode":  true,
}

func TestNewRPiDriver(t *testing.T) {

	f := RpiFactory()
	d, err := f.NewDriver(params, nil)

	if err != nil {
		t.Error(err)
	}

	meta := f.Metadata()
	if meta.Name != "rpi" {
		t.Error("driver name wasn't rpi")
	}
	for _, expected := range []hal.Capability{hal.DigitalInput, hal.DigitalOutput, hal.PWM} {
		if !meta.HasCapability(expected) {
			t.Error("didn't find expected capabilities")
		}
	}
	for _, cap := range meta.Capabilities {
		if cap == hal.AnalogInput {
			t.Error("rpi can't provide pH")
		}
	}

	params := f.GetParameters()
	if len(params) != 2 {
		t.Error("rpi driver should return 2 parameters, but found", len(params))
	}

	var input hal.DigitalInputDriver
	if d.Metadata().HasCapability(hal.DigitalInput) {
		input = d.(hal.DigitalInputDriver)
	} else {
		t.Error("Unable to convert to DigitalInputDriver")
	}

	pins := input.DigitalInputPins()
	if l := len(validGPIOPins); l != len(pins) {
		t.Error("Wrong pin count. Expected:", len(validGPIOPins), " found:", len(pins))
	}

	var output hal.DigitalOutputDriver
	if d.Metadata().HasCapability(hal.DigitalOutput) {
		output = d.(hal.DigitalOutputDriver)
	} else {
		t.Error("Unable to convert to DigitalOutputDriver")
	}

	outPins := output.DigitalOutputPins()
	if l := len(validGPIOPins); l != len(outPins) {
		t.Error("Wrong pin count. Expected:", len(validGPIOPins), " found:", len(outPins))
	}

	if err := d.Close(); err != nil {
		t.Errorf("unexpected error closing driver %v", err)
	}
}

func TestRpiDriver_InputPins(t *testing.T) {
	f := RpiFactory()
	d, err := f.NewDriver(params, nil)

	if err != nil {
		t.Error(err)
	}

	var input hal.DigitalInputDriver
	if d.Metadata().HasCapability(hal.DigitalInput) {
		input = d.(hal.DigitalInputDriver)
	} else {
		t.Error("Unable to convert to DigitalInputDriver")
	}

	var output hal.DigitalOutputDriver
	if d.Metadata().HasCapability(hal.DigitalOutput) {
		output = d.(hal.DigitalOutputDriver)
	} else {
		t.Error("Unable to convert to DigitalOutputDriver")
	}

	ipins := input.DigitalInputPins()
	opins := output.DigitalOutputPins()
	if ipins[0].Name() != opins[0].Name() {
		t.Error("input and output pins don't match")
	}

	v, err := ipins[0].Read()
	if err != nil {
		t.Errorf("unexpected error reading pin %v", err)
	}
	if v {
		t.Error("expected pin to be low")
	}
	err = opins[1].Write(true)
	if err != nil {
		t.Errorf("unexpected error writing pin %v", err)
	}

	if _, err = ipins[1].Read(); err != nil {
		t.Errorf("unexpected error reading pin %v", err)
	}
}

func TestRpiDriver_GetOutputPin(t *testing.T) {
	f := RpiFactory()
	d, err := f.NewDriver(params, nil)

	if err != nil {
		t.Error(err)
	}

	var output hal.DigitalOutputDriver
	if d.Metadata().HasCapability(hal.DigitalOutput) {
		output = d.(hal.DigitalOutputDriver)
	} else {
		t.Error("Unable to convert to DigitalOutputDriver")
	}

	pin, err := output.DigitalOutputPin(26)
	if err != nil {
		t.Errorf("could not get output pin %v", err)
	}
	if pin.Name() != "GP26" {
		t.Errorf("pin name %s was not GP26", pin.Name())
	}
}

func TestRpiDriver_GetPWMChannel(t *testing.T) {
	pwmNoop, rec := pwm.Noop()
	meta := hal.Metadata{}
	d, err := newDriver(pwmNoop, NoopPinFactory, meta, 100)

	if err != nil {
		t.Error(err)
	}

	var pwmDriver hal.PWMDriver
	pwmDriver = d.(hal.PWMDriver)

	ch, err := pwmDriver.PWMChannel(0)
	if err != nil {
		t.Errorf("unexpected error getting pwm channel %v", err)
	}
	if name := ch.Name(); name != "0" {
		t.Error("PWM channel was not named '0'")
	}

	if runtime.GOOS != "windows" {

		err = ch.Set(10)
		if err != nil {
			t.Errorf("unexpected error setting PWM %v", err)
		}

		file := filepath.Join(pwm.SysFS, "pwm0", "period")
		x := 10000000
		if s := rec.Get(file); string(s) != fmt.Sprintf("%d\n", x) {
			t.Errorf("backing driver not reporting %d, got %s", x, string(s))
		}
	}
}

func TestPinMap(t *testing.T) {
	f := RpiFactory()
	d, err := f.NewDriver(params, nil)

	if err != nil {
		t.Error(err)
	}
	iPins, err := d.Pins(hal.DigitalInput)
	if err != nil {
		t.Error(err)
	}
	if len(iPins) != 26 {
		t.Error("Expected 26 digital input pins. Found:", len(iPins))
	}
	oPins, err := d.Pins(hal.DigitalOutput)
	if err != nil {
		t.Error(err)
	}
	if len(oPins) != 26 {
		t.Error("Expected 26 digital output pins. Found:", len(oPins))
	}
	pPins, err := d.Pins(hal.PWM)
	if err != nil {
		t.Error(err)
	}
	if len(pPins) != 2 {
		t.Error("Expected 2 pwm pins. Found:", len(pPins))
	}
}

// countingPWM records each sysfs operation the channel asks for.
type countingPWM struct {
	calls    []string
	exported bool
	fail     error
}

func (c *countingPWM) record(op string) error {
	c.calls = append(c.calls, op)
	return c.fail
}
func (c *countingPWM) Export(int) error             { c.exported = true; return c.record("export") }
func (c *countingPWM) Unexport(int) error           { return c.record("unexport") }
func (c *countingPWM) DutyCycle(int, float64) error { return c.record("duty") }
func (c *countingPWM) Frequency(int, int) error     { return c.record("period") }
func (c *countingPWM) Enable(int) error             { return c.record("enable") }
func (c *countingPWM) Disable(int) error            { return c.record("disable") }
func (c *countingPWM) IsEnabled(int) (bool, error)  { return false, nil }
func (c *countingPWM) IsExported(int) (bool, error) { return c.exported, nil }

func TestPWMSetWritesOnlyTheDutyAfterSetup(t *testing.T) {
	drv := &countingPWM{}
	ch := &channel{pin: 0, driver: drv, frequency: 200}
	for _, v := range []float64{10, 20, 30} {
		if err := ch.Set(v); err != nil {
			t.Fatal(err)
		}
	}
	want := []string{"export", "period", "duty", "enable", "duty", "duty"}
	if fmt.Sprint(drv.calls) != fmt.Sprint(want) {
		t.Fatalf("got %v, want %v", drv.calls, want)
	}

	drv.calls = nil
	ch.frequency = 1000
	if err := ch.Set(40); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(drv.calls) != fmt.Sprint([]string{"period", "duty"}) {
		t.Fatalf("a frequency change should rewrite the period once, got %v", drv.calls)
	}
}

func TestPWMSetStartsOverAfterAnError(t *testing.T) {
	drv := &countingPWM{exported: true}
	ch := &channel{pin: 1, driver: drv, frequency: 200}
	if err := ch.Set(10); err != nil {
		t.Fatal(err)
	}
	drv.fail = fmt.Errorf("write failed")
	if err := ch.Set(20); err == nil {
		t.Fatal("expected error")
	}
	drv.fail = nil
	drv.calls = nil
	if err := ch.Set(30); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(drv.calls) != fmt.Sprint([]string{"period", "duty", "enable"}) {
		t.Fatalf("after an error the full setup should run again, got %v", drv.calls)
	}
	if ch.v != 30 {
		t.Fatalf("value not recorded, got %v", ch.v)
	}
}
