package ato

import (
	"fmt"
	"log"
	"time"
)

// Only the worker touches its shutdown until it exits. After joining it,
// lifecycle operations must complete any unfinished step before replacing
// the worker. A failed write must never repeat a successful pump command.
type workerShutdown struct {
	transient bool
	ato       ATO
	stopPump  bool
	disable   bool
}

func (s *workerShutdown) finish(c *Controller) error {
	if s.stopPump {
		if err := c.stopPump(s.ato); err != nil {
			c.pendingOff.Store(s.ato.ID, true)
			return err
		}
		c.pendingOff.Delete(s.ato.ID)
		s.stopPump = false
	}
	// A transient command was never armed in storage. Its snapshot
	// may predate a rename made during the fill.
	if s.disable && !s.transient {
		a := s.ato
		a.Enable = false
		if err := c.repo.Update(a.ID, a); err != nil {
			return fmt.Errorf("failed to persist ATO disable: %w", err)
		}
		s.disable = false
	}
	return nil
}

func (c *Controller) stopPump(a ATO) (err error) {
	// Treat a driver panic during recovery like any other failed OFF.
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("pump shutdown panicked; check pump immediately: %v", r)
		}
	}()
	if a.Control && a.Pump != "" {
		if err := c.Control(a, 1); err != nil {
			return fmt.Errorf("pump shutdown failed; check pump immediately: %w", err)
		}
	}
	return nil
}

func (c *Controller) reportWorkerError(id string, err error) {
	log.Printf("ERROR: ATO %s: %v", id, err)
	if e := c.c.LogError("ato-"+id, err.Error()); e != nil {
		log.Printf("ERROR: recording ATO %s error: %v", id, e)
	}
}

// Stay in shutdown mode after a trip. Never poll the inlet or command ON
// again while waiting for a failed OFF or storage write to recover.
func (s *workerShutdown) retry(c *Controller, quit <-chan struct{}) {
	var reported string
	for {
		err := s.finish(c)
		if err == nil {
			return
		}
		// Avoid writing the same fault to the controller DB every second.
		if err.Error() != reported {
			c.reportWorkerError(s.ato.ID, err)
			reported = err.Error()
		}
		select {
		case <-quit:
			return // the joining caller retries the pending step
		case <-time.After(time.Second):
		}
	}
}

// Inline one-shot runs do not own a managed worker. Preserve edits made
// while waiting for the sensor instead of saving the run's old snapshot.
func (c *Controller) disableCurrent(id string) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	a, err := c.Get(id)
	if err != nil {
		return err
	}
	a.Enable = false
	return c.updateLocked(id, a)
}
