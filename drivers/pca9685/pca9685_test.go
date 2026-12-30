package pca9685

import (
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

func TestNew(t *testing.T) {
	bus := i2c.MockBus()
	p := New(0x70, bus)
	if err := p.Wake(); err != nil {
		t.Fatal(err)
	}
	p.SetPwm(10, 0, 10)
}

type recordBus struct {
	i2c.Bus
	writes [][]byte
}

func (b *recordBus) WriteToReg(addr, reg byte, data []byte) error {
	b.writes = append(b.writes, append([]byte{reg}, data...))
	return nil
}

func TestSetPwmWritesChannelInOneTransfer(t *testing.T) {
	b := &recordBus{}
	if err := New(0x40, b).SetPwm(2, 0x0102, 0x0304); err != nil {
		t.Fatal(err)
	}
	if len(b.writes) != 1 || string(b.writes[0]) != string([]byte{0x0e, 0x02, 0x01, 0x04, 0x03}) {
		t.Fatalf("writes % x, want one write 0e 02 01 04 03", b.writes)
	}
}

func TestFrequencyRange(t *testing.T) {
	for f, want := range map[int]bool{23: false, 24: true, 1500: true, 1501: false} {
		if ok, _ := Factory().ValidateParameters(map[string]interface{}{"Address": 0x40, "Frequency": f}); ok != want {
			t.Errorf("frequency %d: valid %v, want %v", f, ok, want)
		}
	}
}

// reef-pi 6 accepted 1 - 23 Hz. A driver saved then must still load at boot,
// at the lowest frequency the prescale register holds, without changing the
// caller's parameters.
func TestNewDriverRaisesLegacyFrequency(t *testing.T) {
	for _, f := range []interface{}{10, 1, 23, float64(5)} {
		b := &mode1Bus{mode: 0x11}
		saved := map[string]interface{}{"Address": 0x40, "Frequency": f}
		if _, err := Factory().NewDriver(saved, b); err != nil {
			t.Fatalf("frequency %v: %v", f, err)
		}
		// 25 MHz / (4096 * 24 Hz) - 1 = 253
		if got := strings.Join(b.trace, " "); !strings.Contains(got, "fe:fd") {
			t.Errorf("frequency %v: transactions %s, want prescale fe:fd (24 Hz)", f, got)
		}
		if saved["Frequency"] != f {
			t.Errorf("frequency %v: NewDriver changed the parameters to %v", f, saved["Frequency"])
		}
		if ok, _ := Factory().ValidateParameters(saved); ok {
			t.Errorf("frequency %v: ValidateParameters accepted it; editing must ask for a valid one", f)
		}
	}
	for _, f := range []interface{}{0, -1, 1501, "abc"} {
		if _, err := Factory().NewDriver(map[string]interface{}{"Address": 0x40, "Frequency": f}, &mode1Bus{mode: 0x11}); err == nil {
			t.Errorf("frequency %v: NewDriver accepted it", f)
		}
	}
}
