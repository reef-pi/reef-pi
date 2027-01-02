package doser

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func relayPump() Pump {
	return Pump{
		ID:     "pump-1",
		Name:   "ferts",
		Type:   RelayType,
		Outlet: "out-1",
		Regiment: DosingRegiment{
			Enable:   true,
			Duration: 10,
			Schedule: Schedule{Second: "0", Minute: "0", Hour: "11", Day: "*", Month: "*", Week: "*"},
		},
	}
}

func TestRelayPumpIsValid(t *testing.T) {
	t.Parallel()

	if err := (&Pump{Name: "ferts", Type: RelayType, Outlet: "out-1", Regiment: relayPump().Regiment}).IsValid(); err != nil {
		t.Fatalf("valid relay pump rejected: %v", err)
	}
	// A relay pump needs no jack, so one with only an outlet is complete.
	cases := map[string]func(*Pump){
		"outlet is not defined":     func(p *Pump) { p.Outlet = "" },
		"can not run continuously":  func(p *Pump) { p.Regiment.Continuous = true },
		"can not soft start":        func(p *Pump) { p.Regiment.SoftStart = 2 },
		"Invalid Duration":          func(p *Pump) { p.Regiment.Duration = -1 },
		"invalid cron spec":         func(p *Pump) { p.Regiment.Schedule.Second = "" },
		"soft start must be non-ne": func(p *Pump) { p.Regiment.SoftStart = -1 },
	}
	for want, change := range cases {
		p := relayPump()
		change(&p)
		err := p.IsValid()
		if err == nil {
			t.Errorf("%s: expected an error", want)
			continue
		}
		if want != "invalid cron spec" && !strings.Contains(err.Error(), want) {
			t.Errorf("%s: got %v", want, err)
		}
	}
}

