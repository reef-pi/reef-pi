package daemon

import (
	"log"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/api"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	atoModule "github.com/reef-pi/reef-pi/controller/modules/ato"
	cameraModule "github.com/reef-pi/reef-pi/controller/modules/camera"
	doserModule "github.com/reef-pi/reef-pi/controller/modules/doser"
	journalModule "github.com/reef-pi/reef-pi/controller/modules/journal"
	lightingModule "github.com/reef-pi/reef-pi/controller/modules/lighting"
	macroModule "github.com/reef-pi/reef-pi/controller/modules/macro"
	phModule "github.com/reef-pi/reef-pi/controller/modules/ph"
	systemModule "github.com/reef-pi/reef-pi/controller/modules/system"
	temperatureModule "github.com/reef-pi/reef-pi/controller/modules/temperature"
	timerModule "github.com/reef-pi/reef-pi/controller/modules/timer"
	"github.com/reef-pi/reef-pi/controller/utils"
)

func (r *ReefPi) API() error {
	handler := r.serverHandler()
	return startAPIServer(r.settings.Address, r.settings.HTTPS, handler)
}

func (r *ReefPi) UnAuthenticatedAPI(router chi.Router) {
	router.Post("/auth/signin", r.a.SignIn)
	router.Get("/auth/signout", r.a.SignOut)
}

// Authenticated API using the BasicAuth middleware
func (r *ReefPi) AuthenticatedAPI(router chi.Router) {
	// Generated strict handler — handles all OpenAPI-migrated modules.
	cfg := api.ServerConfig{
		Equipment: r.equipment,
	}
	if sub, err := r.subsystems.Sub(timerModule.Bucket); err == nil {
		cfg.Timer, _ = sub.(*timerModule.Controller)
	}
	if sub, err := r.subsystems.Sub(journalModule.Bucket); err == nil {
		cfg.Journal, _ = sub.(*journalModule.Subsystem)
	}
	if sub, err := r.subsystems.Sub(macroModule.Bucket); err == nil {
		cfg.Macro, _ = sub.(*macroModule.Subsystem)
	}
	if sub, err := r.subsystems.Sub(lightingModule.Bucket); err == nil {
		cfg.Lighting, _ = sub.(*lightingModule.Controller)
	}
	if sub, err := r.subsystems.Sub(atoModule.Bucket); err == nil {
		cfg.ATO, _ = sub.(*atoModule.Controller)
	}
	if sub, err := r.subsystems.Sub(cameraModule.Bucket); err == nil {
		cfg.Camera, _ = sub.(*cameraModule.Controller)
	}
	if sub, err := r.subsystems.Sub(doserModule.Bucket); err == nil {
		cfg.Doser, _ = sub.(*doserModule.Controller)
	}
	if sub, err := r.subsystems.Sub(phModule.Bucket); err == nil {
		cfg.PH, _ = sub.(*phModule.Controller)
	}
	if sub, err := r.subsystems.Sub(temperatureModule.Bucket); err == nil {
		cfg.Temperature, _ = sub.(*temperatureModule.Controller)
	}
	if sub, err := r.subsystems.Sub(systemModule.Bucket); err == nil {
		cfg.System, _ = sub.(*systemModule.Controller)
	}
	cfg.Drivers = r.dm.Drivers()
	cfg.Outlets = r.dm.Outlets()
	cfg.Inlets = r.dm.Inlets()
	cfg.Jacks = r.dm.Jacks()
	cfg.AnalogInputs = r.dm.AnalogInputs()
	gen.HandlerWithOptions(gen.NewStrictHandler(api.NewReefPiServer(cfg), nil), gen.ChiServerOptions{BaseRouter: router})

	r.registerCoreAPI(router)
	r.registerTelemetryAPI(router)
	r.registerErrorAPI(router)
	r.registerRuntimeAPI(router)
	r.dm.LoadAPI(router)
	r.subsystems.LoadAPI(router)
	r.registerDashboardAPI(router)
}

func (r *ReefPi) registerCoreAPI(router chi.Router) {
	router.Get("/api/capabilities", r.GetCapabilities)
	router.Get("/api/settings", r.GetSettings)
	router.Post("/api/settings", r.UpdateSettings)
	router.Post("/api/credentials", r.a.UpdateCredentials)
}

func (r *ReefPi) registerTelemetryAPI(router chi.Router) {
	router.Get("/api/telemetry", r.telemetry.GetConfig)
	router.Post("/api/telemetry", r.telemetry.UpdateConfig)
	router.Post("/api/telemetry/test_message", r.telemetry.SendTestMessage)
	router.Get("/api/telemetry/{metric}", r.telemetrySeries)
}

