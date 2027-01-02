package equipment

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"sync"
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

	stateInterval time.Duration
	// quit stops the read loop and done closes once it returned; stopped is
	// set by Stop, so a Start still restoring outputs does not start it.
	quit    chan struct{}
	done    chan struct{}
	stopped bool
	// unreadable holds the equipment whose device did not answer the last
	// time, so a device that stays offline is logged once, not every minute.
	unreadable map[string]bool
	logError   func(id, msg string) error
	// subsystem looks up the other modules, to ask the doser whether it
	// already drives an outlet.
	subsystem func(string) (controller.Subsystem, error)

	// outletLocks holds a *sync.Mutex per outlet id. A write and a read of
	// a driver's in-memory state never overlap: most drivers keep the state
	// they last wrote in a field without a lock of their own. Reads that ask
	// the device are not taken under it, so commands never wait on the network.
	outletLocks sync.Map

	// reportedMu guards the maps below, which the read loop, the commands
	// and the API share. reported is keyed by equipment id; the others by
	// outlet id, since equipment saved by reef-pi 6 may share an outlet.
	reportedMu sync.Mutex
	reported   map[string]ReportedState
	// disagrees holds the outlets whose device reports another state than
	// the one reef-pi wrote, so each disagreement is logged once.
	disagrees map[string]bool
	// generation counts the writes to each outlet, before and after each
	// one, so an answer a write may have overtaken is dropped.
	generation map[string]uint64
	// written is the state reef-pi last wrote to each outlet, as equipment
	// state (before Reverse). Only outlets reef-pi has written since it
	// started are compared with their device: before that, a difference
	// says nothing about the device.
	written map[string]bool
}

