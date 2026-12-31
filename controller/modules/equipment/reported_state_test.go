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
	// readDelay slows state reads (not writes), as a far or busy device does.
	readDelay time.Duration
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
	if r.URL.Query().Get("cmnd") == "Power1" {
		p.mu.Lock()
		delay := p.readDelay
		p.mu.Unlock()
		time.Sleep(delay)
	}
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

// loggedErrors records what the controller logs under Errors.
type loggedErrors struct {
	mu   sync.Mutex
	msgs []string
}

func (l *loggedErrors) log(id, msg string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.msgs = append(l.msgs, id+": "+msg)
	return nil
}

func (l *loggedErrors) all() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]string(nil), l.msgs...)
}

func withLoggedErrors(c *Controller) *loggedErrors {
	l := &loggedErrors{}
	c.logError = l.log
	return l
}

func reported(t *testing.T, c *Controller) ReportedState {
	t.Helper()
	st, err := c.State("1")
	if err != nil {
		t.Fatal(err)
	}
	if st.Observed.State != StateUnknown || st.Observed.Source != SourceNone {
		t.Fatalf("observed = %+v: a driver's answer must never be an observation", st.Observed)
	}
	return st.Reported
}

// A plug switched outside reef-pi is reported beside the wanted state, logged
// once under Errors, and neither the wanted state nor the plug is changed.
func TestStateSwitchedOutsideReefPiIsReportedNotAdopted(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)

	c.readReportedState()
	if rs := reported(t, c); rs.State != StateOn || rs.Source != SourceDevice || rs.SampledAt.IsZero() {
		t.Fatalf("reported = %+v, want on from the device", rs)
	}
	if len(errs.all()) != 0 {
		t.Fatalf("logged %v while the plug agreed", errs.all())
	}

	plug.set(false)
	c.readReportedState()
	c.readReportedState()
	if rs := reported(t, c); rs.State != StateOff || rs.Source != SourceDevice {
		t.Fatalf("reported = %+v, want off from the device", rs)
	}
	if !savedOn(t, c) {
		t.Fatal("the device's answer changed the state reef-pi wants")
	}
	if st, _ := c.State("1"); !st.CommandedOn {
		t.Error("commanded_on is off")
	}
	plug.mu.Lock()
	on := plug.on
	plug.mu.Unlock()
	if on {
		t.Error("reef-pi switched the plug back")
	}
	logged := errs.all()
	if len(logged) != 1 || !strings.HasPrefix(logged[0], "equipment-1: Filter is off on its device, but reef-pi has it on.") {
		t.Fatalf("logged %q, want one disagreement under equipment-1", logged)
	}

	// Agreeing again is not logged; a new disagreement is.
	plug.set(true)
	c.readReportedState()
	plug.set(false)
	c.readReportedState()
	if n := len(errs.all()); n != 2 {
		t.Errorf("logged %d disagreements, want 2", n)
	}
}

func TestReportedStateHonoursReverseOutlet(t *testing.T) {
	c, plug := newPlugEquipment(t, true)
	// A reversed outlet drives the plug off to switch the equipment on.
	plug.set(true)
	c.readReportedState()
	if rs := reported(t, c); rs.State != StateOff {
		t.Fatalf("a reversed plug that is on reports the equipment %s, want off", rs.State)
	}
}

func TestOfflineDeviceIsUnknown(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	plug.setOffline(true)
	c.readReportedState()
	rs := reported(t, c)
	if rs.State != StateUnknown || rs.Error == "" {
		t.Fatalf("reported = %+v, want unknown with the read error", rs)
	}
	if !savedOn(t, c) {
		t.Fatal("a device that does not answer changed the wanted state")
	}
	if len(errs.all()) != 0 {
		t.Errorf("an offline device was logged as switched outside reef-pi: %v", errs.all())
	}
	if !c.unreadable["1"] {
		t.Error("expected the offline device to be remembered as unreadable")
	}
	plug.setOffline(false)
	c.readReportedState()
	if c.unreadable["1"] {
		t.Error("expected the device to be readable again")
	}
}

