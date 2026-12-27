package timer

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"

	cron "github.com/robfig/cron/v3"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

const _cronParserSpec = cron.Second | cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor

type Controller struct {
	runner *cron.Cron
	// mu guards cronIDs, which HTTP handlers, macros and cron jobs all change.
	mu      sync.Mutex
	cronIDs map[string]cron.EntryID
	// stop is closed by Stop, so pending reverts happen now instead of being
	// lost with the process.
	stop chan struct{}
	c    controller.Controller
	repo repository
}

func New(c controller.Controller) *Controller {
	return &Controller{
		cronIDs: make(map[string]cron.EntryID),
		stop:    make(chan struct{}),
		runner: cron.New(
			cron.WithParser(cron.NewParser(_cronParserSpec)),
			cron.WithChain(cron.Recover(cron.DefaultLogger)),
		),
		c:    c,
		repo: newRepository(c.Store()),
	}
}

func (c *Controller) Setup() error {
	return c.repo.Setup()
}

func (c *Controller) Start() {
	c.mu.Lock()
	select {
	case <-c.stop:
		c.stop = make(chan struct{})
	default:
	}
	c.mu.Unlock()
	if err := c.loadAllJobs(); err != nil {
		log.Println("ERROR: timer-subsystem: Failed to load timer jobs. Error:", err)
	}
	c.runner.Start()
}

// Stop reverts timers that are waiting to revert, then waits for running
// jobs, so a "skimmer off for 30 minutes" timer doesn't leave the skimmer off
// after a restart.
func (c *Controller) Stop() {
	c.mu.Lock()
	select {
	case <-c.stop:
	default:
		close(c.stop)
	}
	c.mu.Unlock()
	<-c.runner.Stop().Done()
}

func (c *Controller) stopChan() <-chan struct{} {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.stop
}

func (c *Controller) On(id string, on bool) error {
	j, err := c.Get(id)
	if err != nil {
		return err
	}
	j.Enable = on
	return c.Update(id, j)
}

func (c *Controller) InUse(depType, id string) ([]string, error) {
	var deps []string
	switch depType {
	case storage.MacroBucket,
		storage.EquipmentBucket,
		storage.ATOBucket,
		storage.CameraBucket,
		storage.DoserBucket,
		storage.LightingBucket,
		storage.PhBucket,
		storage.TemperatureBucket:
		ts, err := c.List()
		if err != nil {
			return deps, err
		}
		for _, timer := range ts {
			if timer.Type == depType {
				var m Trigger
				if err := json.Unmarshal(timer.Target, &m); err != nil {
					return deps, err
				}
				if m.ID == id {
					deps = append(deps, timer.Name)
				}
			}
		}
		return deps, nil
	default:
		return deps, fmt.Errorf("unknown dep type:%s", depType)
	}
}
func (c *Controller) Runner(j Job) (cron.Job, error) {
	switch j.Type {
	case "reminder":
		var reminder Reminder
		if err := json.Unmarshal(j.Target, &reminder); err != nil {
			return nil, err
		}
		return &ReminderRunner{
			t:     c.c.Telemetry(),
			title: "[reef-pi Reminder]" + reminder.Title,
			body:  reminder.Message,
		}, nil
	case storage.MacroBucket, storage.EquipmentBucket, storage.ATOBucket, storage.CameraBucket, storage.DoserBucket, storage.LightingBucket, storage.PhBucket, storage.TemperatureBucket:
		r, err := NewSubSystemRunner(j, c.c)
		if err != nil {
			return nil, err
		}
		r.(*SubSystemRunner).stop = c.stopChan()
		return r, nil
	default:
		return nil, fmt.Errorf("Failed to find suitable job runner")
	}
}
func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("journal subsystem does not support 'GetEntity' interface")
}
