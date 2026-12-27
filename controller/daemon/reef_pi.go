package daemon

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"runtime"
	"time"

	sd "github.com/coreos/go-systemd/v22/daemon"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager"
	"github.com/reef-pi/reef-pi/controller/liveness"
	equipmentModule "github.com/reef-pi/reef-pi/controller/modules/equipment"
	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/controller/utils"
)

const Bucket = storage.ReefPiBucket

type ReefPi struct {
	version    string
	a          utils.Auth
	store      storage.Store
	settings   settings.Settings
	telemetry  telemetry.Telemetry
	h          telemetry.HealthChecker
	dm         *device_manager.DeviceManager
	subsystems *controller.SubsystemComposite
	equipment  *equipmentModule.Controller
	errLog     *errorLogLimiter
	server     *http.Server
	// notify and watchdogTimeout talk to systemd; tests replace them.
	notify          notifyFunc
	watchdogTimeout func() (time.Duration, error)
	watchdog        *systemdWatchdog
	// trustedProxies are the CIDR prefixes of reverse proxies whose
	// X-Forwarded-For header names the client, from config.yaml.
	trustedProxies []string
	// liveness holds the control loops whose progress gates the watchdog.
	liveness *liveness.Registry
	mdns     *mdnsPublisher
	// mdnsConnect reaches the mDNS responder; nil means avahi. Tests
	// replace it.
	mdnsConnect func() (mdnsResponder, error)
}

func New(version, database string) (*ReefPi, error) {
	store, err := storage.NewStore(database)
	if err != nil {
		log.Println("ERROR: Failed to create store. DB:", database)
		return nil, fmt.Errorf("create store %q: %w", database, err)
	}

	return newReefPi(version, store)
}

// NewFromConfig is New with the rest of the daemon config applied.
func NewFromConfig(version string, conf Config) (*ReefPi, error) {
	r, err := New(version, conf.Database)
	if err != nil {
		return nil, err
	}
	r.trustedProxies = conf.TrustedProxies
	return r, nil
}

func newReefPi(version string, store storage.Store) (r *ReefPi, err error) {
	defer func() {
		if err != nil {
			err = errors.Join(err, store.Close())
		}
	}()

	s, err := loadOrInitializeSettings(store)
	if err != nil {
		return nil, err
	}
	if !s.Pprof {
		// Go samples allocations for heap profiles from process start, and the
		// records take memory. Without pprof nothing can read them. With pprof
		// on, the rate stays at its default, so profiles cover the whole run.
		runtime.MemProfileRate = 0
	}
	errLog := newErrorLogLimiter(errorLogInterval, func(id, msg string, n int) error {
		return newErrorRepository(store).LogN(id, msg, n)
	})
	fn := errLog.Log
	tele := telemetry.Initialize(s.Name, Bucket, store, fn, s.Prometheus)

	auth, err := utils.NewAuthWithHTTPS(Bucket, store, s.HTTPS)
	if err != nil {
		return nil, fmt.Errorf("initialize auth: %w", err)
	}

	dm, err := device_manager.New(s, store, tele)
	if err != nil {
		return nil, fmt.Errorf("initialize device manager: %w", err)
	}
	r = &ReefPi{
		store:      store,
		settings:   s,
		telemetry:  tele,
		subsystems: controller.NewSubsystemComposite(),
		version:    version,
		a:          auth,
		errLog:     errLog,
		dm:         dm,
		liveness:   liveness.New(),
		notify:     sdNotify,
		watchdogTimeout: func() (time.Duration, error) {
			return sd.SdWatchdogEnabled(false)
		},
	}
	if s.Capabilities.HealthCheck {
		r.h = telemetry.NewHealthChecker(Bucket, 1*time.Minute, s.HealthCheck, tele, store)
		r.h.SetLiveness(r.liveness)
	}
	return r, nil
}

func (r *ReefPi) Start() error {
	if err := r.setUpErrorBucket(); err != nil {
		return err
	}
	if err := r.dm.Setup(); err != nil {
		return err
	}
	if err := r.loadSubsystems(); err != nil {
		return err
	}
	if _, err := loadDashboard(r.store); err != nil {
		initializeDashboard(r.store)
	}
	if r.settings.Capabilities.HealthCheck {
		go r.h.Start()
	}
	log.Println("reef-pi version", r.version, "is up and running")
	return nil
}

func (r *ReefPi) Stop() error {
	r.notifyStopping()
	// Withdraw the network announcement before the server goes away, so
	// clients stop being pointed at it.
	mdnsErr := r.stopMDNS()
	// Stop taking requests before subsystems and the store go away, so no
	// handler runs against a closed database.
	serverErr := r.shutdownAPIServer()
	// Unloading waits for running macros, so save the health history first.
	if r.settings.Capabilities.HealthCheck {
		r.h.Stop()
	}
	shutdownErr := r.subsystems.UnloadAll()
	dmError := r.dm.Close()
	log.Println("reef-pi is shutting down")
	storeError := r.store.Close()
	return errors.Join(mdnsErr, serverErr, shutdownErr, dmError, storeError)
}

func (r *ReefPi) Subsystem(s string) (controller.Subsystem, error) {
	return r.subsystems.Sub(s)
}

func (r *ReefPi) DM() *device_manager.DeviceManager {
	return r.dm
}

func (r *ReefPi) Liveness() *liveness.Registry {
	return r.liveness
}

func (r *ReefPi) Store() storage.Store {
	return r.store
}

func (r *ReefPi) Telemetry() telemetry.Telemetry {
	return r.telemetry
}

func loadOrInitializeSettings(store storage.Store) (settings.Settings, error) {
	s, err := loadSettings(store)
	if err == nil {
		return s, nil
	}

	log.Println("Warning: Failed to load settings from db, Error:", err)
	log.Println("Warning: Initializing default settings in database")
	initialSettings, initErr := initializeSettings(store)
	if initErr != nil {
		return settings.Settings{}, fmt.Errorf("initialize default settings: %w", initErr)
	}
	return initialSettings, nil
}