// A driver that cannot ask its device reports the state it last wrote, as
// such, and never as a disagreement.
func TestLatchOnlyDriverReportsWhatItWrote(t *testing.T) {
	c := newTestEquipmentController(t)
	errs := withLoggedErrors(c)
	createTestOutlet(t, c, connectors.Outlet{Name: "O1", Pin: 23, Driver: "rpi"})
	// Saved on without writing the pin, as after a driver is rebuilt: the
	// pin remembers off, which says nothing about the relay.
	if _, err := c.repo.Create(Equipment{Name: "Heater", Outlet: "1", On: true}); err != nil {
		t.Fatal(err)
	}
	c.readReportedState()
	if rs := reported(t, c); rs.State != StateOff || rs.Source != SourceDriverLatch {
		t.Fatalf("reported = %+v, want off from the driver latch", rs)
	}
	if !savedOn(t, c) {
		t.Fatal("a driver that cannot ask its device changed the wanted state")
	}
	if len(errs.all()) != 0 {
		t.Errorf("a driver latch was logged as a disagreement: %v", errs.all())
	}
}

func TestAnswerOvertakenByWriteIsDropped(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	plug.set(false)
	gen := c.generationOf("1")
	// A command reaches the plug after it answered "off".
	if err := c.On("1", false); err != nil {
		t.Fatal(err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	eq, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	c.record(eq, ReportedState{State: StateOff, Source: SourceDevice, SampledAt: time.Now()}, gen)
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Fatalf("an answer older than the last write was kept: %+v", rs)
	}
	if len(errs.all()) != 0 {
		t.Errorf("an answer older than the last write was logged: %v", errs.all())
	}
}

// A read that starts while a write is still on its way is dropped too.
func TestAnswerReadDuringWriteIsDropped(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	withLoggedErrors(c)
	eq, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	c.beginWrite("1")
	gen := c.generationOf("1")
	c.endWrite("1", true, true)
	c.record(eq, ReportedState{State: StateOff, Source: SourceDevice, SampledAt: time.Now()}, gen)
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Fatalf("an answer read while the write ran was kept: %+v", rs)
	}
}

// Writing another equipment's output does not drop this one's answer.
func TestWriteToOtherEquipmentKeepsAnswer(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	createTestOutlet(t, c, connectors.Outlet{Name: "O2", Pin: 24, Driver: "rpi"})
	if err := c.Create(Equipment{Name: "Heater", Outlet: "2"}); err != nil {
		t.Fatal(err)
	}
	plug.set(false)
	gen := c.generationOf("1")
	if err := c.On("2", true); err != nil {
		t.Fatal(err)
	}
	eq, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	c.record(eq, ReportedState{State: StateOff, Source: SourceDevice, SampledAt: time.Now()}, gen)
	if rs := reported(t, c); rs.State != StateOff {
		t.Fatalf("a write to another equipment dropped this answer: %+v", rs)
	}
}

// The answer is compared with what reef-pi last wrote, not with a list of
// equipment read before a command changed it.
func TestStaleListIsNotADisagreement(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	stale := Equipment{ID: "1", Name: "Filter", Outlet: "1", On: false}
	c.record(stale, ReportedState{State: StateOn, Source: SourceDevice, SampledAt: time.Now()}, c.generationOf("1"))
	if len(errs.all()) != 0 {
		t.Errorf("a stale list was logged as a disagreement: %v", errs.all())
	}
}

