//go:build linux

package hal

import "github.com/warthog618/go-gpiocdev"

const rpiGpioChip = "gpiochip0"

type outputLine interface {
	SetValue(int) error
	Close() error
}

func newDigitalPin(i int) (DigitalPin, error) {
	return &digitalPin{pin: i, request: func(value int) (outputLine, error) {
		// Request exactly one initial value for this single line. Reconfigure
		// needs Linux 5.5 and a separate direction change can pulse the output.
		return gpiocdev.RequestLine(rpiGpioChip, i, gpiocdev.AsOutput(value))
	}}, nil
}

type digitalPin struct {
	pin     int
	request func(int) (outputLine, error)
	out     outputLine
}

func (p *digitalPin) SetDirection(output bool) error {
	if !output {
		return p.Close()
	}
	if p.out != nil {
		return nil
	}
	return p.Write(0)
}

func (p *digitalPin) Read() (int, error) {
	if err := p.Close(); err != nil {
		return 0, err
	}
	in, err := gpiocdev.RequestLine(rpiGpioChip, p.pin, gpiocdev.AsInput)
	if err != nil {
		return 0, err
	}
	defer in.Close()
	return in.Value()
}

func (p *digitalPin) Write(value int) error {
	if p.out != nil {
		return p.out.SetValue(value)
	}
	out, err := p.request(value)
	if err != nil {
		return err
	}
	p.out = out
	return nil
}

func (p *digitalPin) Close() error {
	if p.out == nil {
		return nil
	}
	out := p.out
	p.out = nil
	return out.Close()
}
