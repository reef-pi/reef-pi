package temperature

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/hal"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/controller/utils"
)

const Bucket = storage.TemperatureBucket
const UsageBucket = storage.TemperatureUsageBucket
const CalibrationBucket = storage.TemperatureCalibrationBucket

type Controller struct {
	sync.Mutex
	c       controller.Controller
	repo    repository
	devMode bool
	// lifecycleMu orders worker starts and stops. It is never held together
	// with the controller mutex while a worker is joined, since workers take
	// that mutex to record readings.
	lifecycleMu sync.Mutex
	workers     utils.KeyedWorkers
	statsMgr    telemetry.StatsManager
	tcs         map[string]*TC
	calibrators map[string]hal.Calibrator
	ais         *connectors.AnalogInputs
}

func New(devMode bool, c controller.Controller) (*Controller, error) {
	return &Controller{
		c:           c,
		repo:        newRepository(c.Store()),
		devMode:     devMode,
		tcs:         make(map[string]*TC),
		calibrators: make(map[string]hal.Calibrator),
		statsMgr:    c.Telemetry().NewStatsManager(UsageBucket),
		ais:         c.DM().AnalogInputs(),
	}, nil
}

func (c *Controller) Setup() error {
	c.Lock()
	defer c.Unlock()
	if err := c.repo.Setup(); err != nil {
		return err
	}
	tcs, err := c.List()
	if err != nil {
		return err
	}
	for _, tc := range tcs {
		c.tcs[tc.ID] = tc
	}

	calibrations, err := c.repo.ListCalibrations()
	if err != nil {
		return err
	}
	for k, ms := range calibrations {
		calibrator, err := hal.CalibratorFactory(ms)
		if err == nil {
			c.calibrators[k] = calibrator
		}
		if err != nil {
			return err
		}
	}

	return nil
}

func (c *Controller) Start() {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.Lock()
	var enabled []*TC
	for _, t := range c.tcs {
		fn := func(d json.RawMessage) interface{} {
			var u controller.Observation
			json.Unmarshal(d, &u)
			return restoreObservation(u, time.Local)
		}
		if err := c.statsMgr.Load(t.ID, fn); err != nil {
			if !t.Enable && errors.Is(err, storage.ErrDoesNotExist) {
				// A disabled probe may never have collected a sample.
				c.statsMgr.Initialize(t.ID)
			} else {
				log.Println("ERROR: temperature subsystem. Failed to load usage. Error:", err)
			}
		}
		if t.Enable {
			enabled = append(enabled, t)
		}
	}
	c.Unlock()
	for _, t := range enabled {
		c.replaceWorkerLocked(nil, t)
	}
}

func (c *Controller) Stop() {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	// Save usage only after each loop has exited, so its last sample is kept.
	for _, id := range c.workers.StopAll() {
		if err := c.statsMgr.Save(id); err != nil {
			log.Println("ERROR: temperature controller. Failed to save usage. Error:", err)
		}
		log.Println("temperature subsystem: Saved usage data of sensor:", id)
	}
}

// replaceWorkerLocked must be called with lifecycleMu held. It stops and
// joins the current loop for tc.ID, switches off what old controlled and tc
// no longer does, then starts a new loop if tc is enabled, so two loops never
// drive the same heater or cooler.
func (c *Controller) replaceWorkerLocked(old, tc *TC) {
	c.workers.Stop(tc.ID)
	// Between the two loops, so neither is reading or writing old's state.
	c.releaseOutputs(old, tc)
	if !tc.Enable {
		return
	}
	c.workers.Start(tc.ID, func(quit <-chan struct{}) {
		c.run(tc, quit, true)
	})
}

func (c *Controller) On(id string, on bool) error {
	current, err := c.Get(id)
	if err != nil {
		return err
	}
	// Work on a copy: the running loop still reads the current controller.
	tc, err := current.clone()
	if err != nil {
		return err
	}
	tc.Enable = on
	if on && tc.OneShot {
		q := make(chan struct{})
		defer close(q)
		return c.Run(tc, q)
	}
	return c.Update(id, tc)
}

// InUse names the temperature controllers that read the analog input id.
func (c *Controller) InUse(depType, id string) ([]string, error) {
	var deps []string
	if depType != storage.AnalogInputBucket {
		return deps, nil
	}
	tcs, err := c.List()
	if err != nil {
		return deps, err
	}
	for _, tc := range tcs {
		if tc.AnalogInput == id {
			deps = append(deps, tc.Name)
		}
	}
	return deps, nil
}

func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("temperature subsystem does not support 'GetEntity' interface")
}

// Older samples store only the controller wall clock. New samples also
// preserve the exact instant, including during a daylight-saving fold.
func restoreObservation(u controller.Observation, zone *time.Location) controller.Observation {
	t := time.Time(u.Time)
	if u.TimeMS != 0 {
		t = time.UnixMilli(u.TimeMS).In(zone)
	} else if !t.IsZero() {
		t = time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), 0, 0, zone)
		u.TimeMS = t.UnixMilli()
	}
	u.Time = telemetry.TeleTime(t)
	return u
}