// Equipment reef-pi has not written since it started, for example when the
// boot restore was skipped, is reported but never logged as a disagreement.
func TestUnwrittenEquipmentIsNotADisagreement(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	c.reportedMu.Lock()
	delete(c.written, "1")
	c.reportedMu.Unlock()
	plug.set(false)
	c.readReportedState()
	if rs := reported(t, c); rs.State != StateOff || rs.Source != SourceDevice {
		t.Fatalf("reported = %+v, want off from the device", rs)
	}
	if len(errs.all()) != 0 {
		t.Errorf("equipment reef-pi never wrote was logged: %v", errs.all())
	}
}

// A command for another state drops the last answer until the next read.
func TestCommandForgetsReportedState(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	c.readReportedState()
	plug.set(false)
	if err := c.On("1", false); err != nil {
		t.Fatal(err)
	}
	if rs := reported(t, c); rs.State != StateUnknown || rs.Source != SourceNone {
		t.Fatalf("reported = %+v after a command, want unknown until the next read", rs)
	}
}

// A control loop repeating the same command keeps an answer that agrees with
// it, and a disagreement that persists is logged only once.
func TestRepeatedCommandKeepsAnswerAndLogsOnce(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	c.readReportedState()
	for i := 0; i < 3; i++ {
		if err := c.On("1", true); err != nil {
			t.Fatal(err)
		}
	}
	if rs := reported(t, c); rs.State != StateOn {
		t.Fatalf("a repeated command dropped an agreeing answer: %+v", rs)
	}
	// A device that ignores reef-pi keeps disagreeing across repeated
	// commands: it is switched off again after each one.
	for i := 0; i < 3; i++ {
		plug.set(false)
		c.readReportedState()
		if err := c.On("1", true); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(errs.all()); n != 1 {
		t.Errorf("a persisting disagreement was logged %d times, want 1: %v", n, errs.all())
	}
}

func TestStartReadsReportedState(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	c.stateInterval = 10 * time.Millisecond
	c.Start()
	plug.set(false)
	deadline := time.Now().Add(5 * time.Second)
	for reported(t, c).State != StateOff {
		if time.Now().After(deadline) {
			t.Fatal("the plug's state was not read back")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !savedOn(t, c) {
		t.Error("the read loop changed the wanted state")
	}
	c.Stop()
	c.Stop()
}

func TestStateOfMissingEquipment(t *testing.T) {
	c := newTestEquipmentController(t)
	if _, err := c.State("42"); err == nil {
		t.Fatal("expected an error for missing equipment")
	}
}

// Equipment saved by reef-pi 6 may share an outlet. The device is compared
// with the last write to the outlet, whichever equipment made it.
func TestSharedOutletIsComparedWithItsLastWrite(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	errs := withLoggedErrors(c)
	// Saved without validation, as reef-pi 6 did: a second equipment, off, on the plug.
	if _, err := c.repo.Create(Equipment{Name: "Alias", Outlet: "1", On: false}); err != nil {
		t.Fatal(err)
	}
	c.Start() // writes Filter on, then Alias off: the plug ends off
	c.readReportedState()
	if len(errs.all()) != 0 {
		t.Errorf("a write by equipment sharing the outlet was logged as a change outside reef-pi: %v", errs.all())
	}
}

// Switching off an outlet that no equipment uses any more is tracked like
// any other write, so an answer read before it is dropped.
func TestReleasedOutletSwitchOffIsTracked(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	withLoggedErrors(c)
	eq, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	gen := c.generationOf("1")
	c.switchOff("1")
	c.record(eq, ReportedState{State: StateOn, Source: SourceDevice, SampledAt: time.Now()}, gen)
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Fatalf("an answer read before the switch-off was kept: %+v", rs)
	}
}

// Stop waits for the read loop, so Start and Stop can repeat without two
// loops running at once; run with -race.
func TestStopWaitsForTheReadLoop(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	withLoggedErrors(c)
	c.stateInterval = time.Millisecond
	for i := 0; i < 5; i++ {
		c.Start()
		time.Sleep(5 * time.Millisecond)
		c.Stop()
	}
}

// A Stop that comes while Start is still restoring outputs keeps the read
// loop from starting afterwards.
func TestStopDuringStartKeepsTheLoopStopped(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	c.Stop()
	c.watchReportedState() // what Start runs once its restore is done
	c.commandMu.Lock()
	running := c.quit != nil
	c.commandMu.Unlock()
	if running {
		t.Fatal("the read loop started after Stop")
	}
}

// A sample from the outlet equipment used before a move says nothing about
// the outlet it uses now.
func TestMovedEquipmentDropsTheOldOutletsAnswer(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	createTestOutlet(t, c, connectors.Outlet{Name: "O2", Pin: 24, Driver: "rpi"})
	plug.set(false)
	c.readReportedState()
	if err := c.Update("1", Equipment{Name: "Filter", Outlet: "2", On: true}); err != nil {
		t.Fatal(err)
	}
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Fatalf("reported = %+v after moving to another outlet, want unknown", rs)
	}
}

// Disagrees follows the last write to the outlet, not the equipment's own on.
func TestDisagreesFollowsTheOutletsLastWrite(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	if _, err := c.repo.Create(Equipment{Name: "Alias", Outlet: "1", On: false}); err != nil {
		t.Fatal(err)
	}
	c.Start() // Filter on, then Alias off: the outlet was last written off
	c.readReportedState()
	st, err := c.State("1")
	if err != nil {
		t.Fatal(err)
	}
	if !st.CommandedOn || st.Reported.State != StateOff || st.Disagrees {
		t.Fatalf("state = %+v, want commanded on, reported off, no disagreement", st)
	}
	plug.set(true) // switched on outside reef-pi
	c.readReportedState()
	if st, _ := c.State("1"); !st.Disagrees {
		t.Fatalf("state = %+v, want a disagreement", st)
	}
}

// Once Stop closed quit, a sweep stops before asking the next device.
func TestSweepStopsWhenQuitIsClosed(t *testing.T) {
	c, _ := newPlugEquipment(t, false)
	withLoggedErrors(c)
	quit := make(chan struct{})
	close(quit)
	c.readReportedStateUntil(quit)
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Fatalf("a stopped sweep still read the device: %+v", rs)
	}
}

