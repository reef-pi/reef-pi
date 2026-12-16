package ato

import (
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/modules/equipment"
	"github.com/reef-pi/reef-pi/controller/storage"
)

// equipmentController routes ATO pump commands to the real equipment
// subsystem, so a test can read the pump state the ATO left behind.
type equipmentController struct {
	controller.Controller
	eqs *equipment.Controller
}

func (e equipmentController) Subsystem(name string) (controller.Subsystem, error) {
	if name == storage.EquipmentBucket {
		return e.eqs, nil
	}
	return e.Controller.Subsystem(name)
}

func TestDisableOnUsageAlertStopsWorkerAndPump(t *testing.T) {
	ctrl := setupATOController(t)
	defer ctrl.c.Store().Close()
	eqs := equipment.New(ctrl.c)
	ctrl.c = equipmentController{Controller: ctrl.c, eqs: eqs}

	// The test inlet reads low, so the first check turns the pump on and
	// records one second of usage, which reaches Notify.Max.
	a := ATO{
		Name:           "usage-alert",
		Control:        true,
		Inlet:          "1",
		Pump:           "1",
		Period:         1,
		Enable:         true,
		DisableOnAlert: true,
		Notify:         Notify{Enable: true, Max: 1},
	}
	if err := ctrl.Create(a); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(5 * time.Second)
	for {
		got, err := ctrl.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		if !got.Enable {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("usage alert did not disable the ATO")
		}
		time.Sleep(10 * time.Millisecond)
	}

	stopped := make(chan struct{})
	go func() {
		ctrl.Stop()
		close(stopped)
	}()
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		pump, err := eqs.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		t.Fatalf("ATO worker did not exit after disable on alert; Stop is blocked, pump on: %v", pump.On)
	}
	pump, err := eqs.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	if pump.On {
		t.Fatal("pump left on after the ATO disabled itself on alert")
	}
}

// Simulate a slow or unavailable store while the worker disables itself.
type alertRepository struct {
	repository
	saving  chan struct{}
	release chan struct{}
	fail    atomic.Bool
}

func (r *alertRepository) Update(id string, a ATO) error {
	if !a.Enable && a.Name == "original" {
		if r.saving != nil {
			close(r.saving)
			<-r.release
			r.saving = nil
		}
		if r.fail.Load() {
			return errors.New("storage unavailable")
		}
	}
	return r.repository.Update(id, a)
}

func alertATO() ATO {
	return ATO{Name: "original", Inlet: "1", Period: 1, Enable: true, DisableOnAlert: true, Notify: Notify{Enable: true, Max: 1}}
}

