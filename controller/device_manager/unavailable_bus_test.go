package device_manager

import (
	"errors"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/rpi/i2c"
)

func TestUnavailableBusRejectsHardwareDrivers(t *testing.T) {
	cause := errors.New("adapter unavailable")
	var bus i2c.Bus = unavailableBus{err: cause}
	for _, name := range []string{"ph-board", "pca9685"} {
		t.Run(name, func(t *testing.T) {
			f, err := drivers.AbstractFactory(name)
			if err != nil {
				t.Fatal(err)
			}
			_, err = f.NewDriver(map[string]interface{}{"Address": 64, "Frequency": 100}, bus)
			if err == nil || !strings.Contains(err.Error(), cause.Error()) {
				t.Fatalf("expected adapter error, got %v", err)
			}
		})
	}
}
