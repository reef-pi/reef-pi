package daemon

import (
	"log"
	"net/http"
	"os"
	"runtime"

	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/utils"
)

func loadSettings(store storage.Store) (settings.Settings, error) {
	return newSettingsRepository(store).Load()
}

func initializeSettings(store storage.Store) (settings.Settings, error) {
	if os.Getenv("DEV_MODE") == "1" || runtime.GOOS == "Windows" {
		settings.DefaultSettings.Capabilities.DevMode = true
		settings.DefaultSettings.Capabilities.Dashboard = true
		settings.DefaultSettings.Capabilities.Equipment = true
		settings.DefaultSettings.Capabilities.Timers = true
		settings.DefaultSettings.Capabilities.Lighting = true
		settings.DefaultSettings.Capabilities.Temperature = true
		settings.DefaultSettings.Capabilities.ATO = true
		settings.DefaultSettings.Capabilities.Macro = true
		settings.DefaultSettings.Capabilities.Doser = true
		settings.DefaultSettings.Capabilities.Ph = true
		settings.DefaultSettings.Capabilities.Camera = true
		settings.DefaultSettings.Capabilities.Journal = true

		settings.DefaultSettings.Address = "0.0.0.0:8080"
		log.Println("DEV_MODE environment variable set. Turning on dev_mode. Address set to localhost:8080")
	}
	if err := newSettingsRepository(store).Setup(settings.DefaultSettings); err != nil {
		log.Println("ERROR:Failed to create bucket:", Bucket, ". Error:", err)
		return settings.DefaultSettings, err
	}
	return settings.DefaultSettings, nil
}

func (r *ReefPi) GetSettings(w http.ResponseWriter, req *http.Request) {
	fn := func(_ string) (interface{}, error) {
		s, err := newSettingsRepository(r.store).Load()
		return &s, err
	}
	utils.JSONGetResponse(fn, w, req)
}

func (r *ReefPi) UpdateSettings(w http.ResponseWriter, req *http.Request) {
	s := settingsWithNewDefaults()
	fn := func(_ string) error {
		if err := s.Validate(); err != nil {
			return err
		}
		return newSettingsRepository(r.store).Update(s)
	}
	utils.JSONUpdateResponse(&s, fn, w, req)
}
