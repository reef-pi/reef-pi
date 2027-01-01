package device_manager

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/hal"
	"github.com/reef-pi/reef-pi/rpi/i2c"

	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/controller/utils"
)

type DeviceManager struct {
	bus                i2c.Bus
	store              storage.Store
	jacks              *connectors.Jacks
	outlets            *connectors.Outlets
	inlets             *connectors.Inlets
	ais                *connectors.AnalogInputs
	drivers            *drivers.Drivers
	telemetry          telemetry.Telemetry
	inletMonitorCtx    context.Context
	inletMonitorCancel context.CancelFunc
	inletMonitorWG     sync.WaitGroup
	inletMonitorOnce   sync.Once
	inletStates        inletStatePublisher
	reloadMu           sync.Mutex
	reloadHandlers     []func(driverID string)
}

// Inlets expose synchronous reads only, so publish their state from a small
// background sampler. ATO keeps its existing cadence and topic; this sampler
// adds the common inlet topic for consumers that need inlet-level telemetry.
const inletTelemetryInterval = time.Second
const inletTelemetryRetryInterval = 5 * time.Second

type metricEmitter interface {
	EmitMetric(string, string, float64)
}

type inletState struct {
	name  string
	value int
}

type inletStatePublisher struct {
	last    map[string]inletState
	retries map[string]inletStateRetry
}

type inletStateRetry struct {
	state       inletState
	nextAttempt time.Time
}

func (p *inletStatePublisher) publish(inlets *connectors.Inlets, t metricEmitter) {
	p.publishAt(inlets, t, time.Now())
}

func (p *inletStatePublisher) publishAt(inlets *connectors.Inlets, t metricEmitter, now time.Time) {
	items, err := inlets.List()
	if err != nil {
		log.Printf("device-manager: failed to list inlets for telemetry: %v", err)
		return
	}
	if p.last == nil {
		p.last = make(map[string]inletState)
	}
	if p.retries == nil {
		p.retries = make(map[string]inletStateRetry)
	}
	for _, inlet := range items {
		value, err := inlets.Read(inlet.ID)
		if err != nil {
			log.Printf("device-manager: failed to read inlet %s for telemetry: %v", inlet.Name, err)
			continue
		}
		state := inletState{name: inlet.Name, value: value}
		if previous, ok := p.last[inlet.ID]; ok && previous == state {
			continue
		}
		if retry, ok := p.retries[inlet.ID]; ok && retry.state == state && now.Before(retry.nextAttempt) {
			continue
		}
		if statusEmitter, ok := t.(interface {
			EmitMetricWithStatus(string, string, float64) error
		}); ok {
			if err := statusEmitter.EmitMetricWithStatus("inlet", inlet.Name+"-state", float64(value)); err != nil {
				p.retries[inlet.ID] = inletStateRetry{state: state, nextAttempt: now.Add(inletTelemetryRetryInterval)}
				continue
			}
		} else {
			t.EmitMetric("inlet", inlet.Name+"-state", float64(value))
		}
		p.last[inlet.ID] = state
		delete(p.retries, inlet.ID)
	}
}

func New(s settings.Settings, store storage.Store, t telemetry.Telemetry) (*DeviceManager, error) {
	mbus := i2c.MockBus()
	mbus.Bytes = make([]byte, 2) // ph sensor expects two bytes
	bus := i2c.Bus(mbus)
	if !s.Capabilities.DevMode && utils.RaspberryPiModel() != "" {
		b, err := i2c.Open(s.I2CBus)
		if err != nil {
			if !s.Capabilities.DevMode {
				bus = unavailableBus{err: err}
			}
			log.Println("ERROR: Failed to initialize i2c. Error:", err)
			t.LogError("device-manager", "Failed to initialize i2c. Error:"+err.Error())
		} else {
			bus = b
		}
	}
	if s.RPI_PWMFreq <= 0 {
		log.Println("ERROR: Invalid  RPI PWM frequency:", s.RPI_PWMFreq, " falling back on default 100Hz")
		s.RPI_PWMFreq = 100
	}
	monitorCtx, monitorCancel := context.WithCancel(context.Background())

	drvrs, err := drivers.NewDrivers(s, bus, store, t)
	if drvrs == nil {
		monitorCancel()
		return nil, fmt.Errorf("initialize drivers: %w", err)
	}
	if err != nil {
		log.Println("ERROR: failed to initialize drivers. Error:", err)
		t.LogError("device-manager", "failed to initialize drivers:"+err.Error())
	}
	log.Println("device-manager subsystem initialized with", drvrs.Size(), "drivers")

	dm := &DeviceManager{
		bus:                bus,
		drivers:            drvrs,
		jacks:              connectors.NewJacks(drvrs, store),
		outlets:            connectors.NewOutlets(drvrs, store),
		inlets:             connectors.NewInlets(drvrs, store),
		ais:                connectors.NewAnalogInputs(drvrs, store),
		telemetry:          t,
		inletMonitorCtx:    monitorCtx,
		inletMonitorCancel: monitorCancel,
	}
	drvrs.OnCreate = func(id string) {
		if err := dm.Provision(id); err != nil {
			log.Println("device-manager: auto-provision failed for driver", id, ":", err)
		}
	}
	drvrs.OnReload = dm.driverReloaded
	return dm, nil
}

