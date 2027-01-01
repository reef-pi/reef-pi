package temperature

import (
	"fmt"
	"path/filepath"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

var (
	mockSensors = []string{
		"/sys/bus/w1/devices/28-devmodeenable",
		"/sys/bus/w1/devices/10-devmodeenable",
	}
)

// LoadAPI is a no-op: temperature routes are owned by the generated OA3 handler in controller/api.
func (t *Controller) LoadAPI(_ chi.Router) {}

func (t *Controller) Sensors() ([]string, error) {
	fs := mockSensors
	if !t.devMode {
		files28, err := filepath.Glob("/sys/bus/w1/devices/28-*")
		if err != nil {
			return nil, err
		}
		files10, err := filepath.Glob("/sys/bus/w1/devices/10-*")
		if err != nil {
			return nil, err
		}
		fs = append(files28, files10...)
	}
	sensors := []string{}
	for _, f := range fs {
		sensors = append(sensors, filepath.Base(f))
	}
	return sensors, nil
}

// Usage is empty, not "not found", until the first sample (#3625).
func (t *Controller) Usage(id string) (telemetry.StatsResponse, error) {
	if _, err := t.Get(id); err != nil {
		return telemetry.StatsResponse{}, fmt.Errorf("%w: %w", storage.ErrDoesNotExist, err)
	}
	return telemetry.NoSamplesYet(t.statsMgr.Get(id))
}

func (t *Controller) CurrentReading(id string) (float64, error) {
	tc, err := t.Get(id)
	if err != nil {
		return 0, err
	}
	t.Lock()
	defer t.Unlock()
	return tc.currentValue, nil
}
