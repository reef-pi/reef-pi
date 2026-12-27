package timer

import (
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestTimerInUse(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()

	ctrl := New(c)
	if err := ctrl.Setup(); err != nil {
		t.Fatal(err)
	}

	trigger, _ := json.Marshal(Trigger{ID: "1"})
	j := Job{
		Name:   "EquipTimer",
		Type:   storage.EquipmentBucket,
		Target: trigger,
		Enable: false,
		Second: "0",
		Minute: "*",
		Hour:   "*",
		Day:    "*",
		Month:  "*",
		Week:   "*",
	}
	if err := ctrl.Create(j); err != nil {
		t.Fatal("Create job failed:", err)
	}

	// equipment dep
	deps, err := ctrl.InUse(storage.EquipmentBucket, "1")
	if err != nil {
		t.Error("InUse(equipment) error:", err)
	}
	if len(deps) == 0 {
		t.Error("Expected at least one equipment dep")
	}

	// unknown dep type
	if _, err := ctrl.InUse("unknown", "1"); err == nil {
		t.Error("Expected error for unknown dep type")
	}
}

func TestTimerGetEntity(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()

	ctrl := New(c)
	if _, err := ctrl.GetEntity("1"); err == nil {
		t.Error("GetEntity should return error (not supported)")
	}
}

func TestUnscheduledEnabledTimerCanBeDisabledAndDeleted(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	ctrl := New(c)
	if err := ctrl.Setup(); err != nil {
		t.Fatal(err)
	}
	trigger, _ := json.Marshal(Trigger{ID: "1"})
	j := Job{Name: "Skimmer", Type: storage.EquipmentBucket, Target: trigger, Enable: true,
		Second: "0", Minute: "*", Hour: "*", Day: "*", Month: "*", Week: "*"}
	// Saved as enabled, but never added to cron (as when adding it failed).
	created, err := ctrl.repo.Create(j)
	if err != nil {
		t.Fatal(err)
	}
	created.Enable = false
	if err := ctrl.Update(created.ID, created); err != nil {
		t.Fatal("could not disable the timer:", err)
	}
	second, err := ctrl.repo.Create(j)
	if err != nil {
		t.Fatal(err)
	}
	if err := ctrl.Delete(second.ID); err != nil {
		t.Fatal("delete reported an error:", err)
	}
}

type switchLog struct {
	controller.Subsystem
	mu    sync.Mutex
	state map[string]bool
}

func (s *switchLog) On(id string, b bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.state[id] = b
	return nil
}

func (s *switchLog) get(id string) (bool, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.state[id]
	return v, ok
}

// A restart in the middle of "skimmer off for 10 minutes, then revert" must
// still turn the skimmer back on.
func TestStopRunsPendingReverts(t *testing.T) {
	eq := &switchLog{state: map[string]bool{}}
	con, err := controller.TestControllerWithSubsystems(func(string) (controller.Subsystem, error) { return eq, nil })
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	ctrl := New(con)
	if err := ctrl.Setup(); err != nil {
		t.Fatal(err)
	}
	trigger, _ := json.Marshal(Trigger{ID: "skimmer", On: false, Revert: true, Duration: 600})
	r, err := ctrl.Runner(Job{Type: storage.EquipmentBucket, Target: trigger})
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { r.Run(); close(done) }()
	deadline := time.Now().Add(2 * time.Second)
	for {
		if on, ok := eq.get("skimmer"); ok && !on {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("timer never switched the skimmer off")
		}
		time.Sleep(10 * time.Millisecond)
	}
	ctrl.Stop()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("revert still waiting after Stop")
	}
	if on, _ := eq.get("skimmer"); !on {
		t.Fatal("skimmer left off after Stop")
	}
}
