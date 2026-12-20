package drivers

import (
	"errors"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/hal"
)

type closeFaultDriver struct {
	hal.Driver
	err   error
	calls int
}

func (f *closeFaultDriver) Close() error {
	f.calls++
	return f.err
}

func TestDeleteRetainsDriverUntilCloseSucceeds(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	const id = "1"
	fault := errors.New("output shutdown unconfirmed")
	driver := &closeFaultDriver{Driver: d.drivers[id], err: fault}
	d.drivers[id] = driver

	err := d.Delete(id)
	if !errors.Is(err, fault) || !strings.Contains(err.Error(), "driver "+id) {
		t.Errorf("expected driver ID and wrapped close error, got %v", err)
	}
	if d.drivers[id] != driver || driver.calls != 1 {
		t.Errorf("driver retained = %t, close calls = %d", d.drivers[id] == driver, driver.calls)
	}
	if got, err := d.store.get(id); err != nil || got.Name != "foo" {
		t.Errorf("stored driver after failed close: %q, %v", got.Name, err)
	}

	driver.err = nil
	if err := d.Delete(id); err != nil {
		t.Fatal(err)
	}
	if _, ok := d.drivers[id]; ok || driver.calls != 2 {
		t.Errorf("driver retained = %t, close calls = %d", ok, driver.calls)
	}
	if _, err := d.store.get(id); !errors.Is(err, storage.ErrDoesNotExist) {
		t.Errorf("expected missing driver after successful retry, got %v", err)
	}
}
