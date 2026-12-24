package system

import (
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/pprof"
	"os"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/utils"
)

type InstallReq struct {
	Version string `json:"version"`
}

func (c *Controller) LoadAPI(r chi.Router) {
	// Display and admin routes are migrated to OA3; keep only routes not yet migrated.
	r.Get("/api/admin/reef-pi.db", c.dbExport)
	r.Post("/api/admin/reef-pi.db", c.dbImport)
	r.Get("/api/info", c.GetSummary)
	if c.config.Pprof {
		c.enablePprof(r)
	}
}

func (c *Controller) CurrentDisplayState() (DisplayState, error) {
	if !c.config.Display {
		return DisplayState{}, nil
	}
	return c.currentDisplayState()
}

func (c *Controller) EnableDisplayPublic() error      { return c.enableDisplay() }
func (c *Controller) DisableDisplayPublic() error     { return c.disableDisplay() }
func (c *Controller) SetBrightnessPublic(b int) error { return c.setBrightness(b) }

func (c *Controller) SystemPoweroff() {
	go func() {
		time.Sleep(2 * time.Second)
		utils.Command("/bin/systemctl", "poweroff").WithDevMode(c.config.DevMode).CombinedOutput() //nolint:errcheck
	}()
}

func (c *Controller) SystemReboot() {
	go func() {
		time.Sleep(2 * time.Second)
		utils.Command("/bin/systemctl", "reboot").WithDevMode(c.config.DevMode).CombinedOutput() //nolint:errcheck
	}()
}

func (c *Controller) SystemReload() error {
	return queueReload(func(bin string, args ...string) ([]byte, error) {
		return utils.Command(bin, args...).WithDevMode(c.config.DevMode).CombinedOutput()
	})
}

func queueReload(run func(string, ...string) ([]byte, error)) error {
	// Restart from a separate systemd unit after the HTTP response has
	// been sent. Restarting inline terminates our own systemctl process.
	out, err := run("/usr/bin/systemd-run", "--collect", "--on-active=1s", "--timer-property=AccuracySec=100ms",
		"/bin/systemctl", "restart", "reef-pi.service")
	if err != nil {
		return fmt.Errorf("failed to reload reef-pi. Output: %s. Error: %w", string(out), err)
	}
	return nil
}

func (c *Controller) SystemUpgrade(version string) error {
	return utils.SystemdExecute("reef-pi-install.service", "/usr/bin/reef-pi install -version "+version, false)
}

func (c *Controller) enablePprof(r chi.Router) {
	r.HandleFunc("/debug/pprof/", pprof.Index)
	r.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	r.HandleFunc("/debug/pprof/profile", pprof.Profile)
	r.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	r.HandleFunc("/debug/pprof/trace", pprof.Trace)
	if c.config.DevMode {
		for _, name := range []string{"heap", "allocs", "goroutine", "mutex", "block"} {
			r.Get("/debug/pprof/"+name, func(w http.ResponseWriter, req *http.Request) {
				local, ok := req.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
				peer, _, err := net.SplitHostPort(req.RemoteAddr)
				if !ok || local == nil || !local.IP.IsLoopback() || err != nil || !net.ParseIP(peer).IsLoopback() {
					http.NotFound(w, req)
					return
				}
				pprof.Handler(name).ServeHTTP(w, req)
			})
		}
	}
}

func (c *Controller) EnableDisplay(w http.ResponseWriter, r *http.Request) {
	fn := func(_ string) error {
		return c.enableDisplay()
	}
	utils.JSONDeleteResponse(fn, w, r)
}

func (c *Controller) DisableDisplay(w http.ResponseWriter, r *http.Request) {
	fn := func(_ string) error {
		return c.disableDisplay()
	}
	utils.JSONDeleteResponse(fn, w, r)
}

func (c *Controller) SetBrightness(w http.ResponseWriter, r *http.Request) {
	var conf DisplayConfig
	fn := func() error {
		return c.setBrightness(conf.Brightness)
	}
	utils.JSONCreateResponse(&conf, fn, w, r)
}

