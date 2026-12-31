package drivers

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"reflect"
	"strings"
	"sync"

	"github.com/shirou/gopsutil/v4/host"

	"github.com/reef-pi/reef-pi/hal"
	"github.com/reef-pi/reef-pi/rpi/i2c"

	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type Drivers struct {
	// RWMutex guards drivers. Readers (the inlet monitor, every API read)
	// take RLock; register and Delete take Lock.
	sync.RWMutex
	drivers       map[string]hal.Driver
	store         *driverRepository
	pwmFrequency  int
	devMode       bool
	bus           i2c.Bus
	t             telemetry.Telemetry
	isRaspberryPi bool
	OnCreate      func(id string)
	// OnReload runs after a driver was rebuilt from new parameters. The new
	// driver starts with its outputs off, so whoever drives them must apply
	// their state again.
	OnReload func(id string)
}

func NewDrivers(s settings.Settings, bus i2c.Bus, store storage.Store, t telemetry.Telemetry) (*Drivers, error) {
	repository, err := newDriverRepository(store)
	if err != nil {
		return nil, err
	}
	d := &Drivers{
		drivers:      make(map[string]hal.Driver),
		store:        repository,
		pwmFrequency: s.RPI_PWMFreq,
		devMode:      s.Capabilities.DevMode,
		bus:          bus,
		t:            t,
	}
	arch, err := kernelArch()
	log.Println("Debug: host arch:", arch, err)
	if err == nil && isPiArch(arch) {
		d.isRaspberryPi = true
	}
	if s.Capabilities.DevMode {
		d.isRaspberryPi = true
	}
	return d, d.loadAll()
}

var kernelArch = host.KernelArch

func isPiArch(a string) bool {
	if strings.HasPrefix(a, "arm") {
		return true
	}
	if strings.HasPrefix(a, "aarch64") {
		return true
	}
	return false
}

// lookup returns the running driver for id while holding the read lock.
func (d *Drivers) lookup(id string) (hal.Driver, bool) {
	d.RLock()
	defer d.RUnlock()
	driver, ok := d.drivers[id]
	return driver, ok
}

func (d *Drivers) Get(id string) (Driver, error) {
	dr, err := d.store.get(id)
	if err != nil {
		return dr, err
	}
	driver, ok := d.lookup(id)
	if !ok {
		return dr, fmt.Errorf("driver by id %s not available", id)
	}
	dr.loadPinMap(driver)
	return dr, nil
}

func (d *Drivers) DigitalInputDriver(id string) (hal.DigitalInputDriver, error) {
	driver, ok := d.lookup(id)
	if !ok {
		return nil, fmt.Errorf("driver by id %s not available", id)
	}
	i, ok := driver.(hal.DigitalInputDriver)
	if !ok {
		return nil, fmt.Errorf("driver %s is not an input driver", driver.Metadata().Name)
	}
	return i, nil
}

func (d *Drivers) DigitalOutputDriver(id string) (hal.DigitalOutputDriver, error) {
	driver, ok := d.lookup(id)
	if !ok {
		return nil, fmt.Errorf("driver by id %s not available", id)
	}
	o, ok := driver.(hal.DigitalOutputDriver)
	if !ok {
		return nil, fmt.Errorf("driver %s is not an Output driver", driver.Metadata().Name)
	}
	return o, nil
}

func (d *Drivers) PWMDriver(id string) (hal.PWMDriver, error) {
	driver, ok := d.lookup(id)
	if !ok {
		return nil, fmt.Errorf("driver by id %s not available", id)
	}
	p, ok := driver.(hal.PWMDriver)
	if !ok {
		return nil, fmt.Errorf("driver %s is not an PWM driver", driver.Metadata().Name)
	}
	return p, nil
}

