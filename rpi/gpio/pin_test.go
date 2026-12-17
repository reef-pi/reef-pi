package gpio

import (
	"testing"
)

func TestPinInput(t *testing.T) {
	driver := CreateFromMmap(make([]uint8, 200))
	pin := driver.Pin(4)
	pin.Input()
	pin.Output()
	pin.Low()
	pin.PullUp()
	pin.PullDown()
	pin.PullOff()
	pin.High()
	pin.Low()
}

func TestCreateFromMmapSharesRegisters(t *testing.T) {
	mapped := make([]byte, 9)
	driver := CreateFromMmap(mapped)
	if len(driver.mem) != 2 {
		t.Fatalf("expected two complete registers, got %d", len(driver.mem))
	}
	driver.mem[1] = ^uint32(0)
	if mapped[4] != 255 || mapped[7] != 255 || mapped[8] != 0 {
		t.Fatalf("unexpected mapped bytes after register write: %v", mapped)
	}
}
