package pca9685

import (
	"errors"
	"fmt"
	"testing"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

type closeBus struct {
	i2c.Bus
	regs    [256]byte
	invalid []byte
	fail    map[byte]error
}

func (b *closeBus) WriteToReg(addr, reg byte, data []byte) error {
	if addr != 0x40 {
		return fmt.Errorf("unexpected address %02x", addr)
	}
	for _, v := range data {
		if reg < 0x06 || reg > 0x45 {
			b.invalid = append(b.invalid, reg)
		}
		if err := b.fail[reg]; err != nil {
			return err
		}
		b.regs[reg] = v
		// MODE1.AI controls whether the pointer advances after each byte.
		if b.regs[0]&0x20 != 0 {
			reg++
		}
	}
	return nil
}

func activeChannels(t *testing.T, mode byte) (*PCA9685, *closeBus) {
	t.Helper()
	b := &closeBus{}
	b.regs[0] = mode
	p := New(0x40, b)
	for ch := 0; ch < 16; ch++ {
		if err := p.SetPwm(ch, 0, 2048); err != nil {
			t.Fatal(err)
		}
	}
	return p, b
}

func TestCloseFullOff(t *testing.T) {
	for _, mode := range []byte{0x01, 0x21} {
		t.Run(fmt.Sprintf("MODE1=%02x", mode), func(t *testing.T) {
			p, b := activeChannels(t, mode)
			if err := p.Close(); err != nil {
				t.Fatal(err)
			}
			if len(b.invalid) > 0 {
				t.Errorf("writes outside LED registers: % x", b.invalid)
			}
			var active []int
			for ch := 0; ch < 16; ch++ {
				if b.regs[0x09+4*ch]&0x10 == 0 {
					active = append(active, ch)
				}
			}
			if len(active) > 0 {
				t.Errorf("channels missing full OFF: %v", active)
			}
		})
	}
}

func TestCloseContinuesAfterWriteErrors(t *testing.T) {
	p, b := activeChannels(t, 0x01)
	b.fail = map[byte]error{0x09: errors.New("first channel failed"), 0x25: errors.New("middle channel failed")}
	driver := &pca9685Driver{hwDriver: p}
	err := driver.Close()
	for _, failure := range b.fail {
		if !errors.Is(err, failure) {
			t.Errorf("missing %v in %v", failure, err)
		}
	}
	for reg := byte(0x09); reg <= 0x45; reg += 4 {
		if b.fail[reg] == nil && b.regs[reg]&0x10 == 0 {
			t.Errorf("register %02x missing full OFF", reg)
		}
	}
}