func (d *Drivers) AnalogInputDriver(id string) (hal.AnalogInputDriver, error) {
	driver, ok := d.lookup(id)
	if !ok {
		return nil, fmt.Errorf("driver by id %s not available", id)
	}
	p, ok := driver.(hal.AnalogInputDriver)
	if !ok {
		return nil, fmt.Errorf("driver %s is not an ADC driver", driver.Metadata().Name)
	}
	return p, nil
}

func parseParams(data json.RawMessage) map[string]interface{} {
	var objmap map[string]interface{}
	json.Unmarshal(data, &objmap)
	params := make(map[string]interface{})
	for k, v := range objmap {
		if val, ok := hal.ConvertToInt(v); ok {
			params[strings.Title(k)] = val
		} else {
			params[strings.Title(k)] = v
		}
	}

	return params
}

func (d *Drivers) Create(d1 Driver) error {
	factory, err := AbstractFactory(d1.Type)
	if err != nil {
		return err
	}

	if d1.Parameters == nil {
		d1.Parameters = parseParams(d1.Config)
	}
	// NewDriver may accept values saved by older releases so they still load
	// at boot (pca9685 below 24 Hz). New drivers must meet the current rules.
	if _, failures := factory.ValidateParameters(d1.Parameters); len(failures) > 0 {
		return errors.New(hal.ToErrorString(failures))
	}

	d1, err = d.store.create(d1)
	if err != nil {
		return err
	}

	if err := d.register(d1, factory); err != nil {
		// Registration has failed, we need to de-allocate the DB entry
		_ = d.store.delete(d1.ID)
		return err
	}
	if d.OnCreate != nil {
		d.OnCreate(d1.ID)
	}
	return nil
}

func (d *Drivers) Update(id string, d1 Driver) error {
	if id == _rpi {
		return ErrReadOnly
	}

	old, err := d.store.get(id)
	if err != nil {
		return err
	}
	if d1.Type != old.Type {
		return fmt.Errorf("driver type can not be changed from %s to %s", old.Type, d1.Type)
	}
	failures, err := d.ValidateParameters(d1)
	if err != nil {
		return err
	}
	if len(failures) > 0 {
		return errors.New(hal.ToErrorString(failures))
	}
	factory, err := AbstractFactory(d1.Type)
	if err != nil {
		return err
	}
	d1.ID = id
	d.RLock()
	_, running := d.drivers[id]
	d.RUnlock()
	// Rebuilding closes the running driver, which sets its outputs off. A
	// change that leaves the parameters alone (a new name) keeps it running.
	if running && sameParameters(old, d1) {
		return d.store.update(id, d1)
	}
	if err := d.reload(old, d1, factory); err != nil {
		return err
	}
	if d.OnReload != nil {
		d.OnReload(id)
	}
	return nil
}

// sameParameters reports whether two versions of a driver are built from the
// same parameters. Stored parameters come back from JSON with float numbers
// while parsed ones hold ints, so both go through the same JSON round trip.
func sameParameters(a, b Driver) bool {
	return reflect.DeepEqual(normalizedParameters(a), normalizedParameters(b))
}

func normalizedParameters(d1 Driver) map[string]interface{} {
	raw, err := json.Marshal(driverParameters(d1))
	if err != nil {
		return nil
	}
	return parseParams(raw)
}

// driverParameters returns the parameters a driver is built from: the stored
// ones, or those parsed from its config. Each call returns a new map, since
// NewDriver may write to it.
func driverParameters(d1 Driver) map[string]interface{} {
	if d1.Parameters == nil {
		return parseParams(d1.Config)
	}
	params := make(map[string]interface{}, len(d1.Parameters))
	for k, v := range d1.Parameters {
		params[k] = v
	}
	return params
}

