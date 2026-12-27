package daemon

import (
	"errors"
	"net"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
	"time"

	sd "github.com/coreos/go-systemd/v22/daemon"

	"github.com/reef-pi/reef-pi/controller/liveness"
)

type notifyRecorder struct {
	mu     sync.Mutex
	states []string
}

func (n *notifyRecorder) notify(state string) (bool, error) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.states = append(n.states, state)
	return true, nil
}

func (n *notifyRecorder) snapshot() []string {
	n.mu.Lock()
	defer n.mu.Unlock()
	return append([]string(nil), n.states...)
}

func (n *notifyRecorder) count(state string) int {
	c := 0
	for _, s := range n.snapshot() {
		if s == state {
			c++
		}
	}
	return c
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("condition not met in time")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestSystemdWatchdogPingsAtHalfTimeout(t *testing.T) {
	rec := &notifyRecorder{}
	w := newSystemdWatchdog(rec.notify, 20*time.Millisecond)
	if w.interval != 10*time.Millisecond {
		t.Fatalf("expected 10ms interval, got %v", w.interval)
	}
	go w.run()
	waitFor(t, func() bool { return rec.count(sd.SdNotifyWatchdog) >= 3 })
	w.stop()
	n := rec.count(sd.SdNotifyWatchdog)
	time.Sleep(30 * time.Millisecond)
	if rec.count(sd.SdNotifyWatchdog) != n {
		t.Fatal("watchdog kept pinging after stop")
	}
}

func TestNotifyReadyStartsWatchdogAndStoppingStopsIt(t *testing.T) {
	rec := &notifyRecorder{}
	r := &ReefPi{
		notify:          rec.notify,
		watchdogTimeout: func() (time.Duration, error) { return 20 * time.Millisecond, nil },
	}
	r.NotifyReady()
	if r.watchdog == nil {
		t.Fatal("expected watchdog to start when systemd sets WATCHDOG_USEC")
	}
	waitFor(t, func() bool { return rec.count(sd.SdNotifyWatchdog) >= 1 })

	r.notifyStopping()
	if r.watchdog != nil {
		t.Fatal("expected watchdog to stop on shutdown")
	}
	states := rec.snapshot()
	if states[0] != sd.SdNotifyReady {
		t.Fatalf("expected READY=1 first, got %v", states)
	}
	if states[len(states)-1] != sd.SdNotifyStopping {
		t.Fatalf("expected STOPPING=1 last, got %v", states)
	}
}

func TestNotifyReadyWithoutWatchdog(t *testing.T) {
	for name, timeout := range map[string]func() (time.Duration, error){
		"disabled": func() (time.Duration, error) { return 0, nil },
		"invalid":  func() (time.Duration, error) { return 0, errors.New("bad WATCHDOG_USEC") },
	} {
		t.Run(name, func(t *testing.T) {
			rec := &notifyRecorder{}
			r := &ReefPi{notify: rec.notify, watchdogTimeout: timeout}
			r.NotifyReady()
			if r.watchdog != nil {
				t.Fatal("expected no watchdog")
			}
			r.notifyStopping()
			want := []string{sd.SdNotifyReady, sd.SdNotifyStopping}
			if got := rec.snapshot(); !reflect.DeepEqual(got, want) {
				t.Fatalf("expected %v, got %v", want, got)
			}
		})
	}
}

func TestNotifyWithoutNotifierIsNoop(t *testing.T) {
	r := &ReefPi{}
	r.NotifyReady()
	r.notifyStopping()
	if r.watchdog != nil {
		t.Fatal("expected no watchdog")
	}
}

func TestSdNotifyOutsideSystemd(t *testing.T) {
	t.Setenv("NOTIFY_SOCKET", "")
	sent, err := sdNotify(sd.SdNotifyReady)
	if err != nil || sent {
		t.Fatalf("expected a silent no-op outside systemd, got sent=%v err=%v", sent, err)
	}
}

func TestSdNotifyWritesToSystemdSocket(t *testing.T) {
	dir, err := os.MkdirTemp("", "sd")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "notify")
	conn, err := net.ListenUnixgram("unixgram", &net.UnixAddr{Name: path, Net: "unixgram"})
	if err != nil {
		t.Skip("unixgram sockets unavailable:", err)
	}
	defer conn.Close()
	t.Setenv("NOTIFY_SOCKET", path)

	for _, state := range []string{sd.SdNotifyReady, sd.SdNotifyWatchdog, sd.SdNotifyStopping} {
		sent, err := sdNotify(state)
		if err != nil || !sent {
			t.Fatalf("expected %s to be sent, got sent=%v err=%v", state, sent, err)
		}
		buf := make([]byte, 64)
		conn.SetReadDeadline(time.Now().Add(time.Second))
		n, err := conn.Read(buf)
		if err != nil {
			t.Fatal(err)
		}
		if got := string(buf[:n]); got != state {
			t.Fatalf("expected %q on the socket, got %q", state, got)
		}
	}
}

// A stalled control loop withholds the ping, so systemd restarts reef-pi;
// the pings resume once the loop makes progress again (#3493).
func TestSystemdWatchdogWithholdsPingWhileALoopIsStalled(t *testing.T) {
	rec := &notifyRecorder{}
	var mu sync.Mutex
	var stalled []string
	setStalled := func(s ...string) {
		mu.Lock()
		defer mu.Unlock()
		stalled = s
	}
	w := newSystemdWatchdog(rec.notify, 20*time.Millisecond)
	w.stalled = func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), stalled...)
	}

	setStalled("temperature controller Tank")
	go w.run()
	time.Sleep(50 * time.Millisecond)
	if n := rec.count(sd.SdNotifyWatchdog); n != 0 {
		t.Fatalf("pinged %d times while a loop was stalled", n)
	}

	setStalled()
	waitFor(t, func() bool { return rec.count(sd.SdNotifyWatchdog) >= 2 })
	w.stop()
}

func TestNotifyReadyGatesWatchdogOnLiveness(t *testing.T) {
	rec := &notifyRecorder{}
	r := &ReefPi{
		notify:          rec.notify,
		watchdogTimeout: func() (time.Duration, error) { return 20 * time.Millisecond, nil },
		liveness:        liveness.New(),
	}
	// A watched loop within its grace period does not hold back the ping.
	heart := r.liveness.Watch("health checker", time.Nanosecond)
	defer heart.Stop()
	r.NotifyReady()
	if r.watchdog == nil || r.watchdog.stalled == nil {
		t.Fatal("expected the watchdog to check the liveness registry")
	}
	waitFor(t, func() bool { return rec.count(sd.SdNotifyWatchdog) >= 1 })
	r.notifyStopping()
}
