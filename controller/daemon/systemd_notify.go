package daemon

import (
	"log"
	"strings"
	"time"

	sd "github.com/coreos/go-systemd/v22/daemon"
)

// notifyFunc sends a state to systemd. It reports false, without an error,
// when reef-pi does not run under systemd's notify protocol.
type notifyFunc func(state string) (bool, error)

func sdNotify(state string) (bool, error) { return sd.SdNotify(false, state) }

// systemdWatchdog pings systemd's service watchdog while the process runs
// and no watched control loop has stalled. If the pings stop, systemd aborts
// reef-pi once WatchdogSec passes without one, and Restart=always brings it
// back. The abort makes the Go runtime dump every goroutine's stack to the
// journal, which shows where a loop hung.
type systemdWatchdog struct {
	notify   notifyFunc
	interval time.Duration
	// stalled names the watched loops that stopped making progress. Nil
	// means only the process is checked.
	stalled func() []string
	// lastStalled is what the previous ping saw, so a stall is logged once.
	// Only run's goroutine uses it.
	lastStalled string
	quit        chan struct{}
	done        chan struct{}
}

func newSystemdWatchdog(notify notifyFunc, timeout time.Duration) *systemdWatchdog {
	return &systemdWatchdog{
		notify: notify,
		// systemd recommends pinging at half the timeout.
		interval: timeout / 2,
		quit:     make(chan struct{}),
		done:     make(chan struct{}),
	}
}

func (w *systemdWatchdog) run() {
	defer close(w.done)
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()
	w.ping()
	for {
		select {
		case <-ticker.C:
			w.ping()
		case <-w.quit:
			return
		}
	}
}

func (w *systemdWatchdog) ping() {
	if w.stalled != nil {
		stalled := strings.Join(w.stalled(), ", ")
		if stalled != w.lastStalled {
			if stalled == "" {
				log.Println("watchdog: control loops are making progress again, resuming pings")
			} else {
				log.Println("ERROR: watchdog: withholding pings, control loops stalled:", stalled)
			}
			w.lastStalled = stalled
		}
		if stalled != "" {
			return
		}
	}
	if _, err := w.notify(sd.SdNotifyWatchdog); err != nil {
		log.Println("ERROR: watchdog: failed to ping systemd:", err)
	}
}

func (w *systemdWatchdog) stop() {
	close(w.quit)
	<-w.done
}

// NotifyReady tells systemd that reef-pi has started. If the unit sets
// WatchdogSec, it also starts pinging the watchdog. Outside systemd both are
// no-ops.
func (r *ReefPi) NotifyReady() {
	if r.notify == nil {
		return
	}
	if _, err := r.notify(sd.SdNotifyReady); err != nil {
		log.Println("ERROR: failed to notify systemd of readiness:", err)
	}
	timeout, err := r.watchdogTimeout()
	if err != nil {
		log.Println("ERROR: watchdog: invalid systemd watchdog settings:", err)
		return
	}
	if timeout <= 0 {
		return
	}
	r.watchdog = newSystemdWatchdog(r.notify, timeout)
	if r.liveness != nil {
		r.watchdog.stalled = r.liveness.Stalled
	}
	log.Println("watchdog: pinging systemd every", r.watchdog.interval)
	go r.watchdog.run()
}

// notifyStopping stops the watchdog pings and tells systemd that reef-pi is
// shutting down. The pings stop first, so none follows STOPPING=1.
func (r *ReefPi) notifyStopping() {
	if r.watchdog != nil {
		r.watchdog.stop()
		r.watchdog = nil
	}
	if r.notify == nil {
		return
	}
	if _, err := r.notify(sd.SdNotifyStopping); err != nil {
		log.Println("ERROR: failed to notify systemd of shutdown:", err)
	}
}