func TestAlertConcurrentEdit(t *testing.T) {
	for _, enable := range []bool{false, true} {
		name := "save disabled edit"
		if enable {
			name = "reject concurrent rearm"
		}
		t.Run(name, func(t *testing.T) {
			c := setupATOController(t)
			defer c.c.Store().Close()
			defer c.Stop()
			saving, release := make(chan struct{}), make(chan struct{})
			c.repo = &alertRepository{repository: c.repo, saving: saving, release: release}
			a := alertATO()
			if err := c.Create(a); err != nil {
				t.Fatal(err)
			}
			select {
			case <-saving:
			case <-time.After(4 * time.Second):
				close(release)
				t.Fatal("no sensor alert")
			}
			a.Name = "edited"
			a.Period = 60
			a.Enable = enable
			result := make(chan error, 1)
			go func() { result <- c.Update("1", a) }()
			// The update has read the prior config and is joining this worker.
			deadline := time.Now().Add(2 * time.Second)
			for c.workers.Count() != 0 && time.Now().Before(deadline) {
				time.Sleep(time.Millisecond)
			}
			close(release)
			select {
			case err := <-result:
				if enable && (err == nil || !strings.Contains(err.Error(), "disabled during update")) {
					t.Fatalf("expected re-arm conflict, got %v", err)
				}
				if !enable && err != nil {
					t.Fatal(err)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("update blocked")
			}
			got, err := c.Get("1")
			if err != nil {
				t.Fatal(err)
			}
			if got.Enable || c.workers.Count() != 0 {
				t.Fatal("alert restarted worker")
			}
			if !enable && (got.Name != "edited" || got.Period != 60) {
				t.Fatalf("lost edit: %+v", got)
			}
		})
	}
}

type alertPump struct {
	controller.Subsystem
	on, off atomic.Int32
	fail    atomic.Bool
}

func (p *alertPump) On(_ string, b bool) error {
	if b {
		p.on.Add(1)
		return nil
	}
	p.off.Add(1)
	if p.fail.Load() {
		return errors.New("relay unavailable")
	}
	return nil
}

type alertController struct {
	controller.Controller
	pump     *alertPump
	reported chan string
}

func (c alertController) Subsystem(name string) (controller.Subsystem, error) {
	if name == storage.EquipmentBucket {
		return c.pump, nil
	}
	return c.Controller.Subsystem(name)
}
func (c alertController) LogError(_ string, msg string) error {
	select {
	case c.reported <- msg:
	default:
	}
	return nil
}

func TestAlertShutdownFailures(t *testing.T) {
	for _, failure := range []string{"relay unavailable", "storage unavailable"} {
		t.Run(failure, func(t *testing.T) {
			c := setupATOController(t)
			defer c.c.Store().Close()
			defer c.Stop()
			r := &alertRepository{repository: c.repo}
			c.repo = r
			pump := &alertPump{}
			reported := make(chan string, 1)
			c.c = alertController{Controller: c.c, pump: pump, reported: reported}
			pump.fail.Store(failure == "relay unavailable")
			r.fail.Store(failure == "storage unavailable")
			a := alertATO()
			a.Control = true
			a.Pump = "1"
			if err := c.Create(a); err != nil {
				t.Fatal(err)
			}
			select {
			case msg := <-reported:
				if !strings.Contains(msg, failure) {
					t.Fatal(msg)
				}
			case <-time.After(4 * time.Second):
				t.Fatal("shutdown failure went unreported")
			}
			got, err := c.Get("1")
			if err != nil || !got.Enable {
				t.Fatalf("premature disable: %+v %v", got, err)
			}
			if pump.fail.Load() {
				// A persistent failure must not hang the join or allow a replacement.
				done := make(chan error, 1)
				go func() { done <- c.Reset("1") }()
				select {
				case err := <-done:
					if err == nil || !strings.Contains(err.Error(), failure) {
						t.Fatalf("reset: %v", err)
					}
				case <-time.After(2 * time.Second):
					t.Fatal("reset blocked")
				}
				// Recovery must not require a second reset.
				pump.fail.Store(false)
			} else {
				r.fail.Store(false)
			}
			deadline := time.Now().Add(4 * time.Second)
			for time.Now().Before(deadline) {
				got, err = c.Get("1")
				if err != nil {
					t.Fatal(err)
				}
				if !got.Enable {
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			if got.Enable || pump.on.Load() != 1 || pump.off.Load() < 1 {
				t.Fatalf("enabled=%v ON=%d OFF=%d", got.Enable, pump.on.Load(), pump.off.Load())
			}
			if failure == "storage unavailable" && pump.off.Load() != 1 {
				t.Fatal("write retry repeated pump command")
			}
		})
	}
}

func TestStopWhileAlertWriteUnavailable(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	r := &alertRepository{repository: c.repo}
	r.fail.Store(true)
	c.repo = r
	reported := make(chan string, 1)
	c.c = alertController{Controller: c.c, pump: &alertPump{}, reported: reported}
	if err := c.Create(alertATO()); err != nil {
		t.Fatal(err)
	}
	select {
	case <-reported:
	case <-time.After(4 * time.Second):
		t.Fatal("no alert write failure")
	}
	stopped := make(chan struct{})
	go func() { c.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Fatal("shutdown blocked on failed storage")
	}
	if c.workers.Count() != 0 {
		t.Fatal("retry worker survived Stop")
	}
	r.fail.Store(false)
	c.Start()
	got, err := c.Get("1")
	if err != nil || got.Enable || c.workers.Count() != 0 {
		t.Fatalf("Start rearmed a pending alert: %+v %v", got, err)
	}
}

func TestSettingsAfterCompletedTripDoNotRearm(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	p := &alertPump{}
	c.c = alertController{Controller: c.c, pump: p, reported: make(chan string, 1)}
	a := alertATO()
	a.Control = true
	a.Pump = "1"
	if err := c.Create(a); err != nil {
		t.Fatal(err)
	}
	until := time.Now().Add(4 * time.Second)
	for {
		got, err := c.Get("1")
		if err != nil {
			t.Fatal(err)
		}
		if !got.Enable {
			break
		}
		if time.Now().After(until) {
			t.Fatal("no trip")
		}
		time.Sleep(time.Millisecond * 10)
	}
	a.Name = "edited"
	if err := c.UpdateSettings("1", a); err != nil {
		t.Fatal(err)
	}
	got, err := c.Get("1")
	if err != nil || got.Enable || got.Name != "edited" || p.on.Load() != 1 || p.off.Load() != 1 || c.workers.Count() != 0 {
		t.Fatalf("stale edit rearmed: %+v %v", got, err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	got, err = c.Get("1")
	if err != nil || !got.Enable || c.workers.Count() != 1 {
		t.Fatalf("explicit enable failed: %+v %v", got, err)
	}
}
