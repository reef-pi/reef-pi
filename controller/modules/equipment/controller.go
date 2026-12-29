package equipment

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/hal"
)

// reportedStateInterval is how often equipment state is read back from
// devices that report it, such as Tasmota plugs.
const reportedStateInterval = time.Minute

type Controller struct {
	commandMu sync.Mutex
	store     storage.Store
	telemetry telemetry.Telemetry
	repo      repository
	outlets   *connectors.Outlets

	// writes counts outlet writes, so a device answer that a write may have
	// overtaken is not recorded.
	writes        atomic.Uint64
	stateInterval time.Duration
	quit          chan struct{}
	// unreadable holds the equipment whose device did not answer the last
	// time, so a device that stays offline is logged once, not every minute.
	unreadable map[string]bool
}

func New(c controller.Controller) *Controller {
	e := &Controller{
		telemetry:     c.Telemetry(),
		store:         c.Store(),
		repo:          newRepository(c.Store()),
		outlets:       c.DM().Outlets(),
		stateInterval: reportedStateInterval,
		unreadable:    make(map[string]bool),
	}
	c.DM().OnDriverReload(e.driverReloaded)
	return e
}

// driverReloaded applies the saved state again to the equipment on outlets of
// a rebuilt driver: the new driver starts with every output off.
func (c *Controller) driverReloaded(driverID string) {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: equipment subsystem: cannot restore equipment after driver", driverID, "was reloaded:", err)
		return
	}
	for _, eq := range eqs {
		o, err := c.outlets.Get(eq.Outlet)
		if err != nil || o.Driver != driverID {
			continue
		}
		if err := c.updateOutlet(eq); err != nil {
			log.Println("ERROR: equipment subsystem: failed to restore", eq.Name, "after driver", driverID, "was reloaded:", err)
		}
	}
}

func (c *Controller) Setup() error {
	return c.repo.Setup()
}

// Read persisted assignments before restoring any outputs. The ATO subsystem
// may not have started yet, and a transient fill is deliberately not armed on disk.
func (c *Controller) atoPumps() (map[string]bool, error) {
	pumps := make(map[string]bool)
	buckets, err := c.store.Buckets()
	if err != nil || !slices.Contains(buckets, storage.ATOBucket) {
		return pumps, err
	}
	err = c.store.List(storage.ATOBucket, func(_ string, raw []byte) error {
		var target struct {
			Pump    string `json:"pump"`
			Control bool   `json:"control"`
			IsMacro bool   `json:"is_macro"`
		}
		if err := json.Unmarshal(raw, &target); err != nil {
			return err
		}
		if target.Control && !target.IsMacro && target.Pump != "" {
			pumps[target.Pump] = true
		}
		return nil
	})
	return pumps, err
}

func (c *Controller) Start() {
	// Restore the saved state first, so the device's answer is compared
	// with what reef-pi wrote, then follow changes made outside reef-pi.
	defer c.watchReportedState()
	pumps, err := c.atoPumps()
	if err != nil {
		log.Println("ERROR: cannot verify ATO assignments, skipping equipment restore:", err)
		return
	}
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: equipment subsystem: failed to list equipment. Error:", err)
		return
	}
	for _, eq := range eqs {
		forceOff := eq.StayOffOnBoot || pumps[eq.ID]
		if forceOff {
			eq.On = false
		}
		if err := c.updateOutlet(eq); err != nil {
			log.Println("ERROR: equipment subsystem: Failed to sync equipment", eq.Name, ". Error:", err)
			continue
		}
		if forceOff {
			// Never roll a safety OFF back to ON if recording the change fails.
			if err := c.repo.Update(eq.ID, eq); err != nil {
				log.Println("ERROR: equipment subsystem: cannot record boot OFF", eq.Name, err)
			}
		}
		if eq.On && eq.BootDelay > 0 {
			log.Printf("INFO: equipment subsystem: waiting %d second(s) after powering on %s\n", eq.BootDelay, eq.Name)
			time.Sleep(time.Duration(eq.BootDelay) * time.Second)
		}
	}
	log.Println("INFO: equipment subsystem: Finished syncing all equipment")
}

