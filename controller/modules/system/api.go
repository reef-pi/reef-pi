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

	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/utils"
)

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

func (t *Controller) GetSummary(w http.ResponseWriter, r *http.Request) {
	fn := func(id string) (interface{}, error) {
		return t.ComputeSummary(), nil
	}
	utils.JSONGetResponse(fn, w, r)
}

func (c *Controller) dbImport(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		utils.ErrorResponse(http.StatusBadRequest, "Failed to read upload: "+err.Error(), w)
		return
	}
	fi, _, err := r.FormFile("dbImport")
	if err != nil {
		utils.ErrorResponse(http.StatusBadRequest, "Missing dbImport file: "+err.Error(), w)
		return
	}
	defer fi.Close()

	newPath := c.c.Store().Path() + ".new"
	if err := writeFileSynced(newPath, fi); err != nil {
		log.Println("ERROR: Failed to save uploaded database file:", err)
		os.Remove(newPath)
		utils.ErrorResponse(http.StatusInternalServerError, "Failed to save uploaded database", w)
		return
	}
	// Check the upload before the restore stops reef-pi, so a wrong file
	// cannot leave the controller without a database.
	if err := storage.ValidateDatabaseFile(newPath); err != nil {
		os.Remove(newPath)
		utils.ErrorResponse(http.StatusBadRequest, err.Error(), w)
		return
	}
	restore := c.restoreDB
	if restore == nil {
		restore = func() error {
			return utils.SystemdExecute("reef-pi-restore-db.service", "/usr/bin/reef-pi restore-db", true)
		}
	}
	if err := restore(); err != nil {
		log.Println("ERROR: Failed to invoke `reef-pi restore-db`. Details:", err)
		utils.ErrorResponse(http.StatusInternalServerError, "Failed to start the database restore", w)
		return
	}
}

// writeFileSynced copies r to path and syncs it to disk before closing.
func writeFileSynced(path string, r io.Reader) error {
	fo, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(fo, r); err != nil {
		fo.Close()
		return err
	}
	if err := fo.Sync(); err != nil {
		fo.Close()
		return err
	}
	return fo.Close()
}

type backupStore interface {
	Backup(io.Writer) (int64, error)
}

// dbExport streams a consistent copy of the database. Copying the live file
// while writers run can produce a torn backup that fails on restore.
func (c *Controller) dbExport(w http.ResponseWriter, r *http.Request) {
	b, ok := c.c.Store().(backupStore)
	if !ok {
		http.ServeFile(w, r, c.c.Store().Path())
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="reef-pi.db"`)
	if _, err := b.Backup(w); err != nil {
		log.Println("ERROR: Failed to export database:", err)
	}
}
