package connectors

import (
	"fmt"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/hal"

	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/controller/storage"
)

const AnalogInputBucket = storage.AnalogInputBucket

// swagger:model analogInput
type AnalogInput struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Pin    int    `json:"pin"`
	Driver string `json:"driver"` // can be either hal or pca9685
}

type AnalogInputs struct {
	repo    analogInputRepository
	drivers *drivers.Drivers
}

func (j AnalogInput) channel(drvrs *drivers.Drivers) (hal.AnalogInputPin, error) {
	d, err := drvrs.AnalogInputDriver(j.Driver)
	if err != nil {
		return nil, fmt.Errorf("driver %s for analog input %s not found: %v", j.Driver, j.Name, err)
	}
	return d.AnalogInputPin(j.Pin)
}

func (j AnalogInput) IsValid(drvrs *drivers.Drivers) error {
	if j.Name == "" {
		return fmt.Errorf("AnalogInput name cannot be empty")
	}
	_, err := j.channel(drvrs)
	if err != nil {
		return fmt.Errorf("invalid pin %d: %v", j.Pin, err)
	}
	return nil
}

func NewAnalogInputs(drivers *drivers.Drivers, store storage.Store) *AnalogInputs {
	return &AnalogInputs{
		repo:    newAnalogInputRepository(store),
		drivers: drivers,
	}
}

func (c *AnalogInputs) Setup() error {
	return c.repo.Setup()
}

func (c *AnalogInputs) Get(id string) (AnalogInput, error) {
	return c.repo.Get(id)
}

func (c *AnalogInputs) List() ([]AnalogInput, error) {
	return c.repo.List()
}

func (c *AnalogInputs) Create(j AnalogInput) error {
	if err := j.IsValid(c.drivers); err != nil {
		return err
	}

	return c.repo.Create(j)
}

func (c *AnalogInputs) Update(id string, j AnalogInput) error {
	if err := j.IsValid(c.drivers); err != nil {
		return err
	}
	return c.repo.Update(id, j)
}

func (c *AnalogInputs) Delete(id string) error {
	_, err := c.Get(id)
	if err != nil {
		return err
	}
	return c.repo.Delete(id)
}

func (c *AnalogInputs) LoadAPI(_ chi.Router) {}

func (ais *AnalogInputs) Read(id string) (float64, error) {
	j, err := ais.Get(id)
	if err != nil {
		return -1, err
	}
	ch, err := j.channel(ais.drivers)
	if err != nil {
		return -1, fmt.Errorf("pin %d on analog input %s has no driver: %v", j.Pin, id, err)
	}
	return ch.Value()
}
func (ais *AnalogInputs) Calibrate(id string, ms []hal.Measurement) error {
	j, err := ais.Get(id)
	if err != nil {
		return err
	}
	ch, err := j.channel(ais.drivers)
	if err != nil {
		return fmt.Errorf("pin %d on analog input %s has no driver: %v", j.Pin, id, err)
	}
	return ch.Calibrate(ms)
}
