package ads1x15

import (
	"sync"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

// chipBus models the chip's one config register and fails when a new
// conversion is started before the previous one was read.
type chipBus struct {
	mock
	mu      sync.Mutex
	config  []byte
	busy    bool
	overlap bool
}

func (b *chipBus) WriteToReg(_, reg byte, v []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.busy {
		b.overlap = true
	}
	b.busy = true
	b.config = append([]byte(nil), v...)
	return nil
}

func (b *chipBus) ReadFromReg(_, reg byte, v []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if reg == 0x01 {
		copy(v, b.config)
		return nil
	}
	b.busy = false
	return nil
}

func TestChannelsShareChip(t *testing.T) {
	bus := &chipBus{config: make([]byte, 2)}
	d, err := Ads1015Factory().NewDriver(params, bus)
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for _, p := range d.(hal.AnalogInputDriver).AnalogInputPins() {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 5; i++ {
				p.Value()
			}
		}()
	}
	wg.Wait()
	if bus.overlap {
		t.Error("a channel started a conversion while another was in progress")
	}
}