func New(c controller.Controller) *Controller {
	e := &Controller{
		telemetry:     c.Telemetry(),
		store:         c.Store(),
		repo:          newRepository(c.Store()),
		outlets:       c.DM().Outlets(),
		stateInterval: reportedStateInterval,
		unreadable:    make(map[string]bool),
		logError:      c.LogError,
		subsystem:     c.Subsystem,
		reported:      make(map[string]ReportedState),
		disagrees:     make(map[string]bool),
		generation:    make(map[string]uint64),
		written:       make(map[string]bool),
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
	c.commandMu.Lock()
	c.stopped = false
	c.commandMu.Unlock()
	// Restore the saved state first, so the device's answer is compared
	// with what reef-pi wrote, then read back what the devices report.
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

// Stop ends the read loop and waits for a sweep still running, so a Start
// that follows never runs two loops at once.
func (c *Controller) Stop() {
	c.commandMu.Lock()
	c.stopped = true
	quit, done := c.quit, c.done
	c.quit, c.done = nil, nil
	c.commandMu.Unlock()
	if quit != nil {
		close(quit)
		<-done
	}
}

func (c *Controller) watchReportedState() {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.quit != nil || c.stopped {
		return
	}
	quit, done := make(chan struct{}), make(chan struct{})
	c.quit, c.done = quit, done
	go func() {
		defer close(done)
		ticker := time.NewTicker(c.stateInterval)
		defer ticker.Stop()
		for {
			select {
			case <-quit:
				return
			case <-ticker.C:
				c.readReportedStateUntil(quit)
			}
		}
	}()
}

// readReportedState reads back the state of every equipment's output and
// keeps it beside the state reef-pi wants. It never changes the wanted state
// and never writes the output: a device switched outside reef-pi, by its
// button, its own web UI or a power cut, is reported and logged under
// Errors, and reef-pi applies its wanted state again at the next restart or
// command, as it always has.
func (c *Controller) readReportedState() { c.readReportedStateUntil(nil) }

// readReportedStateUntil is readReportedState, stopping between equipment
// once quit is closed, so Stop does not wait for every offline device.
func (c *Controller) readReportedStateUntil(quit <-chan struct{}) {
	eqs, err := c.List()
	if err != nil {
		log.Println("ERROR: equipment: cannot list equipment to read device state:", err)
		return
	}
	for _, eq := range eqs {
		select {
		case <-quit:
			return
		default:
		}
		gen := c.generationOf(eq.Outlet)
		on, err := c.reportedState(eq.Outlet)
		rs := ReportedState{State: stateName(on), Source: SourceDevice, SampledAt: time.Now(), outlet: eq.Outlet}
		switch {
		case errors.Is(err, hal.ErrStateNotReported):
			rs.Source = SourceDriverLatch
		case err != nil:
			if !c.unreadable[eq.ID] {
				log.Println("WARNING: equipment: cannot read the state of", eq.Name, "from its device:", err)
			}
			c.unreadable[eq.ID] = true
			rs.State = StateUnknown
			rs.Error = err.Error()
		default:
			if c.unreadable[eq.ID] {
				log.Println("INFO: equipment: the device of", eq.Name, "answers again")
				delete(c.unreadable, eq.ID)
			}
		}
		c.record(eq, rs, gen)
	}
}

// reportedState asks the outlet's driver whether the equipment is on. With
// hal.ErrStateNotReported it still returns the state the driver last wrote.
func (c *Controller) reportedState(outlet string) (bool, error) {
	o, err := c.outlets.Get(outlet)
	if err != nil {
		return false, err
	}
	pin, err := c.outlets.HalPin(outlet)
	if err != nil {
		return false, err
	}
	// A pin that asks its device shares nothing with Write and may take
	// seconds to answer: reading it under the outlet lock would hold up
	// commands. A write that overlaps the read is caught by the generation.
	// Other pins answer from memory at once, and must not race a write.
	if _, asks := pin.(hal.DeviceStateReader); !asks {
		defer c.lockOutlet(outlet)()
	}
	on, err := pin.LastState()
	if err != nil && !errors.Is(err, hal.ErrStateNotReported) {
		return false, err
	}
	if o.Reverse {
		on = !on
	}
	return on, err
}

func (c *Controller) generationOf(outlet string) uint64 {
	c.reportedMu.Lock()
	defer c.reportedMu.Unlock()
	return c.generation[outlet]
}

// record keeps rs as eq's reported state, unless eq's outlet was written
// since gen was read: the answer may predate that write. When the device
// itself reports another state than the one reef-pi last wrote to the
// outlet, it logs it under Errors once, until they agree again.
func (c *Controller) record(eq Equipment, rs ReportedState, gen uint64) {
	c.reportedMu.Lock()
	defer c.reportedMu.Unlock()
	if c.generation[eq.Outlet] != gen {
		return
	}
	rs.outlet = eq.Outlet
	c.reported[eq.ID] = rs
	if rs.Source != SourceDevice || rs.State == StateUnknown {
		return
	}
	want, ok := c.written[eq.Outlet]
	if !ok {
		return
	}
	if rs.State == stateName(want) {
		delete(c.disagrees, eq.Outlet)
		return
	}
	if c.disagrees[eq.Outlet] {
		return
	}
	c.disagrees[eq.Outlet] = true
	msg := fmt.Sprintf("%s is %s on its device, but reef-pi has it %s. It was switched outside reef-pi; reef-pi leaves it as it is until it is switched again or reef-pi restarts.", eq.Name, rs.State, stateName(want))
	log.Println("WARNING: equipment:", msg)
	if err := c.logError("equipment-"+eq.ID, msg); err != nil {
		log.Println("ERROR: equipment: cannot log the state reported by", eq.Name, err)
	}
}

// beginWrite marks that outlet is about to be written, so an answer read
// from here on is dropped.
func (c *Controller) beginWrite(outlet string) {
	c.reportedMu.Lock()
	defer c.reportedMu.Unlock()
	c.generation[outlet]++
}

// endWrite marks that a write of on to outlet finished, so an answer read
// while it ran is dropped too. A last answer that agrees with a successful
// write still holds, so a control loop repeating the same command keeps it;
// any other answer for that outlet is dropped until the next read. A
// disagreement already logged is forgotten only when reef-pi writes another
// state.
func (c *Controller) endWrite(outlet string, on bool, ok bool) {
	c.reportedMu.Lock()
	defer c.reportedMu.Unlock()
	c.generation[outlet]++
	for id, rs := range c.reported {
		if rs.outlet == outlet && (!ok || rs.State != stateName(on)) {
			delete(c.reported, id)
		}
	}
	if !ok {
		return
	}
	if prev, has := c.written[outlet]; !has || prev != on {
		delete(c.disagrees, outlet)
	}
	c.written[outlet] = on
}

// writeOutlet writes on to outlet, tracking the write for the read loop.
func (c *Controller) writeOutlet(outlet string, on bool) error {
	defer c.lockOutlet(outlet)()
	c.beginWrite(outlet)
	err := c.outlets.Configure(outlet, on)
	c.endWrite(outlet, on, err == nil)
	return err
}

// lockOutlet locks outlet's output against other reads and writes of it,
// and returns the unlock.
func (c *Controller) lockOutlet(outlet string) func() {
	m, _ := c.outletLocks.LoadOrStore(outlet, &sync.Mutex{})
	mu := m.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

// forgetEquipment drops the reported state of a deleted equipment.
func (c *Controller) forgetEquipment(id string) {
	c.reportedMu.Lock()
	defer c.reportedMu.Unlock()
	delete(c.reported, id)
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
	if err := c.writeOutlet(eq.Outlet, eq.On); err != nil {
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
