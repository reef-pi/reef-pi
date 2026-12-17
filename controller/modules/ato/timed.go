package ato

import "time"

func (c *Controller) cancelRevertLocked(id string) {
	if done := c.reverts[id]; done != nil {
		delete(c.reverts, id)
		close(done)
	}
}

// OnFor runs a timer command. Only its owner can reverse it. Joining a
// worker invalidates the old timer, even if its deadline just fired.
func (c *Controller) OnFor(id string, on bool, duration time.Duration) error {
	c.lifecycleMu.Lock()
	previous := c.shutdowns[id]
	err := c.onLocked(id, on)
	if err != nil || (on && previous != nil && previous == c.shutdowns[id]) {
		// An ignored retrigger does not own the existing fill.
		c.lifecycleMu.Unlock()
		return err
	}
	if c.reverts == nil {
		c.reverts = make(map[string]chan struct{})
	}
	done := make(chan struct{})
	c.reverts[id] = done
	c.lifecycleMu.Unlock()

	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-done:
		return nil
	case <-timer.C:
		c.lifecycleMu.Lock()
		defer c.lifecycleMu.Unlock()
		if c.reverts[id] != done {
			return nil
		}
		c.cancelRevertLocked(id)
		return c.onLocked(id, !on)
	}
}
