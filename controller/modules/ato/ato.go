package ato

import (
	"fmt"
	"log"
	"time"

	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type Notify struct {
	Enable bool `json:"enable"`
	Max    int  `json:"max"`
}

// swagger:model ato
type ATO struct {
	ID             string        `json:"id"`
	IsMacro        bool          `json:"is_macro"`
	Inlet          string        `json:"inlet"`
	Pump           string        `json:"pump"`
	Period         time.Duration `json:"period"`
	Debounce       time.Duration `json:"debounce"`
	Control        bool          `json:"control"`
	Enable         bool          `json:"enable"`
	Notify         Notify        `json:"notify"`
	Name           string        `json:"name"`
	DisableOnAlert bool          `json:"disable_on_alert"`
	OneShotTimeout int           `json:"one_shot_timeout"`
	OneShot        bool          `json:"one_shot"`
}

func (a ATO) EName() string                { return a.Name }
func (a ATO) Status() (interface{}, error) { return ATO{}, nil }

// On starts a one-shot in the background so a macro can advance to its
// next step. A command must not arm a disabled ATO across a restart.
func (c *Controller) On(id string, b bool) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	return c.onLocked(id, b)
}

func (c *Controller) onLocked(id string, b bool) error {
	if c.stopped {
		return fmt.Errorf("ATO controller stopped")
	}
	a, err := c.repo.Get(id)
	if err != nil {
		return err
	}
	if _, pending := c.pendingOff.Load(id); pending && b {
		return fmt.Errorf("ATO %s is waiting for pump shutdown", id)
	}
	if b && a.OneShot {
		// Retriggers must not reset the sampling timer or interrupt shutdown.
		if _, active := c.oneShots.Load(id); active || (a.Enable && c.shutdowns[id] != nil) {
			return nil
		}
		if a.Period <= 0 {
			return fmt.Errorf("invalid check period: %d", a.Period)
		}
		if _, err := c.stopWorkerLocked(id); err != nil {
			return err
		}
		a.Enable = true
		c.oneShots.Store(id, true)
		c.startWorkerLocked(a)
		return nil
	}
	a.Enable = b
	return c.updateLocked(id, a)
}

func (c *Controller) active(id string) bool {
	_, running := c.oneShots.Load(id)
	_, pending := c.pendingOff.Load(id)
	return running || pending
}

// Report the live state to clients without persisting a transient command.
func (c *Controller) Get(id string) (ATO, error) {
	a, err := c.repo.Get(id)
	if err == nil && c.active(id) {
		a.Enable = true
	}
	return a, err
}
func (c *Controller) List() ([]ATO, error) {
	atos, err := c.repo.List()
	for i := range atos {
		if c.active(atos[i].ID) {
			atos[i].Enable = true
		}
	}
	return atos, err
}

func (c *Controller) Create(a ATO) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if a.Period <= 0 {
		return fmt.Errorf("Check period for ato controller must be greater than zero")
	}
	if a.OneShotTimeout < 0 || a.OneShotTimeout > 2147483647 {
		return fmt.Errorf("one-shot timeout must be between 0 and 2147483647 seconds")
	}
	var err error
	a, err = c.repo.Create(a)
	if err != nil {
		return err
	}
	c.statsMgr.Initialize(a.ID)
	if a.Enable {
		c.startWorkerLocked(a)
	}
	return nil
}

func (c *Controller) Update(id string, a ATO) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	return c.updateLocked(id, a)
}

// UpdateSettings preserves the enable state when a form changes only settings.
// A worker may finish disabling itself while we wait for it to exit.
func (c *Controller) UpdateSettings(id string, a ATO) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	return c.saveLocked(id, a, true)
}

func (c *Controller) updateLocked(id string, a ATO) error {
	return c.saveLocked(id, a, false)
}

