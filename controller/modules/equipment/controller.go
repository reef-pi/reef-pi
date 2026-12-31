package equipment

import (
	"encoding/json"
	"fmt"
	"log"
	"slices"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type Controller struct {
	commandMu sync.Mutex
	store     storage.Store
	telemetry telemetry.Telemetry
	repo      repository
	outlets   *connectors.Outlets
}

func New(c controller.Controller) *Controller {
	e := &Controller{
		telemetry: c.Telemetry(),
		store:     c.Store(),
		repo:      newRepository(c.Store()),
		outlets:   c.DM().Outlets(),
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
	if err := c.outlets.Configure(eq.Outlet, eq.On); err != nil {
		return err
	}
	m := 0.0
	if eq.On {
		m = 1.0
	}
	c.telemetry.EmitMetric("equipment", eq.Name+"-state", m)
	return nil
}
func (c *Controller) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("equipment subsystem does not support 'GetEntity' interface")
}