func (c *Controller) Stop() {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.quit != nil {
		close(c.quit)
		c.quit = nil
	}
}

func (c *Controller) watchReportedState() {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.quit != nil {
		return
	}
	quit := make(chan struct{})
	c.quit = quit
	go func() {
		ticker := time.NewTicker(c.stateInterval)
		defer ticker.Stop()
		for {
			select {
			case <-quit:
				return
			case <-ticker.C:
				c.adoptReportedState()
			}
		}
	}()
}

// adoptReportedState records the state a device reports when it was switched
// outside reef-pi: by its button, its own web UI, or a power cut that only
// reset the device. reef-pi does not switch it back. Only an answer from the
// device counts: when the driver cannot ask, or the device does not answer,
// the equipment keeps its saved state.
func (c *Controller) adoptReportedState() {
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: equipment: cannot list equipment to read device state:", err)
		return
	}
	for _, eq := range eqs {
		writes := c.writes.Load()
		on, err := c.reportedState(eq.Outlet)
		if errors.Is(err, hal.ErrStateNotReported) {
			continue
		}
		if err != nil {
			if !c.unreadable[eq.ID] {
				log.Println("WARNING: equipment: cannot read the state of", eq.Name, "from its device:", err)
			}
			c.unreadable[eq.ID] = true
			continue
		}
		if c.unreadable[eq.ID] {
			log.Println("INFO: equipment: the device of", eq.Name, "answers again")
			delete(c.unreadable, eq.ID)
		}
		c.adopt(eq.ID, on, writes)
	}
}

// reportedState asks the outlet's device whether the equipment is on.
func (c *Controller) reportedState(outlet string) (bool, error) {
	o, err := c.outlets.Get(outlet)
	if err != nil {
		return false, err
	}
	pin, err := c.outlets.HalPin(outlet)
	if err != nil {
		return false, err
	}
	on, err := pin.LastState()
	if err != nil {
		return false, err
	}
	if o.Reverse {
		on = !on
	}
	return on, nil
}

// adopt saves on as the equipment's state, unless an outlet was written since
// writes was read: the device may have answered before that write reached it.
func (c *Controller) adopt(id string, on bool, writes uint64) {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.writes.Load() != writes {
		return
	}
	eq, err := c.Get(id)
	if err != nil || eq.On == on {
		return
	}
	state := "off"
	if on {
		state = "on"
	}
	log.Println("INFO: equipment:", eq.Name, "was switched", state, "outside reef-pi. Recording it.")
	eq.On = on
	if err := c.repo.Update(id, eq); err != nil {
		log.Println("ERROR: equipment: cannot record the state of", eq.Name, "reported by its device:", err)
		return
	}
	c.emitState(eq)
}

func (c *Controller) InUse(depType, id string) ([]string, error) {
	var deps []string
	switch depType {
	case storage.OutletBucket:
		eqs, err := c.List()
		if err != nil {
			return deps, err
		}
		for _, eq := range eqs {
			if eq.Outlet == id {
				deps = append(deps, eq.Name)
			}
		}
		return deps, nil
	default:
		return deps, fmt.Errorf("unknown error type:%s", depType)
	}
}

func (c *Controller) On(id string, b bool) error {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	e, err := c.Get(id)
	if err != nil {
		return err
	}
	log.Println("Equipment:", e.Name, "On:", b)
	if e.On == b {
		// Control loops repeat the same command every tick. Still drive the
		// outlet, but skip the database write and its SD card fsync, which
		// every other module's switch would otherwise wait behind.
		return c.updateOutlet(e)
	}
	previous := e
	e.On = b
	return c.applyUpdate(previous, e)
}
func (c *Controller) updateOutlet(eq Equipment) error {
	c.writes.Add(1)
	if err := c.outlets.Configure(eq.Outlet, eq.On); err != nil {
		return err
	}
	c.emitState(eq)
	return nil
}

func (c *Controller) emitState(eq Equipment) {
	m := 0.0
	if eq.On {
		m = 1.0
	}
	c.telemetry.EmitMetric("equipment", eq.Name+"-state", m)
}
func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("equipment subsystem does not support 'GetEntity' interface")
}
