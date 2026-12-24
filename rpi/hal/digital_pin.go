//go:build linux

package hal

import (
	"errors"

	"github.com/warthog618/go-gpiocdev"

	"github.com/reef-pi/reef-pi/rpi/gpiochip"
)

const consumer = "reef-pi"

type outputLine interface {
	SetValue(int) error
	Close() error
}

type inputLine interface {
	Value() (int, error)
	Close() error
}

func newDigitalPin(i int) (DigitalPin, error) {
	return &digitalPin{
		pin: i,
		request: func(value int) (outputLine, error) {
			// Request exactly one initial value for this single line. Reconfigure
			// needs Linux 5.5 and a separate direction change can pulse the output.
			return gpiocdev.RequestLine(gpiochip.Header(), i, gpiocdev.AsOutput(value), gpiocdev.WithConsumer(consumer))
		},
		requestInput: func() (inputLine, error) {
			return gpiocdev.RequestLine(gpiochip.Header(), i, gpiocdev.AsInput, gpiocdev.WithConsumer(consumer))
		},
	}, nil
}

// digitalPin holds its line for as long as it is used in one direction, so a
// read is a single ioctl instead of a request, read and release, and the line
// shows as in use by reef-pi to other programs.
type digitalPin struct {
	pin          int
	request      func(int) (outputLine, error)
	requestInput func() (inputLine, error)
	out          outputLine
	in           inputLine
}

func (p *digitalPin) SetDirection(output bool) error {
	if !output {
		// The input line is requested on the first Read.
		return p.closeOutput()
	}
	if p.out != nil {
		return nil
	}
	return p.Write(0)
}

func (p *digitalPin) Read() (int, error) {
	if err := p.closeOutput(); err != nil {
		return 0, err
	}
	in, err := p.input()
	if err != nil {
		return 0, err
	}
	v, err := in.Value()
	if err != nil {
		// Drop a line that failed so the next read requests it afresh.
		return 0, errors.Join(err, p.closeInput())
	}
	return v, nil
}

func (p *digitalPin) input() (inputLine, error) {
	if p.in != nil {
		return p.in, nil
	}
	in, err := p.requestInput()
	if err != nil {
		return nil, err
	}
	p.in = in
	return in, nil
}

func (p *digitalPin) Write(value int) error {
	if p.out != nil {
		return p.out.SetValue(value)
	}
	if err := p.closeInput(); err != nil {
		return err
	}
	out, err := p.request(value)
	if err != nil {
		return err
	}
	p.out = out
	return nil
}

func (p *digitalPin) Close() error {
	return errors.Join(p.closeOutput(), p.closeInput())
}

func (p *digitalPin) closeOutput() error {
	if p.out == nil {
		return nil
	}
	out := p.out
	p.out = nil
	return out.Close()
}

func (p *digitalPin) closeInput() error {
	if p.in == nil {
		return nil
	}
	in := p.in
	p.in = nil
	return in.Close()
}