// OnDriverReload registers fn to run after a driver is rebuilt from new
// parameters. A rebuilt driver starts with its outputs off, so a module that
// drives outlets or jacks uses this to apply their state again.
func (dm *DeviceManager) OnDriverReload(fn func(driverID string)) {
	dm.reloadMu.Lock()
	defer dm.reloadMu.Unlock()
	dm.reloadHandlers = append(dm.reloadHandlers, fn)
}

func (dm *DeviceManager) driverReloaded(id string) {
	dm.reloadMu.Lock()
	handlers := append([]func(string){}, dm.reloadHandlers...)
	dm.reloadMu.Unlock()
	for _, fn := range handlers {
		fn(id)
	}
}

func (dm *DeviceManager) Setup() error {
	if err := dm.jacks.Setup(); err != nil {
		return err
	}
	if err := dm.outlets.Setup(); err != nil {
		return err
	}
	if err := dm.inlets.Setup(); err != nil {
		return err
	}
	if err := dm.ais.Setup(); err != nil {
		return err
	}
	dm.inletMonitorOnce.Do(func() {
		dm.inletMonitorWG.Add(1)
		go dm.monitorInlets()
	})
	return nil
}

func (dm *DeviceManager) monitorInlets() {
	defer dm.inletMonitorWG.Done()
	ticker := time.NewTicker(inletTelemetryInterval)
	defer ticker.Stop()
	for {
		dm.inletStates.publish(dm.inlets, dm.telemetry)
		select {
		case <-dm.inletMonitorCtx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (dm *DeviceManager) Inlets() *connectors.Inlets {
	return dm.inlets
}
func (dm *DeviceManager) Outlets() *connectors.Outlets {
	return dm.outlets
}
func (dm *DeviceManager) AnalogInputs() *connectors.AnalogInputs {
	return dm.ais
}

func (dm *DeviceManager) Jacks() *connectors.Jacks {
	return dm.jacks
}

func (dm *DeviceManager) Drivers() *drivers.Drivers {
	return dm.drivers
}

// provisionOrder fixes the order in which capabilities are provisioned, so the
// result does not depend on Go's random map iteration.
var provisionOrder = []hal.Capability{hal.DigitalOutput, hal.DigitalInput, hal.PWM, hal.AnalogInput}

// provisionPlan returns, per capability, the pins that Provision should
// auto-create connectors for. A pin is skipped when the driver offers it for
// more than one capability (for example a PCA9685 channel is both a digital
// output and a PWM channel), because creating an outlet and a jack on the same
// physical channel makes every channel show as a conflict. Pins that already
// have a connector on this driver are skipped too, so provisioning again does
// not create duplicates. Skipped pins stay available for the user to assign.
func provisionPlan(pinmap map[string][]int, used map[int]bool) map[hal.Capability][]int {
	roles := make(map[int]int)
	for _, c := range provisionOrder {
		for _, pin := range pinmap[c.String()] {
			roles[pin]++
		}
	}
	plan := make(map[hal.Capability][]int)
	for _, c := range provisionOrder {
		for _, pin := range pinmap[c.String()] {
			if roles[pin] > 1 || used[pin] {
				continue
			}
			plan[c] = append(plan[c], pin)
		}
	}
	return plan
}

// usedPins returns the pins of the given driver that already have a connector.
func (dm *DeviceManager) usedPins(driverID string) map[int]bool {
	used := make(map[int]bool)
	if outlets, err := dm.outlets.List(); err == nil {
		for _, o := range outlets {
			if o.Driver == driverID {
				used[o.Pin] = true
			}
		}
	}
	if inlets, err := dm.inlets.List(); err == nil {
		for _, i := range inlets {
			if i.Driver == driverID {
				used[i.Pin] = true
			}
		}
	}
	if jacks, err := dm.jacks.List(); err == nil {
		for _, j := range jacks {
			if j.Driver == driverID {
				for _, pin := range j.Pins {
					used[pin] = true
				}
			}
		}
	}
	if ais, err := dm.ais.List(); err == nil {
		for _, ai := range ais {
			if ai.Driver == driverID {
				used[ai.Pin] = true
			}
		}
	}
	return used
}

// Provision auto-creates connectors for the pins exposed by the driver with the given ID.
// Outlets are created for DigitalOutput pins, Inlets for DigitalInput pins,
// Jacks for PWM pins, and AnalogInputs for AnalogInput pins. Pins offered for
// more than one capability, and pins already in use, are left for the user
// (see provisionPlan).
// Errors for individual connectors are logged but do not abort provisioning.
func (dm *DeviceManager) Provision(driverID string) error {
	dr, err := dm.drivers.Get(driverID)
	if err != nil {
		return fmt.Errorf("provision: driver %s not found: %w", driverID, err)
	}
	driverName := dr.Name
	plan := provisionPlan(dr.PinMap, dm.usedPins(driverID))

	for _, pin := range plan[hal.DigitalOutput] {
		o := connectors.Outlet{
			Name:   fmt.Sprintf("%s-%d", driverName, pin),
			Driver: driverID,
			Pin:    pin,
		}
		if err := dm.outlets.Create(o); err != nil {
			log.Printf("device-manager: provision outlet pin %d for driver %s: %v", pin, driverName, err)
		}
	}
	for _, pin := range plan[hal.DigitalInput] {
		i := connectors.Inlet{
			Name:   fmt.Sprintf("%s-%d", driverName, pin),
			Driver: driverID,
			Pin:    pin,
		}
		if err := dm.inlets.Create(i); err != nil {
			log.Printf("device-manager: provision inlet pin %d for driver %s: %v", pin, driverName, err)
		}
	}
	for _, pin := range plan[hal.PWM] {
		j := connectors.Jack{
			Name:   fmt.Sprintf("%s-%d", driverName, pin),
			Driver: driverID,
			Pins:   []int{pin},
		}
		if err := dm.jacks.Create(j); err != nil {
			log.Printf("device-manager: provision jack pin %d for driver %s: %v", pin, driverName, err)
		}
	}
	for _, pin := range plan[hal.AnalogInput] {
		ai := connectors.AnalogInput{
			Name:   fmt.Sprintf("%s-%d", driverName, pin),
			Driver: driverID,
			Pin:    pin,
		}
		if err := dm.ais.Create(ai); err != nil {
			log.Printf("device-manager: provision analog input pin %d for driver %s: %v", pin, driverName, err)
		}
	}
	return nil
}

func (dm *DeviceManager) LoadAPI(r chi.Router) {
	dm.outlets.LoadAPI(r)
	dm.inlets.LoadAPI(r)
	dm.jacks.LoadAPI(r)
	dm.ais.LoadAPI(r)
	dm.drivers.LoadAPI(r)
	r.Post("/api/drivers/{id}/provision", dm.provisionHandler)
}

func (dm *DeviceManager) provisionHandler(w http.ResponseWriter, r *http.Request) {
	id := utils.URLParam(r, "id")
	if err := dm.Provision(id); err != nil {
		utils.ErrorResponse(http.StatusInternalServerError, "Failed to provision. Error: "+err.Error(), w)
		return
	}
}

func (dm *DeviceManager) Close() error {
	dm.inletMonitorCancel()
	dm.inletMonitorWG.Wait()
	if err := dm.drivers.Close(); err != nil {
		return err
	}
	return dm.bus.Close()
}