func (c *Controller) saveLocked(id string, a ATO, preserveEnable bool) error {
	a.ID = id
	if a.Period <= 0 {
		return fmt.Errorf("Period should be positive. Supplied:%d", a.Period)
	}
	if a.OneShotTimeout < 0 || a.OneShotTimeout > 2147483647 {
		return fmt.Errorf("one-shot timeout must be between 0 and 2147483647 seconds")
	}
	before, err := c.Get(id)
	if err != nil {
		return err
	}
	// A command run owns only live state. Save a rename without resetting
	// sampling or copying the transient enable bit into the database.
	if _, running := c.oneShots.Load(id); running && (preserveEnable || a.Enable) {
		if !preserveEnable {
			return fmt.Errorf("ATO %s is already running", id)
		}
		stored, err := c.repo.Get(id)
		if err != nil {
			return err
		}
		stored.Name = a.Name
		a.Enable = stored.Enable
		if a != stored {
			return fmt.Errorf("stop ATO %s before changing control settings", id)
		}
		return c.repo.Update(id, stored)
	}
	// A retiring worker may persist an alert or one-shot completion. Join
	// before writing edits, and never silently re-arm a concurrent trip.
	hadWorker, err := c.stopWorkerLocked(id)
	if err != nil {
		return err
	}
	previous, err := c.Get(id)
	if err != nil {
		return err
	}
	if preserveEnable {
		a.Enable = previous.Enable
	} else if before.Enable && !previous.Enable && a.Enable {
		return fmt.Errorf("ATO %s disabled during update; reload before re-enabling", id)
	}
	if err := c.repo.Update(id, a); err != nil {
		if hadWorker && previous.Enable {
			c.startWorkerLocked(previous)
		}
		return err
	}
	if a.Enable {
		c.startWorkerLocked(a)
	}
	return nil
}

func (c *Controller) Reset(id string) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	if _, err := c.stopWorkerLocked(id); err != nil {
		return err
	}
	a, err := c.Get(id)
	if err != nil {
		return err
	}
	log.Println("ato-subsystem: resetting ato ", a.Name)
	if err := c.statsMgr.Delete(id); err != nil {
		log.Println("ERROR:  ato-subsystem: Failed to delete usage details for ato:", id, "error:", err)
	}
	if err := c.repo.DeleteUsage(id); err != nil {
		log.Println("ERROR:  ato-subsystem: Failed to delete usage details for ato:", id, "error:", err)
	}
	if a.Enable {
		c.startWorkerLocked(a)
	}
	return nil
}

func (c *Controller) Delete(id string) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	hadWorker, err := c.stopWorkerLocked(id)
	if err != nil {
		return err
	}
	a, err := c.repo.Get(id)
	if err != nil {
		return err
	}
	if err := c.repo.Delete(id); err != nil {
		if hadWorker && a.Enable {
			c.startWorkerLocked(a)
		}
		return err
	}
	return nil
}

// Check reads the sensor, drives the pump and sends alerts. The bool is true
// when an alert asks to disable the ATO (DisableOnAlert).
func (c *Controller) Check(a ATO) (int, bool, error) {
	return c.check(a, time.Time{})
}

func (c *Controller) check(a ATO, deadline time.Time) (int, bool, error) {
	if !a.Enable {
		return 0, false, nil
	}
	usage := Usage{
		Time: telemetry.TeleTime(time.Now()),
	}
	reading, err := c.Read(a)
	if err != nil {
		log.Println("ERROR: ato-subsystem. Failed to read ato sensor. Error:", err)
		c.c.LogError("ato-"+a.ID, "Failed to read ato sensor. Name:"+a.Name+". Error:"+err.Error())
		c.failSafeOnReadError(a)
		return 0, false, err
	}
	c.mu.Lock()
	delete(c.readFailed, a.ID)
	c.mu.Unlock()
	c.c.Telemetry().EmitMetric("ato", a.Name+"-state", float64(reading))
	log.Println("ato-subsystem: sensor:", a.Name, "state:", reading)
	if a.Control {
		shouldControl := true
		if a.Debounce > 0 && reading == 0 {
			c.mu.Lock()
			ls, ok := c.lowSince[a.ID]
			if !ok || ls == nil {
				now := time.Now()
				c.lowSince[a.ID] = &now
				shouldControl = false
			} else if time.Since(*ls) < a.Debounce*time.Second {
				shouldControl = false
			}
			c.mu.Unlock()
		} else if reading == 1 {
			c.mu.Lock()
			c.lowSince[a.ID] = nil
			c.mu.Unlock()
		}
		// The input read may have crossed the deadline.
		if reading == 0 && !deadline.IsZero() && !time.Now().Before(deadline) {
			return reading, false, fmt.Errorf("ATO %s timed out during sampling", a.ID)
		}
		if shouldControl {
			if err := c.Control(a, reading); err != nil {
				log.Println("ERROR: Failed to execute ato control logic. Error:", err)
				if a.OneShot {
					return reading, false, err
				}
			} else if reading == 0 && a.Pump != "" {
				// Charge the sampling interval only after an accepted ON.
				usage.Pump = int(a.Period)
			}
		}
	}
	c.statsMgr.Update(a.ID, usage)
	disable := c.NotifyIfNeeded(a, reading)
	return reading, disable, nil
}

