package tplink

import (
	"errors"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

func TestRelayChecksReply(t *testing.T) {
	nop := NewNop()
	o := &Outlet{id: "01", command: &cmd{cf: nop.Factory}}
	nop.Buffer([]byte(`{"system":{"set_relay_state":{"err_code":0}}}`))
	if err := o.On(); err != nil || !written(t, o) {
		t.Fatalf("on: %v, state %v", err, written(t, o))
	}
	nop.Buffer([]byte(`{"system":{"set_relay_state":{"err_code":0}}}`))
	if err := o.Off(); err != nil || written(t, o) {
		t.Fatalf("off: %v, state %v", err, written(t, o))
	}
	p := newHS103Plug("unused", hal.Metadata{})
	p.SetFactory(nop.Factory)
	nop.Buffer([]byte(`{"system":{"set_relay_state":{"err_code":-1,"err_msg":"failed"}}}`))
	if err := p.On(); err == nil || written(t, p) {
		t.Fatalf("refused on: %v, state %v", err, written(t, p))
	}
}

func TestStripPinBounds(t *testing.T) {
	s := NewHS300Strip("unused", hal.Metadata{})
	s.children = s.children[:2]
	if _, err := s.DigitalOutputPin(3); err == nil {
		t.Error("hs300 output pin beyond children")
	}
	if _, err := s.AnalogInputPin(3); err == nil {
		t.Error("hs300 analog pin beyond children")
	}
	s3 := NewHS303Strip("unused", hal.Metadata{})
	s3.children = s3.children[:1]
	if _, err := s3.DigitalOutputPin(2); err == nil {
		t.Error("hs303 output pin beyond children")
	}
}

// written returns the state a latch-only output last wrote. Such a driver
// cannot ask the device, so LastState must say so.
func written(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if !errors.Is(err, hal.ErrStateNotReported) {
		t.Fatalf("LastState error = %v, want ErrStateNotReported", err)
	}
	return on
}
