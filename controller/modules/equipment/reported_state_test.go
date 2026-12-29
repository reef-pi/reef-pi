package equipment

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
)

// fakePlug answers Tasmota's Power1 commands like a single-output plug.
type fakePlug struct {
	mu      sync.Mutex
	on      bool
	offline bool
}

func (p *fakePlug) set(on bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.on = on
}

func (p *fakePlug) setOffline(offline bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.offline = offline
}

func (p *fakePlug) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.offline {
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
		return
	}
	switch cmnd := r.URL.Query().Get("cmnd"); cmnd {
	case "Power1":
	case "Power1 true":
		p.on = true
	case "Power1 false":
		p.on = false
	default:
		http.Error(w, "unknown command "+cmnd, http.StatusBadRequest)
		return
	}
	state := "OFF"
	if p.on {
		state = "ON"
	}
	fmt.Fprintf(w, `{"POWER1":%q}`, state)
}

// newPlugEquipment returns a controller with one equipment, "Filter", on a
// Tasmota plug that is on. The equipment's id is "1".
func newPlugEquipment(t *testing.T, reverse bool) (*Controller, *fakePlug) {
	t.Helper()
	plug := &fakePlug{}
	server := httptest.NewServer(plug)
	t.Cleanup(server.Close)
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	if err := con.DM().Drivers().Create(drivers.Driver{
		Name: "plug",
		Type: "tasmota-http",
		Parameters: map[string]interface{}{
			"Address": strings.TrimPrefix(server.URL, "http://"),
			"Output":  "1",
		},
	}); err != nil {
		t.Fatal(err)
	}
	ds, err := con.DM().Drivers().List()
	if err != nil {
		t.Fatal(err)
	}
	driverID := ""
	for _, d := range ds {
		if d.Name == "plug" {
			driverID = d.ID
		}
	}
	if err := con.DM().Outlets().Setup(); err != nil {
		t.Fatal(err)
	}
	c := New(con)
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Stop)
	createTestOutlet(t, c, connectors.Outlet{Name: "plug", Driver: driverID, Pin: 0, Reverse: reverse})
	if err := c.Create(Equipment{Name: "Filter", Outlet: "1", On: true}); err != nil {
		t.Fatal(err)
	}
	return c, plug
}

func savedOn(t *testing.T, c *Controller) bool {
	t.Helper()
	eq, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	return eq.On
}

func TestAdoptStateSwitchedOutsideReefPi(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	outputs := &bootOutputs{}
	c.telemetry = outputs

	plug.set(false)
	c.adoptReportedState()
	if savedOn(t, c) {
		t.Fatal("equipment still saved on after its plug was switched off")
	}
	if len(outputs.states) != 1 || outputs.states[0] != 0 {
		t.Errorf("emitted states %v, want [0]", outputs.states)
	}

	plug.set(true)
	c.adoptReportedState()
	if !savedOn(t, c) {
		t.Fatal("equipment still saved off after its plug was switched on")
	}
	plug.mu.Lock()
	defer plug.mu.Unlock()
	if !plug.on {
		t.Error("reef-pi switched the plug instead of recording its state")
	}
}

func TestAdoptStateHonoursReverseOutlet(t *testing.T) {
	c, plug := newPlugEquipment(t, true)
	// A reversed outlet drives the plug off to switch the equipment on.
	plug.set(true)
	c.adoptReportedState()
	if savedOn(t, c) {
		t.Fatal("a reversed plug that is on must record the equipment as off")
	}
}

func TestOfflineDeviceKeepsSavedState(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	plug.setOffline(true)
	c.adoptReportedState()
	if !savedOn(t, c) {
		t.Fatal("a device that does not answer was recorded as off")
	}
	if !c.unreadable["1"] {
		t.Error("expected the offline device to be remembered as unreadable")
	}
	plug.setOffline(false)
	c.adoptReportedState()
	if c.unreadable["1"] {
		t.Error("expected the device to be readable again")
	}
}

func TestLatchOnlyDriverKeepsSavedState(t *testing.T) {
	c := newTestEquipmentController(t)
	createTestOutlet(t, c, connectors.Outlet{Name: "O1", Pin: 23, Driver: "rpi"})
	// Saved on without writing the pin, as after a driver is rebuilt: the
	// pin remembers off, which says nothing about the relay.
	if _, err := c.repo.Create(Equipment{Name: "Heater", Outlet: "1", On: true}); err != nil {
		t.Fatal(err)
	}
	c.adoptReportedState()
	if !savedOn(t, c) {
		t.Fatal("a driver that cannot ask its device changed the saved state")
	}
}

func TestAdoptSkipsAnswerOvertakenByWrite(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	plug.set(false)
	writes := c.writes.Load()
	// A command reaches the plug after it answered "off".
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	c.adopt("1", false, writes)
	if !savedOn(t, c) {
		t.Fatal("an answer older than the last write was recorded")
	}
}

func TestStartFollowsReportedState(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	c.stateInterval = 10 * time.Millisecond
	c.Start()
	plug.set(false)
	deadline := time.Now().Add(5 * time.Second)
	for savedOn(t, c) {
		if time.Now().After(deadline) {
			t.Fatal("equipment did not follow its plug")
		}
		time.Sleep(10 * time.Millisecond)
	}
	c.Stop()
	c.Stop()
}
