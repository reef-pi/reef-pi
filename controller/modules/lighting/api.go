package lighting

import (
	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/telemetry"
)

// Usage is empty, not "not found", until the first sample (#3625).
func (c *Controller) Usage(id string) (telemetry.StatsResponse, error) {
	if _, err := c.Get(id); err != nil {
		return telemetry.StatsResponse{}, err
	}
	return telemetry.NoSamplesYet(c.statsMgr.Get(id))
}

// LoadAPI is a no-op: lighting routes are owned by the generated OA3 handler in controller/api.
func (c *Controller) LoadAPI(_ chi.Router) {}
