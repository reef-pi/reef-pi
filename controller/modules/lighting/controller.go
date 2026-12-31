package lighting

import (
	"encoding/json"
	"fmt"

	"github.com/reef-pi/reef-pi/controller"

	"log"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

const Bucket = storage.LightingBucket
const UsageBucket = storage.LightingUsageBucket

type Config struct {
	Interval time.Duration `json:"interval"`
}

var DefaultConfig = Config{
	Interval: 15 * time.Second,
}

type Controller struct {
	sync.Mutex
	jacks    *connectors.Jacks
	config   Config
	c        controller.Controller
	repo     repository
	workers  map[string]lightWorker
	statsMgr telemetry.StatsManager
}

func New(conf Config, c controller.Controller) (*Controller, error) {
	l := &Controller{
		Mutex:    sync.Mutex{},
		c:        c,
		repo:     newRepository(c.Store()),
		jacks:    c.DM().Jacks(),
		config:   conf,
		workers:  make(map[string]lightWorker),
		statsMgr: c.Telemetry().NewStatsManager(UsageBucket),
	}
	c.DM().OnDriverReload(l.driverReloaded)
	return l, nil
}

// driverReloaded restarts the running lights on jacks of a rebuilt driver, so
// they set their channels at once instead of at the next tick: the new driver
// starts with every output off.
func (c *Controller) driverReloaded(driverID string) {
	c.Lock()
	defer c.Unlock()
	lights, err := c.List()
	if err != nil {
		log.Println("ERROR: light subsystem: cannot restore lights after driver", driverID, "was reloaded:", err)
		return
	}
	for _, l := range lights {
		if _, running := c.workers[l.ID]; !running {
			continue
		}
		j, err := c.jacks.Get(l.Jack)
		if err != nil || j.Driver != driverID {
			continue
		}
		c.startLight(l)
	}
}

func (c *Controller) Start() {
	c.Lock()
	defer c.Unlock()
	lights, err := c.List()
	if err != nil {
		log.Println("ERROR: light subsystem: Failed to list lights. Error:", err)
		return
	}
	for _, l := range lights {
		if !l.Enable {
			continue
		}
		fn := func(d json.RawMessage) interface{} {
			u := Usage{}
			json.Unmarshal(d, &u)
			return u
		}
		if err := c.statsMgr.Load(l.ID, fn); err != nil {
			log.Println("ERROR: lighting subsystem. Failed to load usage. Error:", err)
		}
		saved := l
		if err := c.validate(&l, &saved); err != nil {
			log.Println("ERROR: lighting subsystem. Failed to validate light on startup:", l.Name, "Error:", err)
			continue
		}
		c.startLight(l)
	}
}

func (c *Controller) Stop() {
	c.Lock()
	defer c.Unlock()
	for id := range c.workers {
		c.stopLight(id)
		if err := c.statsMgr.Save(id); err != nil {
			log.Println("ERROR: lighting subsystem: Failed to save usage of light:", id, "Error:", err)
		}
	}
	log.Println("Stopped lighting subsystem")
}

func (c *Controller) Setup() error {
	c.Lock()
	defer c.Unlock()
	return c.repo.Setup()
}

func (c *Controller) On(id string, on bool) error {
	l, err := c.Get(id)
	if err != nil {
		return err
	}
	l.Enable = on
	return c.Update(id, l)
}

func (c *Controller) InUse(depType, id string) ([]string, error) {
	var deps []string
	switch depType {
	case storage.JackBucket:
		lights, err := c.List()
		if err != nil {
			return deps, err
		}
		for _, l := range lights {
			if l.Jack == id {
				deps = append(deps, l.Name)
			}
		}
		return deps, nil
	default:
		return deps, fmt.Errorf("unknown dep type:%s", depType)
	}
}
func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("journal subsystem does not support 'GetEntity' interface")
}