// A latch-only driver keeps its state in an unguarded field: reads and
// writes of the same outlet must not overlap. Run with -race.
func TestReadAndWriteOfAnOutletDoNotOverlap(t *testing.T) {
	c := newTestEquipmentController(t)
	withLoggedErrors(c)
	createTestOutlet(t, c, connectors.Outlet{Name: "O1", Pin: 23, Driver: "rpi"})
	if err := c.Create(Equipment{Name: "Heater", Outlet: "1"}); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		for i := 0; i < 50; i++ {
			c.readReportedState()
		}
	}()
	go func() {
		defer wg.Done()
		for i := 0; i < 50; i++ {
			if err := c.On("1", i%2 == 0); err != nil {
				t.Error(err)
				return
			}
		}
	}()
	wg.Wait()
}

// A command never waits for a slow read of a device: reef-pi asks the device
// outside the outlet lock, and the generation drops the overlapped answer.
func TestCommandDoesNotWaitForASlowDeviceRead(t *testing.T) {
	c, plug := newPlugEquipment(t, false)
	withLoggedErrors(c)
	plug.mu.Lock()
	plug.readDelay = 2 * time.Second
	plug.mu.Unlock()
	read := make(chan struct{})
	go func() {
		defer close(read)
		c.readReportedState()
	}()
	time.Sleep(100 * time.Millisecond) // the read is waiting on the plug
	start := time.Now()
	if err := c.On("1", false); err != nil {
		t.Fatal(err)
	}
	if took := time.Since(start); took > time.Second {
		t.Errorf("a command waited %v for a device read", took)
	}
	<-read
	if rs := reported(t, c); rs.State != StateUnknown {
		t.Errorf("the read the command overtook was kept: %+v", rs)
	}
}
