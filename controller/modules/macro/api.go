package macro

import (
	"github.com/go-chi/chi/v5"
)

// LoadAPI is a no-op: macro routes are owned by the generated OA3 handler in controller/api.
func (t *Subsystem) LoadAPI(_ chi.Router) {}
