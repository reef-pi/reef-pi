package daemon

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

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
	handler := limitRequestBodies(r.serverHandler())
	srv, err := startAPIServer(r.settings.Address, r.settings.HTTPS, handler)
	if err != nil {
		return err
	}
	r.server = srv
	r.startMDNS()
	return nil
}

const (
	// maxRequestBody bounds JSON request bodies, which are a few KB in practice.
	maxRequestBody = 4 << 20
	// maxDBImportBody bounds a database restore upload.
	maxDBImportBody = 512 << 20
	dbImportPath    = "/api/admin/reef-pi.db"
)

// limitRequestBodies caps request bodies so one large or endless upload cannot
// use up the memory of a small Pi.
func limitRequestBodies(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Body != nil {
			limit := int64(maxRequestBody)
			if req.Method == http.MethodPost && req.URL.Path == dbImportPath {
				limit = maxDBImportBody
			}
			req.Body = http.MaxBytesReader(w, req.Body, limit)
		}
		next.ServeHTTP(w, req)
	})
}

// shutdownAPIServer stops accepting requests and waits briefly for running
// ones. The alert stream never goes idle, so the wait is bounded.
func (r *ReefPi) shutdownAPIServer() error {
	if r.server == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := r.server.Shutdown(ctx); err != nil {
		return r.server.Close()
	}
	return nil
}

func (r *ReefPi) UnAuthenticatedAPI(router chi.Router) {
	router.With(r.signInLimits()...).Post("/auth/signin", r.a.SignIn)
	router.Get("/auth/signout", r.a.SignOut)
}

// AuthenticatedAPI registers the routes that need a session or an API token.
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
	// These are session-only, see sessionOnlyRoute.
	router.Post("/api/credentials", r.a.UpdateCredentials)
	router.Get("/api/tokens", r.a.ListTokens)
	router.Post("/api/tokens", r.a.CreateToken)
	router.Delete("/api/tokens/{id}", r.a.DeleteToken)
}

// authMiddleware lets a request through with a session or an API token,
// and only with a session on the routes sessionOnlyRoute names.
func (r *ReefPi) authMiddleware(next http.Handler) http.Handler {
	sessionOnly := r.a.RequireSession(next.ServeHTTP)
	return r.a.Authenticate(func(w http.ResponseWriter, req *http.Request) {
		if sessionOnlyRoute(req) {
			sessionOnly(w, req)
			return
		}
		next.ServeHTTP(w, req)
	})
}

// sessionOnlyRoute reports whether a route needs a signed-in session and
// refuses API tokens. A leaked token must not be able to lock the owner out,
// make the controller unreachable or turn itself into a session:
//   - credentials and tokens: changing the password or minting more tokens;
//   - /api/admin/*: power off, reboot, reload and upgrade, plus the database
//     export, which holds the cookie signing keys, and the import, which
//     replaces credentials and tokens;
//   - saving settings, which can move the listen address or interface;
//   - pprof, when enabled: profiles load the Pi and expose the command line;
//   - the dev-mode smoke reset, which wipes most of the configuration;
//   - saving telemetry or sending its test message: the stored email, MQTT
//     and Adafruit IO secrets are kept when the client sends the placeholder
//     back, so pointing the server at another host would hand them over;
//   - changing drivers: a driver's config names the files, devices and hosts
//     it writes to, so a file-digital driver pointed at reef-pi.db, driven
//     through an outlet, destroys the database;
//   - saving the camera config: its capture flags are passed to
//     libcamera-jpeg and its image directory is written to.
//
// Reading any of these, and using drivers through outlets, jacks and
// inlets that already exist, stays open to tokens.
func sessionOnlyRoute(req *http.Request) bool {
	path := req.URL.Path
	switch {
	case path == "/api/credentials",
		path == "/api/tokens", strings.HasPrefix(path, "/api/tokens/"),
		strings.HasPrefix(path, "/api/admin/"),
		strings.HasPrefix(path, "/debug/pprof/"),
		path == "/api/dev/smoke/reset",
		path == "/api/telemetry/test_message":
		return true
	case path == "/api/settings", path == "/api/telemetry",
		path == "/api/drivers", strings.HasPrefix(path, "/api/drivers/"),
		path == "/api/camera/config":
		return req.Method != http.MethodGet && req.Method != http.MethodHead
	}
	return false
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
	root.Handle("/assets/*", http.StripPrefix("/assets/", cacheHashedAssets(http.FileServer(http.Dir("ui/assets")))))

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
		router.Use(r.authMiddleware)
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
		// CORS wraps the router: a browser's preflight carries no
		// credentials and has no OPTIONS route, so it is answered before
		// routing and authentication. It only covers the API, see corsMiddleware.
		return corsMiddleware(root)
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

// hashedAsset matches build output such as js/vendor.Bx3k9QaZ.js, whose name
// changes whenever its content does.
var hashedAsset = regexp.MustCompile(`\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$`)

// cacheHashedAssets lets browsers keep content-hashed build files for a year,
// so a page load on a slow link does not revalidate every asset.
func cacheHashedAssets(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if hashedAsset.MatchString(req.URL.Path) {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		next.ServeHTTP(w, req)
	})
}

// corsMiddleware opens /api/ and /images/ to other origins. /auth/ stays
// closed: a page on another site must not be able to read sign-in results,
// or it could guess the password from the owner's browser.
func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") && !strings.HasPrefix(r.URL.Path, "/images/") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "*")
		// The "*" wildcard does not cover Authorization, so name it.
		w.Header().Set("Access-Control-Allow-Headers", "*, Authorization")
		if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func newHTTPServer(handler http.Handler) *http.Server {
	return &http.Server{
		Handler: handler,
		// Slow or idle clients must not hold connections open forever on a
		// Pi. There is no write timeout because /api/alerts streams events.
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
}

// startAPIServer binds the address before returning, so a port that is in use
// is reported to the caller instead of only logged.
func startAPIServer(address string, https bool, handler http.Handler) (*http.Server, error) {
	if https {
		if err := utils.GenerateCerts(); err != nil {
			return nil, err
		}
	}
	ln, err := net.Listen("tcp", address)
	if err != nil {
		return nil, fmt.Errorf("listen on %s: %w", address, err)
	}
	srv := newHTTPServer(handler)
	go func() {
		var err error
		if https {
			log.Printf("Starting https server at: %s\n", ln.Addr())
			err = srv.ServeTLS(ln, "server.crt", "server.key")
		} else {
			log.Printf("Starting http server at: %s\n", ln.Addr())
			err = srv.Serve(ln)
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Println("ERROR: API server stopped. Error:", err)
		}
	}()
	return srv, nil
}
