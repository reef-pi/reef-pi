package pca9685

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

type mode1Bus struct {
	i2c.Bus
	mode     byte
	active   bool
	trace    []string
	awakeAt  time.Time
	failRead int
	readErr  error
}

func (b *mode1Bus) ReadFromReg(addr, reg byte, data []byte) error {
	if addr != 0x40 || reg != 0 || len(data) != 1 {
		return fmt.Errorf("unexpected read %02x:%02x len %d", addr, reg, len(data))
	}
	b.trace = append(b.trace, fmt.Sprintf("read:%02x", b.mode))
	b.failRead--
	if b.failRead == 0 {
		return b.readErr
	}
	data[0] = b.mode
	return nil
}

func (b *mode1Bus) WriteToReg(addr, reg byte, data []byte) error {
	if addr != 0x40 || len(data) != 1 {
		return fmt.Errorf("unexpected write %02x:%02x len %d", addr, reg, len(data))
	}
	v := data[0]
	b.trace = append(b.trace, fmt.Sprintf("%02x:%02x", reg, v))
	switch reg {
	case 0:
		// RESTART is latched by hardware and cleared by writing one.
		pending := b.mode & 0x80
		if v&0x10 != 0 && b.active {
			pending = 0x80
		}
		if v&0x80 != 0 {
			if b.awakeAt.IsZero() || time.Since(b.awakeAt) < 500*time.Microsecond {
				return errors.New("early restart")
			}
			pending = 0
		}
		if b.mode&0x10 != 0 && v&0x10 == 0 {
			b.awakeAt = time.Now()
		}
		b.mode = v&^0x80 | pending
	case 0xfe:
		if b.mode&0x10 == 0 {
			return errors.New("prescale while awake")
		}
	default:
		return fmt.Errorf("unexpected register %02x", reg)
	}
	return nil
}

func TestMode1Read(t *testing.T) {
	b := &mode1Bus{mode: 0x6b}
	got, err := New(0x40, b).mode1Reg()
	if err != nil || got != 0x6b || strings.Join(b.trace, " ") != "read:6b" {
		t.Fatalf("got %02x, %v, transactions %v", got, err, b.trace)
	}
}

func TestMode1Sleep(t *testing.T) {
	b := &mode1Bus{mode: 0xae}
	if err := New(0x40, b).Sleep(); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(b.trace, " "); got != "read:ae 00:3e" || b.mode != 0xbe {
		t.Fatalf("MODE1 %02x, transactions %s", b.mode, got)
	}
}

func TestMode1DriverWake(t *testing.T) {
	for _, tc := range []struct {
		name    string
		initial byte
		active  bool
		want    string
	}{
		{"power on", 0x11, false, "read:11 00:11 fe:1d read:11 00:21"},
		{"pending restart", 0xfa, false, "read:fa 00:7a fe:1d read:fa 00:6a 00:ea"},
		{"restart latched during sleep", 0x2d, true, "read:2d 00:3d fe:1d read:bd 00:2d 00:ad"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := &mode1Bus{mode: tc.initial, active: tc.active}
			_, err := Factory().NewDriver(params, b)
			if err != nil || b.mode != tc.initial&^0x90|0x20 || strings.Join(b.trace, " ") != tc.want {
				t.Fatalf("err %v, MODE1 %02x, transactions %v, want %s", err, b.mode, b.trace, tc.want)
			}
		})
	}
}

func TestMode1ReadFailure(t *testing.T) {
	for i, want := range []string{"read:21", "read:21 00:31 fe:1d read:31"} {
		b := &mode1Bus{mode: 0x21, failRead: i + 1, readErr: errors.New("MODE1 read failed")}
		_, err := Factory().NewDriver(params, b)
		if !errors.Is(err, b.readErr) || strings.Join(b.trace, " ") != want {
			t.Errorf("read %d: err %v, transactions %v, want %s", i+1, err, b.trace, want)
		}
	}
}
