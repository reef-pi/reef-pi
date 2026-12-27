package pca9685

import (
	"fmt"
	"sync"
	"testing"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

// pwmBus records the ON and OFF counts written to each channel.
type pwmBus struct {
	i2c.Bus
	counts map[int][2]uint16
}

func (b *pwmBus) WriteToReg(addr, reg byte, data []byte) error {
	if addr != 0x40 || reg < pwm0OnLowReg || (reg-pwm0OnLowReg)%4 != 0 || len(data) != 4 {
		return fmt.Errorf("unexpected write %02x:%02x len %d", addr, reg, len(data))
	}
	channel := int(reg-pwm0OnLowReg) / 4
	on := uint16(data[0]) | uint16(data[1])<<8
	off := uint16(data[2]) | uint16(data[3])<<8
	b.counts[channel] = [2]uint16{on, off}
	return nil
}

func newStaggerDriver() (*pca9685Driver, *pwmBus) {
	bus := &pwmBus{counts: make(map[int][2]uint16)}
	return &pca9685Driver{
		mu:       &sync.Mutex{},
		hwDriver: &PCA9685{addr: 0x40, bus: bus},
	}, bus
}

// dutySteps returns how many of the 4096 steps a pulse is high for.
func dutySteps(on, off uint16) int {
	switch {
	case on&pwmControlPoints != 0:
		return pwmControlPoints
	case off&pwmControlPoints != 0:
		return 0
	}
	return (int(off) - int(on) + pwmControlPoints) % pwmControlPoints
}

func TestSetStaggersChannelStart(t *testing.T) {
	d, bus := newStaggerDriver()
	for ch := 0; ch < 16; ch++ {
		if err := d.set(ch, 50); err != nil {
			t.Fatalf("channel %d: %v", ch, err)
		}
		got := bus.counts[ch]
		wantOn := uint16(ch * 256)
		half := 50.0
		wantOff := (wantOn + uint16(half*40.95)) % 4096
		if got != [2]uint16{wantOn, wantOff} {
			t.Errorf("channel %d: got on=%d off=%d, want on=%d off=%d", ch, got[0], got[1], wantOn, wantOff)
		}
	}
}

func TestSetKeepsDutyCycleWhenPulseWraps(t *testing.T) {
	d, bus := newStaggerDriver()
	for ch := 0; ch < 16; ch++ {
		for _, v := range []float64{0.1, 1, 25, 50, 75, 93.75, 99, 99.99} {
			if err := d.set(ch, v); err != nil {
				t.Fatalf("channel %d value %v: %v", ch, v, err)
			}
			got := bus.counts[ch]
			if got[0] == got[1] {
				t.Errorf("channel %d value %v: equal ON and OFF counts %d", ch, v, got[0])
			}
			if want, steps := int(uint16(v*40.95)), dutySteps(got[0], got[1]); steps != want {
				t.Errorf("channel %d value %v: %d steps high, want %d", ch, v, steps, want)
			}
		}
	}
	// Channel 15 at 50% starts at 3840 and ends past the end of the cycle.
	if err := d.set(15, 50); err != nil {
		t.Fatal(err)
	}
	if got := bus.counts[15]; got[1] >= got[0] {
		t.Errorf("channel 15 at 50%%: expected a wrapped pulse, got on=%d off=%d", got[0], got[1])
	}
}

func TestSetFullOnFullOffAndTinyDutyCycles(t *testing.T) {
	d, bus := newStaggerDriver()
	cases := []struct {
		value float64
		want  [2]uint16
	}{
		{0, [2]uint16{0, 4096}},
		{100, [2]uint16{4096, 0}},
		// Rounds to zero steps: written as full off, never as equal ON and OFF.
		{0.01, [2]uint16{0, 4096}},
	}
	for ch := 0; ch < 16; ch++ {
		for _, c := range cases {
			if err := d.set(ch, c.value); err != nil {
				t.Fatalf("channel %d value %v: %v", ch, c.value, err)
			}
			if got := bus.counts[ch]; got != c.want {
				t.Errorf("channel %d value %v: got %v, want %v", ch, c.value, got, c.want)
			}
		}
	}
}

func TestSetRejectsOutOfRangeWithoutWriting(t *testing.T) {
	d, bus := newStaggerDriver()
	for _, v := range []float64{-1, 100.5} {
		if err := d.set(3, v); err == nil {
			t.Errorf("value %v: expected an error", v)
		}
	}
	if len(bus.counts) != 0 {
		t.Errorf("out of range values wrote %v", bus.counts)
	}
}
