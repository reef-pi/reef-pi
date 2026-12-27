package drivers

import (
	"errors"
	"testing"

	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestNewDriversSurvivesHostInfoFailure(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	defer func(f func() (string, error)) { kernelArch = f }(kernelArch)
	kernelArch = func() (string, error) { return "", errors.New("no uname") }
	d, err := NewDrivers(settings.DefaultSettings, nil, store, nil)
	if err != nil || d.isRaspberryPi {
		t.Fatalf("err %v, isRaspberryPi %v", err, d.isRaspberryPi)
	}
}
