package lighting

import (
	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/telemetry"
)

func (c *Controller) Usage(id string) (telemetry.StatsResponse, error) {
	return c.statsMgr.Get(id)
}

// LoadAPI is a no-op: lighting routes are owned by the generated OA3 handler in controller/api.
func (c *Controller) LoadAPI(_ chi.Router) {}
