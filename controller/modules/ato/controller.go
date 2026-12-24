package ato

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/controller/utils"
)

const Bucket = storage.ATOBucket
const UsageBucket = storage.ATOUsageBucket

type Controller struct {
	statsMgr     telemetry.StatsManager
	devMode      bool
	workers      utils.KeyedWorkers
	pendingOff   sync.Map // unresolved OFF commands, including after the worker exits
	oneShots     sync.Map // IDs of command-triggered runs, visible to Get and List
	shutdowns    map[string]*workerShutdown
	mu           *sync.Mutex
	lifecycleMu  sync.Mutex
	inlets       *connectors.Inlets
	c            controller.Controller
	repo         repository
	lowSince     map[string]*time.Time
	readFailed   map[string]bool // ATOs whose pump was turned off after a failed read
	stopped      bool
	reverts      map[string]chan struct{}
	workerRunner func(ATO, <-chan struct{}) error
}

func New(devMode bool, c controller.Controller) (*Controller, error) {
	con := &Controller{
		devMode:    devMode,
		shutdowns:  make(map[string]*workerShutdown),
		mu:         &sync.Mutex{},
		inlets:     c.DM().Inlets(),
		statsMgr:   c.Telemetry().NewStatsManager(UsageBucket),
		c:          c,
		repo:       newRepository(c.Store()),
		lowSince:   make(map[string]*time.Time),
		readFailed: make(map[string]bool),
	}
	return con, nil
}

func (c *Controller) inUseBy(matches func(ATO) bool) ([]string, error) {
	atos, err := c.List()
	if err != nil {
		return nil, err
	}

	deps := make([]string, 0, len(atos))
	for _, a := range atos {
		if matches(a) {
			deps = append(deps, a.Name)
		}
	}
	return deps, nil
}

func (c *Controller) sub(a ATO) (controller.Subsystem, error) {
	if a.IsMacro {
		return c.c.Subsystem(storage.MacroBucket)
	}
	return c.c.Subsystem(storage.EquipmentBucket)
}

func (c *Controller) Setup() error {
	return c.repo.Setup()
}

func (c *Controller) Start() {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.stopped = false
	atos, err := c.List()
	if err != nil {
		log.Println("ERROR: ato subsystem: Failed to list sensors. Error:", err)
		return
	}
	for _, a := range atos {
		if _, err := c.stopWorkerLocked(a.ID); err != nil {
			c.reportWorkerError(a.ID, err)
			continue
		}
		a, err := c.Get(a.ID)
		if err != nil {
			log.Println("ERROR: loading ATO:", err)
			continue
		}
		if !a.Enable {
			continue
		}
		fn := func(d json.RawMessage) interface{} {
			u := Usage{}
			json.Unmarshal(d, &u)
			return u
		}
		if err := c.statsMgr.Load(a.ID, fn); err != nil {
			log.Println("ERROR: ato controller. Failed to load usage. Error:", err)
		}
		c.startWorkerLocked(a)
	}
}

func (c *Controller) Stop() { _ = c.StopWithError() }

// StopWithError retries pending commands while equipment is available.
// No worker may outlive the device manager or storage.
func (c *Controller) StopWithError() error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.stopped = true
	for id := range c.reverts {
		c.cancelRevertLocked(id)
	}
	ids := c.workers.StopAll()
	// Give every pump a chance in each round before backing off.
	var result error
	for attempt := 0; attempt < 4 && len(c.shutdowns) > 0; attempt++ {
		if attempt > 0 {
			time.Sleep(100 * time.Millisecond)
		}
		result = nil
		for id, shutdown := range c.shutdowns {
			if err := shutdown.finish(c); err != nil {
				if attempt == 0 || attempt == 3 {
					c.reportWorkerError(id, err)
				}
				result = errors.Join(result, fmt.Errorf("ATO %s: %w", id, err))
				continue
			}
			delete(c.shutdowns, id)
		}
	}
	for _, id := range ids {
		if err := c.statsMgr.Save(id); err != nil {
			log.Println("ERROR: ato controller. Failed to save usage. Error:", err)
		}
		log.Println("ato subsystem: Saved usage data of sensor:", id)
	}
	return result
}

// Worker lifecycle helpers must be called with lifecycleMu held. The worker
// itself does not acquire lifecycleMu when exiting, so joining here cannot
// block on the debounce mutex or the lifecycle mutex.
func (c *Controller) startWorkerLocked(a ATO) {
	_, transient := c.oneShots.Load(a.ID)
	shutdown := &workerShutdown{ato: a, transient: transient}
	c.shutdowns[a.ID] = shutdown
	c.workers.Start(a.ID, func(quit <-chan struct{}) {
		defer c.oneShots.Delete(a.ID)
		var err error
		if c.workerRunner != nil {
			err = c.workerRunner(a, quit)
		} else {
			err = c.run(a, quit, shutdown)
		}
		if err != nil {
			c.reportWorkerError(a.ID, err)
		}
	})
}

func (c *Controller) stopWorkerLocked(id string) (bool, error) {
	c.cancelRevertLocked(id)
	hadWorker := c.workers.Stop(id)
	if shutdown := c.shutdowns[id]; shutdown != nil {
		if err := shutdown.finish(c); err != nil {
			// A failed edit/reset/delete must not cancel a pending OFF.
			// Only resume shutdown, never the sensor loop.
			c.workers.Start(id, func(quit <-chan struct{}) { shutdown.retry(c, quit) })
			return hadWorker, err
		}
		delete(c.shutdowns, id)
	}
	return hadWorker, nil
}

func (c *Controller) Control(a ATO, reading int) error {
	if a.Pump == "" {
		log.Println("ato-subsystem: control enabled but pump not set. Skipping")
		return nil
	}
	sub, err := c.sub(a)
	if err != nil {
		return err
	}
	switch reading {
	case 1:
		return sub.On(a.Pump, false)
	default:
		return sub.On(a.Pump, true)
	}
}

func (c *Controller) InUse(depType, id string) ([]string, error) {
	switch depType {
	case storage.EquipmentBucket:
		return c.inUseBy(func(a ATO) bool {
			return a.Pump == id && !a.IsMacro
		})
	case storage.InletBucket:
		return c.inUseBy(func(a ATO) bool {
			return a.Inlet == id
		})
	case storage.MacroBucket:
		return c.inUseBy(func(a ATO) bool {
			return a.IsMacro && a.Pump == id
		})
	default:
		return nil, fmt.Errorf("unknown dependency type:%s", depType)
	}
}

func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return c.Get(id)
}