func TestRunnerRelayDoseSwitchesOutletOnThenOff(t *testing.T) {
	var slept time.Duration
	var got []string
	r := &Runner{
		pump:  &Pump{Name: "ferts", Type: RelayType, Outlet: "out-1"},
		sleep: func(d time.Duration) { slept = d },
		outlet: func(id string, on bool) error {
			got = append(got, fmt.Sprintf("%s=%t", id, on))
			return nil
		},
	}
	if err := r.RelayDose(2.5); err != nil {
		t.Fatal(err)
	}
	if want := []string{"out-1=true", "out-1=false"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	if slept != 2500*time.Millisecond {
		t.Fatalf("pump ran for %v, want 2.5s", slept)
	}
}

func TestRunnerRelayDoseTurnsPumpOffWhenOffFails(t *testing.T) {
	var got []bool
	r := &Runner{
		pump:  &Pump{Name: "ferts", Type: RelayType, Outlet: "out-1"},
		sleep: func(time.Duration) {},
	}
	r.outlet = func(_ string, on bool) error {
		got = append(got, on)
		// The first attempt to switch the pump off fails.
		if len(got) == 2 {
			return fmt.Errorf("tasmota unreachable")
		}
		return nil
	}
	if err := r.RelayDose(5); err == nil {
		t.Fatal("expected the failed write to be returned")
	}
	if want := []bool{true, false, false}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestRunnerRelayDoseStopsPumpOnPanic(t *testing.T) {
	last := true
	r := &Runner{
		pump:   &Pump{Name: "ferts", Type: RelayType, Outlet: "out-1"},
		outlet: func(_ string, on bool) error { last = on; return nil },
		sleep:  func(time.Duration) { panic("driver bug") },
	}
	func() {
		defer func() { recover() }()
		r.RelayDose(10)
	}()
	if last {
		t.Fatal("pump left on after a panic")
	}
}

func TestRelayDoseEndsEarlyAndStopsPumpWhenStopped(t *testing.T) {
	stop := make(chan struct{})
	offs := make(chan bool, 4)
	r := &Runner{
		pump:   &Pump{Name: "ferts", Type: RelayType, Outlet: "out-1"},
		outlet: func(_ string, on bool) error { offs <- on; return nil },
		stop:   stop,
	}
	done := make(chan error)
	go func() { done <- r.RelayDose(600) }()
	if on := <-offs; !on {
		t.Fatal("pump not switched on first")
	}
	close(stop)
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("a 600 s dose ignored Stop")
	}
	if on := <-offs; on {
		t.Fatal("pump not switched off")
	}
}

func TestRunnerRunDosesRelayPumpByVolume(t *testing.T) {
	stats := &fakeDoserStatsManager{}
	tel := &fakeDoserTelemetry{}
	p := relayPump()
	p.Regiment.Volume = 6
	p.Regiment.VolumePerSecond = 2
	var slept time.Duration
	var got []bool
	r := &Runner{
		pump:     &p,
		statsMgr: stats,
		t:        tel,
		sleep:    func(d time.Duration) { slept = d },
		outlet:   func(_ string, on bool) error { got = append(got, on); return nil },
		control: func(string, map[int]float64) error {
			t.Fatal("a relay pump must not drive a jack")
			return nil
		},
	}
	r.Run()
	if !reflect.DeepEqual(got, []bool{true, false}) {
		t.Fatalf("outlet writes %v", got)
	}
	if slept != 3*time.Second {
		t.Fatalf("6 mL at 2 mL/s ran for %v, want 3s", slept)
	}
	if len(stats.updates) != 1 || stats.updates[0].(Usage).Pump != 3 {
		t.Fatalf("usage %v, want one dose of 3 s", stats.updates)
	}
	if len(tel.metrics) != 1 || tel.metrics[0].name != "ferts-usage" {
		t.Fatalf("metrics %v", tel.metrics)
	}
}

func TestRunnerRunSkipsStatsWhenRelayFails(t *testing.T) {
	stats := &fakeDoserStatsManager{}
	p := relayPump()
	r := &Runner{
		pump:     &p,
		statsMgr: stats,
		t:        &fakeDoserTelemetry{},
		sleep:    func(time.Duration) {},
		outlet:   func(string, bool) error { return fmt.Errorf("boom") },
	}
	r.Run()
	if len(stats.updates) != 0 || len(stats.saves) != 0 {
		t.Fatalf("stats recorded for a failed dose: %v %v", stats.updates, stats.saves)
	}
}

func TestRelayPumpUsesItsOutlet(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	ctrl, err := New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := ctrl.Setup(); err != nil {
		t.Fatal(err)
	}
	p := relayPump()
	p.Regiment.Enable = false
	if err := ctrl.Create(p); err != nil {
		t.Fatal(err)
	}
	deps, err := ctrl.InUse(storage.OutletBucket, "out-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(deps) != 1 || deps[0] != "ferts" {
		t.Fatalf("got %v, want [ferts]", deps)
	}
	for _, id := range []string{"out-2", ""} {
		if deps, err := ctrl.InUse(storage.OutletBucket, id); err != nil || len(deps) != 0 {
			t.Errorf("outlet %q: got %v %v, want none", id, deps, err)
		}
	}
	if deps, err := ctrl.InUse(storage.JackBucket, "1"); err != nil || len(deps) != 0 {
		t.Errorf("a relay pump has no jack, got %v %v", deps, err)
	}
}

func TestRelayPumpCalibrationNeedsOnlyADuration(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	ctrl, err := New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := ctrl.Setup(); err != nil {
		t.Fatal(err)
	}
	p := relayPump()
	p.Regiment.Enable = false
	if err := ctrl.Create(p); err != nil {
		t.Fatal(err)
	}
	pumps, err := ctrl.List()
	if err != nil || len(pumps) != 1 {
		t.Fatalf("pumps %v %v", pumps, err)
	}
	id := pumps[0].ID
	for _, d := range []float64{0, -1, maxCalibrationSeconds + 1} {
		if err := ctrl.Calibrate(id, CalibrationDetails{Duration: d}); err == nil {
			t.Errorf("duration %v accepted", d)
		}
	}
	if err := ctrl.SaveCalibrationResult(id, CalibrationDetails{Duration: 20, Volume: 10}); err != nil {
		t.Fatal(err)
	}
	got, err := ctrl.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if got.Regiment.VolumePerSecond != 0.5 {
		t.Fatalf("rate %v, want 0.5 mL/s", got.Regiment.VolumePerSecond)
	}
}