func (c *Controller) GetDisplayState(w http.ResponseWriter, r *http.Request) {
	fn := func(id string) (interface{}, error) {
		if !c.config.Display {
			return DisplayState{}, nil
		}
		return c.currentDisplayState()
	}
	utils.JSONGetResponse(fn, w, r)
}
func (t *Controller) GetSummary(w http.ResponseWriter, r *http.Request) {
	fn := func(id string) (interface{}, error) {
		return t.ComputeSummary(), nil
	}
	utils.JSONGetResponse(fn, w, r)
}

func (c *Controller) Poweroff(w http.ResponseWriter, r *http.Request) {
	fn := func(string) (interface{}, error) {
		log.Println("Shutting down reef-pi controller")
		devMode := c.config.DevMode
		go func() {
			// Delay so the HTTP response is sent before the shutdown sequence
			// begins. systemd will then send SIGTERM to reef-pi, giving it time
			// to flush and close the database cleanly before the power-off.
			time.Sleep(2 * time.Second)
			if out, err := utils.Command("/bin/systemctl", "poweroff").WithDevMode(devMode).CombinedOutput(); err != nil {
				log.Println("ERROR: Failed to power off reef-pi. Output:", string(out), "Error:", err)
			}
		}()
		return "shutting down", nil
	}
	utils.JSONGetResponse(fn, w, r)
}

func (c *Controller) Reboot(w http.ResponseWriter, r *http.Request) {
	fn := func(string) (interface{}, error) {
		log.Println("Rebooting reef-pi controller")
		devMode := c.config.DevMode
		go func() {
			// Delay so the HTTP response is sent before the reboot sequence
			// begins. systemd will then send SIGTERM to reef-pi, giving it time
			// to flush and close the database cleanly before the reboot.
			time.Sleep(2 * time.Second)
			if out, err := utils.Command("/bin/systemctl", "reboot").WithDevMode(devMode).CombinedOutput(); err != nil {
				log.Println("ERROR: Failed to reboot reef-pi. Output:", string(out), "Error:", err)
			}
		}()
		return "rebooting", nil
	}
	utils.JSONGetResponse(fn, w, r)
}

func (c *Controller) reload(w http.ResponseWriter, r *http.Request) {
	fn := func(string) (interface{}, error) {
		log.Println("Reloading reef-pi controller")
		return "reloading", c.SystemReload()

	}
	utils.JSONGetResponse(fn, w, r)
}
func (c *Controller) upgrade(w http.ResponseWriter, r *http.Request) {
	var v InstallReq
	fn := func(string) error {
		log.Println("Upgrading reef-pi controller to version:", v.Version)
		return utils.SystemdExecute("reef-pi-install.service", "/usr/bin/reef-pi install -version "+v.Version, false)
	}
	utils.JSONUpdateResponse(&v, fn, w, r)
}

func (c *Controller) dbImport(w http.ResponseWriter, r *http.Request) {
	r.ParseMultipartForm(10 << 20)
	fi, _, err := r.FormFile("dbImport")
	if err != nil {
		log.Println("ERROR: Failed to import database file:", err)
		return
	}
	defer fi.Close()
	fo, fErr := os.Create(c.c.Store().Path() + ".new")
	if fErr != nil {
		log.Println("ERROR: Failed to create new database file:", fErr)
		return
	}
	if _, err := io.Copy(fo, fi); err != nil {
		log.Println("ERROR: Failed to copy new database file:", err)
		return
	}

	if _, err := io.Copy(fo, fi); err != nil {
		log.Println("ERROR: Failed to copy new database file:", err)
		return
	}
	if err := utils.SystemdExecute("reef-pi-restore-db.service", "/usr/bin/reef-pi restore-db", true); err != nil {
		log.Println("ERROR: Failed to invoke `reef-pi restore-db`. Details:", err)
		return
	}

}
func (c *Controller) dbExport(w http.ResponseWriter, r *http.Request) {
	http.ServeFile(w, r, c.c.Store().Path())
}
