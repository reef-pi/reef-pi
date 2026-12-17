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
)

const Bucket = storage.TemperatureBucket
const UsageBucket = storage.TemperatureUsageBucket
const CalibrationBucket = storage.TemperatureCalibrationBucket

type Controller struct {
	sync.Mutex
	c           controller.Controller
	repo        repository
	devMode     bool
	quitters    map[string]chan struct{}
	wg          sync.WaitGroup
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
		quitters:    make(map[string]chan struct{}),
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
	c.Lock()
	defer c.Unlock()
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
		if !t.Enable {
			continue
		}
		quit := make(chan struct{})
		c.quitters[t.ID] = quit
		c.wg.Add(1)
		go func(tc *TC, q chan struct{}) {
			defer c.wg.Done()
			c.Run(tc, q)
		}(t, quit)
	}
}

func (c *Controller) Stop() {
	c.Lock()
	quitters := c.quitters
	c.quitters = make(map[string]chan struct{})
	c.Unlock()
	for id, quit := range quitters {
		close(quit)
		if err := c.statsMgr.Save(id); err != nil {
			log.Println("ERROR: temperature controller. Failed to save usage. Error:", err)
		}
		log.Println("temperature subsystem: Saved usage data of sensor:", id)
	}
	c.wg.Wait()
}

func (c *Controller) On(id string, on bool) error {
	tc, err := c.Get(id)
	if err != nil {
		return err
	}
	tc.SetEnable(on)
	if on && tc.OneShot {
		q := make(chan struct{})
		defer close(q)
		return c.Run(tc, q)
	}
	return c.Update(id, tc)
}

func (c *Controller) InUse(depType, id string) ([]string, error) {
	var deps []string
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