// reload replaces the running driver old with one built from updated, then
// saves updated. Connectors look drivers up on every use, so they pick up the
// new driver at once. The running driver is closed first, as the new one may
// need the same GPIO lines or bus handles. If the new driver cannot be built
// or saved, the old one is rebuilt and nothing is saved.
func (d *Drivers) reload(old, updated Driver, f hal.DriverFactory) error {
	d.Lock()
	defer d.Unlock()

	running, wasRunning := d.drivers[old.ID]
	if wasRunning {
		if err := running.Close(); err != nil {
			return fmt.Errorf("%w %s: %w", ErrDriverShutdown, old.ID, err)
		}
		delete(d.drivers, old.ID)
	}
	restore := func() {
		if !wasRunning {
			return
		}
		prev, err := f.NewDriver(driverParameters(old), d.bus)
		if err != nil {
			log.Println("driver-subsystem: failed to restore driver id:", old.ID, "Name:", old.Name, "Error:", err)
			return
		}
		d.drivers[old.ID] = prev
	}

	r, err := f.NewDriver(driverParameters(updated), d.bus)
	if err != nil {
		restore()
		return err
	}
	if err := d.store.update(updated.ID, updated); err != nil {
		if cErr := r.Close(); cErr != nil {
			log.Println("driver-subsystem: failed to close driver id:", updated.ID, "Error:", cErr)
		}
		restore()
		return err
	}
	log.Println("driver-subsystem: reloaded driver id:", updated.ID, "Name:", updated.Name)
	d.drivers[updated.ID] = r
	return nil
}

// ErrDriverShutdown means deleting or updating a driver stopped because
// Close failed.
var ErrDriverShutdown = errors.New("failed to close driver")

// ErrReadOnly means the driver is built in and cannot be changed or deleted.
var ErrReadOnly = errors.New("rpi driver is readonly")

func (d *Drivers) Delete(id string) error {
	if id == _rpi {
		return ErrReadOnly
	}
	d.Lock()
	defer d.Unlock()
	driver, ok := d.drivers[id]
	if ok {
		if err := driver.Close(); err != nil {
			return fmt.Errorf("%w %s: %w", ErrDriverShutdown, id, err)
		}
		delete(d.drivers, id)
	}
	return d.store.delete(id)
}

func (d *Drivers) Size() int {
	d.RLock()
	defer d.RUnlock()
	return len(d.drivers)
}
func (d *Drivers) List() ([]Driver, error) {
	ds, err := d.store.list()
	if err != nil {
		return nil, err
	}
	for i := range ds {
		d1 := &ds[i]
		dr, ok := d.lookup(d1.ID)
		if ok {
			d1.loadPinMap(dr)
		}
	}
	return ds, nil
}

// ListAll returns all persisted drivers plus the built-in Raspberry Pi driver.
func (d *Drivers) ListAll() ([]Driver, error) {
	ds, err := d.List()
	if err != nil {
		return nil, err
	}
	if dr, ok := d.lookup(_rpi); ok {
		piDriver := d.builtInDriver()
		piDriver.loadPinMap(dr)
		ds = append(ds, piDriver)
	}
	return ds, nil
}

func (d *Drivers) ListOptions() (map[string][]hal.ConfigParameter, error) {
	options := make(map[string][]hal.ConfigParameter)

	for k, v := range driversMap {
		if k != "rpi" {
			options[k] = v.GetParameters()
		}
	}
	return options, nil
}

func (d *Drivers) ValidateParameters(d1 Driver) (map[string][]string, error) {
	factory, err := AbstractFactory(d1.Type)
	if err != nil {
		return nil, err
	}
	if d1.Parameters == nil {
		d1.Parameters = parseParams(d1.Config)
	}

	_, failures := factory.ValidateParameters(d1.Parameters)
	return failures, nil
}

func (d *Drivers) Close() error {
	d.RLock()
	running := make([]hal.Driver, 0, len(d.drivers))
	for _, d1 := range d.drivers {
		running = append(running, d1)
	}
	d.RUnlock()
	for _, d1 := range running {
		if err := d1.Close(); err != nil {
			log.Println("device-manager: Failed to close driver. Error:", err)
		}
	}
	return nil
}
