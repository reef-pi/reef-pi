package connectors

import (
	"errors"
	"fmt"
	"log"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/hal"

	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/utils"
)

const JackBucket = storage.JackBucket

// swagger:model jack
type Jack struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Pins    []int  `json:"pins"`
	Driver  string `json:"driver"` // can be either hal or pca9685
	Reverse bool   `json:"reverse"`
}

type Jacks struct {
	repo    jackRepository
	drivers *drivers.Drivers
}

func (j Jack) pwmChannel(channel int, drvrs *drivers.Drivers) (hal.PWMChannel, error) {
	d, err := drvrs.PWMDriver(j.Driver)
	if err != nil {
		return nil, fmt.Errorf("driver %s for jack %s not found: %v", j.Driver, j.Name, err)
	}
	ch, err := d.PWMChannel(channel)
	if err != nil {
		return nil, fmt.Errorf("%v (driver %s has PWM channels %s; pick another driver for other channels)", err, j.Driver, pwmChannelList(d.PWMChannels()))
	}
	return ch, nil
}

// pwmChannelList returns the driver's PWM channel numbers in numeric order,
// for error messages.
func pwmChannelList(chs []hal.PWMChannel) string {
	nums := make([]int, 0, len(chs))
	for _, ch := range chs {
		nums = append(nums, ch.Number())
	}
	sort.Ints(nums)
	parts := make([]string, len(nums))
	for i, n := range nums {
		parts[i] = strconv.Itoa(n)
	}
	return strings.Join(parts, ", ")
}

func (j Jack) IsValid(drvrs *drivers.Drivers) error {
	if j.Name == "" {
		return fmt.Errorf("Jack name cannot be empty")
	}
	if len(j.Pins) == 0 {
		return fmt.Errorf("Jack should have pins associated with it")
	}
	for _, pin := range j.Pins {
		_, err := j.pwmChannel(pin, drvrs)
		if err != nil {
			return fmt.Errorf("invalid pin %d: %v", pin, err)
		}
	}
	return nil
}

func NewJacks(drivers *drivers.Drivers, store storage.Store) *Jacks {
	return &Jacks{
		repo:    newJackRepository(store),
		drivers: drivers,
	}
}

func (c *Jacks) Setup() error {
	return c.repo.Setup()
}

func (c *Jacks) Get(id string) (Jack, error) {
	return c.repo.Get(id)
}

func (c *Jacks) List() ([]Jack, error) {
	return c.repo.List()
}

func (c *Jacks) Create(j Jack) error {
	if err := j.IsValid(c.drivers); err != nil {
		return err
	}

	return c.repo.Create(j)
}

func (c *Jacks) Update(id string, j Jack) error {
	if err := j.IsValid(c.drivers); err != nil {
		return err
	}
	return c.repo.Update(id, j)
}

func (c *Jacks) Delete(id string) error {
	_, err := c.Get(id)
	if err != nil {
		return err
	}
	return c.repo.Delete(id)
}

func (c *Jacks) LoadAPI(_ chi.Router) {}

type PinValues map[int]float64

func (pv PinValues) String() (res string) {
	for p, v := range pv {
		res += fmt.Sprintf("%d:%f ", p, v)
	}
	return
}

// Raspberry Pi OS applies group permissions asynchronously after PWM export.
// Allow udev a short window to finish before failing the first output update.
func setPWM(driver string, set func(float64) error, value float64) error {
	err := set(value)
	for retry := 0; driver == "rpi" && retry < 10 && errors.Is(err, os.ErrPermission); retry++ {
		time.Sleep(20 * time.Millisecond)
		err = set(value)
	}
	return err
}

func (jacks *Jacks) Control(id string, values PinValues) error {
	j, err := jacks.Get(id)
	if err != nil {
		return err
	}
	// Check every pin before writing any, so a bad value leaves all outputs as they were.
	type write struct {
		channel hal.PWMChannel
		value   float64
	}
	var writes []write
	for _, pin := range j.Pins {
		v, ok := values[pin]
		if !ok {
			continue
		}
		if !(v >= 0 && v <= 100) { // also rejects NaN
			return fmt.Errorf("invalid value:%f for pin: %d", v, pin)
		}
		channel, err := j.pwmChannel(pin, jacks.drivers)
		if err != nil {
			return fmt.Errorf("pin %d on jack %s has no driver: %v", pin, id, err)
		}
		writes = append(writes, write{channel, v})
	}
	for _, w := range writes {
		v := w.value
		if j.Reverse {
			v = 100 - v
		}
		if err := setPWM(j.Driver, w.channel.Set, v); err != nil {
			return err
		}
	}
	log.Println("connectors: jack", j.Name, "updated pwm values:", values)
	return nil
}

func (c *Jacks) control(w http.ResponseWriter, r *http.Request) {
	var v PinValues
	fn := func(id string) error {
		return c.Control(id, v)
	}
	utils.JSONUpdateResponse(&v, fn, w, r)
}

func (c *Jacks) get(w http.ResponseWriter, r *http.Request) {
	fn := func(id string) (interface{}, error) {
		return c.Get(id)
	}
	utils.JSONGetResponse(fn, w, r)
}

func (c *Jacks) list(w http.ResponseWriter, r *http.Request) {
	fn := func() (interface{}, error) {
		return c.List()
	}
	utils.JSONListResponse(fn, w, r)
}

func (c *Jacks) create(w http.ResponseWriter, r *http.Request) {
	var j Jack
	fn := func() error {
		return c.Create(j)
	}
	utils.JSONCreateResponse(&j, fn, w, r)
}

func (c *Jacks) update(w http.ResponseWriter, r *http.Request) {
	var j Jack
	fn := func(id string) error {
		return c.Update(id, j)
	}
	utils.JSONUpdateResponse(&j, fn, w, r)
}

func (c *Jacks) delete(w http.ResponseWriter, r *http.Request) {
	fn := func(id string) error {
		return c.Delete(id)
	}
	utils.JSONDeleteResponse(fn, w, r)
}
