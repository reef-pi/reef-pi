package pca9685

import (
	"errors"
	"fmt"
	"log"
	"math"
	"time"

	"github.com/reef-pi/reef-pi/rpi/i2c"
)

const (
	clockFreq        = 25000000
	pwmControlPoints = 4096
	mode1RegAddr     = 0x00
	mode1Sleep       = 0x10
	mode1Restart     = 0x80
	preScaleRegAddr  = 0xFE
	pwm0OnLowReg     = 0x6
	defaultFreq      = 490
)

type PCA9685 struct {
	addr byte
	bus  i2c.Bus
	Freq int
}

func New(addr byte, bus i2c.Bus) *PCA9685 {
	return &PCA9685{
		addr: addr,
		bus:  bus,
		Freq: defaultFreq,
	}
}

func (p *PCA9685) mode1Reg() (byte, error) {
	var mode [1]byte
	err := p.bus.ReadFromReg(p.addr, mode1RegAddr, mode[:])
	return mode[0], err
}

// Set the sleep flag on the PCA. This will shut down the oscillators.
func (p *PCA9685) Sleep() error {
	mode1Reg, err := p.mode1Reg()
	if err != nil {
		return err
	}

	sleepmode := mode1Reg&^mode1Restart | mode1Sleep
	return p.bus.WriteToReg(p.addr, mode1RegAddr, []byte{sleepmode})
}

func (p *PCA9685) Wake() error {
	if err := p.Sleep(); err != nil {
		return err
	}
	if p.Freq == 0 {
		p.Freq = defaultFreq
	}
	preScaleValue := byte(math.Floor(float64(clockFreq/(pwmControlPoints*p.Freq))+float64(0.5)) - 1)
	if err := p.bus.WriteToReg(p.addr, preScaleRegAddr, []byte{preScaleValue}); err != nil {
		return err
	}
	// Sleeping active channels can latch RESTART. Read it after entering
	// sleep, then wake without acknowledging this write-one-to-clear bit.
	mode, err := p.mode1Reg()
	if err != nil {
		return err
	}
	awake := mode &^ (mode1Sleep | mode1Restart)
	if err := p.bus.WriteToReg(p.addr, mode1RegAddr, []byte{awake}); err != nil {
		return err
	}
	// NXP PCA9685 section 7.3.1.1 requires oscillator stabilization
	// before restart or subsequent PWM access.
	time.Sleep(500 * time.Microsecond)
	if mode&mode1Restart != 0 {
		return p.bus.WriteToReg(p.addr, mode1RegAddr, []byte{awake | mode1Restart})
	}
	return nil
}

func (p *PCA9685) SetPwm(channel int, onTime, offTime uint16) error {
	log.Println("onTime ", onTime, " offTime ", offTime)
	// Split the ints into 4 bytes
	timeReg := byte(pwm0OnLowReg + (4 * channel))
	onTimeLow := byte(onTime & 0xFF)
	onTimeHigh := byte(onTime >> 8)
	offTimeLow := byte(offTime & 0xFF)
	offTimeHigh := byte(offTime >> 8)

	//log.Println("onLow ", onTimeLow, " onHigh ", onTimeHigh, " offLow ", offTimeLow, " offHigh ", offTimeHigh)
	if err := p.bus.WriteToReg(p.addr, timeReg, []byte{onTimeLow}); err != nil {
		return err
	}
	if err := p.bus.WriteToReg(p.addr, timeReg+1, []byte{onTimeHigh}); err != nil {
		return err
	}
	if err := p.bus.WriteToReg(p.addr, timeReg+2, []byte{offTimeLow}); err != nil {
		return err
	}
	return p.bus.WriteToReg(p.addr, timeReg+3, []byte{offTimeHigh})
}

func (p *PCA9685) Close() error {
	// Address each LEDn_OFF_H directly, independent of MODE1 auto-increment.
	// A failed transfer must not prevent shutdown of the remaining outputs.
	var failures []error
	for channel := 0; channel < 16; channel++ {
		offHigh := byte(pwm0OnLowReg + 4*channel + 3)
		if err := p.bus.WriteToReg(p.addr, offHigh, []byte{0x10}); err != nil {
			failures = append(failures, fmt.Errorf("pca9685: full off channel %d: %w", channel, err))
		}
	}
	return errors.Join(failures...)
}