// failSafeOnReadError turns the pump off when the level sensor cannot be read,
// because the water level is unknown and a pump left on can flood the tank.
// It acts once per run of failures; the next good reading resumes normal
// control, starting any debounce again. Macro pumps are left alone so a
// failing sensor does not run a macro on every check. One-shot runs already
// stop the pump through their shutdown path when a read fails.
func (c *Controller) failSafeOnReadError(a ATO) {
	if !a.Control || a.Pump == "" || a.IsMacro || a.OneShot {
		return
	}
	c.mu.Lock()
	already := c.readFailed[a.ID]
	delete(c.lowSince, a.ID)
	c.mu.Unlock()
	if already {
		return
	}
	if err := c.stopPump(a); err != nil {
		c.reportWorkerError(a.ID, err)
		return
	}
	c.mu.Lock()
	c.readFailed[a.ID] = true
	c.mu.Unlock()
}

func (c *Controller) Run(a ATO, quit chan struct{}) error {
	return c.run(a, quit, nil)
}

func (c *Controller) run(a ATO, quit <-chan struct{}, shutdown *workerShutdown) (runErr error) {
	defer func() {
		if r := recover(); r != nil {
			runErr = fmt.Errorf("ATO worker panicked: %v", r)
			if shutdown != nil {
				shutdown.stopPump, shutdown.disable = true, true
				shutdown.retry(c, quit)
			} else if err := c.stopPump(a); err != nil {
				runErr = fmt.Errorf("%v: %w", runErr, err)
			} else if err := c.disableCurrent(a.ID); err != nil {
				runErr = fmt.Errorf("%v: %w", runErr, err)
			}
		}
	}()
	if a.Period <= 0 {
		log.Printf("ERROR: ato-subsystem. Invalid period set for sensor:%s. Expected positive, found:%d\n", a.Name, a.Period)
		return fmt.Errorf("invalid check period:%d", a.Period)
	}
	// Bound the entire command, including the first sampling delay and
	// debounce. Low readings and retriggers must never extend this deadline.
	var timeout <-chan time.Time
	var deadline time.Time
	if a.OneShot && a.Control && a.OneShotTimeout > 0 {
		duration := time.Duration(a.OneShotTimeout) * time.Second
		deadline = time.Now().Add(duration)
		timer := time.NewTimer(duration)
		defer timer.Stop()
		timeout = timer.C
	}
	a.CreateFeed(c.c.Telemetry())
	ticker := time.NewTicker(a.Period * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-timeout:
			return c.timeoutRun(a, quit, shutdown)
		case <-ticker.C:
			if !deadline.IsZero() && !time.Now().Before(deadline) {
				return c.timeoutRun(a, quit, shutdown)
			}
			reading, disable, err := c.check(a, deadline)
			if disable {
				if shutdown == nil {
					if err := c.stopPump(a); err != nil {
						c.reportWorkerError(a.ID, err)
						return err
					}
					if err := c.disableCurrent(a.ID); err != nil {
						c.reportWorkerError(a.ID, err)
						return err
					}
					return nil
				}
				shutdown.stopPump, shutdown.disable = true, true
				shutdown.retry(c, quit)
				return nil
			}
			if a.OneShot {
				// A full tank has already commanded OFF in Check. With no
				// pump, the first low reading completes the sensor watch.
				complete := (a.Control && reading == 1) || (!a.Control && reading == 0)
				if !complete && err == nil {
					continue
				}
				if shutdown == nil {
					if err != nil {
						return err
					}
					return c.disableCurrent(a.ID)
				}
				// On read or control failure the pump may still be on.
				shutdown.stopPump = err != nil
				shutdown.disable = true
				shutdown.retry(c, quit)
				return err
			}
		case <-quit:
			if shutdown == nil {
				return c.stopPump(a)
			}
			shutdown.stopPump = true
			return shutdown.finish(c)
		}
	}
}

func (c *Controller) timeoutRun(a ATO, quit <-chan struct{}, shutdown *workerShutdown) error {
	if shutdown != nil {
		shutdown.stopPump, shutdown.disable = true, true
		shutdown.retry(c, quit)
	} else {
		if err := c.stopPump(a); err != nil {
			return err
		}
		if err := c.disableCurrent(a.ID); err != nil {
			return err
		}
	}
	return fmt.Errorf("ATO %s reached its one-shot timeout of %d seconds", a.ID, a.OneShotTimeout)
}

func (c *Controller) Read(a ATO) (int, error) {
	return c.inlets.Read(a.Inlet)
}

func (a ATO) CreateFeed(t telemetry.Telemetry) {
	if a.Enable {
		t.CreateFeedIfNotExist("ato-" + a.Name + "-state")
	}
	if a.Pump != "" {
		t.CreateFeedIfNotExist("ato-" + a.Name + "-usage")
	}
}