func (r *ReefPi) registerErrorAPI(router chi.Router) {
	router.Delete("/api/errors/clear", r.clearErrors)
	router.Delete("/api/errors/{id}", r.deleteError)
	router.Get("/api/errors/{id}", r.getError)
	router.Get("/api/errors", r.listErrors)
	router.Get("/api/alerts", r.streamAlerts)
}

func (r *ReefPi) registerRuntimeAPI(router chi.Router) {
	router.Get("/api/me", r.a.Me)

	if r.settings.Capabilities.DevMode {
		router.Post("/api/dev/smoke/reset", r.ResetSmokeState)
	}

	if r.h != nil {
		router.Get("/api/health_stats", r.h.GetStats)
	}
}

func (r *ReefPi) registerDashboardAPI(router chi.Router) {
	if !r.settings.Capabilities.Dashboard {
		return
	}

	router.Get("/api/dashboard", r.GetDashboard)
	router.Post("/api/dashboard", r.UpdateDashboard)
}

func serveAppShell(w http.ResponseWriter, req *http.Request) {
	// A rollback can restore older HTML with different hashed asset names.
	// Ignore timestamps cached by previous releases and keep assets cacheable.
	req = req.Clone(req.Context())
	req.Header.Del("If-Modified-Since")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeFile(w, req, "ui/home.html")
}

func (r *ReefPi) serverHandler() http.Handler {
	root := chi.NewRouter()

	root.Get("/", serveAppShell)
	root.Get("/favicon.ico", func(w http.ResponseWriter, req *http.Request) {
		http.ServeFile(w, req, "ui/favicon.ico")
	})
	root.Handle("/assets/*", http.StripPrefix("/assets/", http.FileServer(http.Dir("ui/assets"))))

	// The UI uses client-side routing (e.g. /configuration, /equipment), so a reload or a
	// bookmarked link must get the app shell back instead of a 404. Paths that belong to
	// the server (API, assets, images, auth, metrics) keep their normal 404.
	root.NotFound(func(w http.ResponseWriter, req *http.Request) {
		if isUIRoute(req) {
			serveAppShell(w, req)
			return
		}
		http.NotFound(w, req)
	})

	r.UnAuthenticatedAPI(root)

	root.Group(func(router chi.Router) {
		router.Use(func(next http.Handler) http.Handler {
			return r.a.Authenticate(next.ServeHTTP)
		})
		if r.settings.CORS {
			router.Use(corsMiddleware)
		}
		// Camera images can show the inside of a home, so they need a session
		// like the rest of the API.
		router.Handle("/images/*", http.StripPrefix("/images/", noDirListing(http.FileServer(http.Dir("images")))))
		r.AuthenticatedAPI(router)
	})

	if r.settings.Prometheus {
		r.prometheus(root)
	}

	if r.settings.CORS {
		// Cross-origin use was turned on deliberately, so leave it alone.
		return root
	}
	// Reject state-changing requests sent by other sites (CSRF). Browsers send
	// Sec-Fetch-Site or Origin; requests from scripts and curl carry neither
	// and are let through.
	return http.NewCrossOriginProtection().Handler(root)
}

// noDirListing answers 404 for directory paths instead of listing their files.
func noDirListing(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path == "" || strings.HasSuffix(req.URL.Path, "/") {
			http.NotFound(w, req)
			return
		}
		next.ServeHTTP(w, req)
	})
}

// isUIRoute reports whether an otherwise unmatched request is a browser navigation to a
// client-side route that the single page app should handle.
func isUIRoute(req *http.Request) bool {
	if req.Method != http.MethodGet && req.Method != http.MethodHead {
		return false
	}
	for _, prefix := range []string{"/api/", "/assets/", "/images/", "/auth/", "/x/"} {
		if strings.HasPrefix(req.URL.Path, prefix) {
			return false
		}
	}
	return true
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "*")
		w.Header().Set("Access-Control-Allow-Headers", "*")
		next.ServeHTTP(w, r)
	})
}

func startAPIServer(address string, https bool, handler http.Handler) error {
	if https {
		if err := utils.GenerateCerts(); err != nil {
			return err
		}
		go func() {
			log.Printf("Starting https server at: %s\n", address)
			if err := http.ListenAndServeTLS(address, "server.crt", "server.key", handler); err != nil {
				log.Println("ERROR: Failed to run https server. Error:", err)
			}
		}()
		return nil
	}

	go func() {
		log.Printf("Starting http server at: %s\n", address)
		if err := http.ListenAndServe(address, handler); err != nil {
			log.Println("ERROR: Failed to run http server. Error:", err)
		}
	}()
	return nil
}
