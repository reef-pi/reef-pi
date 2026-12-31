package hal

import (
	"sync"

	"github.com/reef-pi/reef-pi/hal"
)

type DigitalPin interface {
	SetDirection(bool) error
	Read() (int, error)
	Write(int) error
	Close() error
}

type pin struct {
	mu        sync.Mutex
	number    int
	name      string
	lastState bool

	digitalPin DigitalPin
}

func (p *pin) Name() string {
	return p.name
}
func (p *pin) Number() int {
	return p.number
}

func (p *pin) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.digitalPin.Close()
}

func (p *pin) Read() (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	v, err := p.digitalPin.Read()
	return v == 1, err
}

func (p *pin) Write(state bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	value := 0
	if state {
		value = 1
	}
	if err := p.digitalPin.Write(value); err != nil {
		return err
	}
	p.lastState = state
	return nil
}

func (p *pin) LastState() (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.lastState, hal.ErrStateNotReported
}
