package controller

import (
	"errors"
	"strings"
	"testing"
)

func TestSubsystemComposite(t *testing.T) {
	s := NewSubsystemComposite()

	if _, err := s.Sub("noop"); err == nil {
		t.Error("Expected error for unknown subsystem")
	}

	s.Load("noop", NoopSubsystem())
	if _, err := s.Sub("noop"); err != nil {
		t.Error("Expected no error for known subsystem")
	}
	s.Unload("noop")
	if _, err := s.Sub("noop"); err == nil {
		t.Error("Expected error for unknown subsystem")
	}

	s.Load("noop", NoopSubsystem())

	if err := s.Setup(); err != nil {
		t.Error(err)
	}

	s.UnloadAll()

	if _, err := s.Sub("noop"); err == nil {
		t.Error("Expected error for unknown subsystem")
	}
}

type stopHook struct {
	Subsystem
	stop func()
}

func (s stopHook) Stop() { s.stop() }

func TestEquipmentAvailableDuringShutdown(t *testing.T) {
	s := NewSubsystemComposite()
	stopped := false
	s.Load("equipment", stopHook{stop: func() { stopped = true }})
	s.Load("ato", stopHook{stop: func() {
		if _, err := s.Sub("equipment"); err != nil || stopped {
			t.Error("equipment unavailable during pump shutdown")
		}
	}})
	s.UnloadAll()
	if !stopped {
		t.Error("equipment not stopped")
	}
}

func TestUnloadAllStopsMacrosAfterControlLoops(t *testing.T) {
	s := NewSubsystemComposite()
	var stopped []string
	for _, name := range []string{"macro", "equipment", "journal", "temperature", "timers", "ato"} {
		s.Load(name, stopHook{stop: func() { stopped = append(stopped, name) }})
	}
	if err := s.UnloadAll(); err != nil {
		t.Fatal(err)
	}
	want := "ato,temperature,timers,journal,macro,equipment"
	if got := strings.Join(stopped, ","); got != want {
		t.Fatalf("expected stop order %s, got %s", want, got)
	}
}

type setupRecorder struct {
	Subsystem
	name    string
	fail    bool
	started *[]string
}

func (r setupRecorder) Setup() error {
	if r.fail {
		return errors.New("setup failed")
	}
	return nil
}

func (r setupRecorder) Start() { *r.started = append(*r.started, r.name) }

func TestSetupStartsInOrderAndSkipsFailures(t *testing.T) {
	s := NewSubsystemComposite()
	var started []string
	for _, name := range []string{"camera", "temperature", "journal", "equipment", "ato"} {
		s.Load(name, setupRecorder{Subsystem: NoopSubsystem(), name: name, fail: name == "camera", started: &started})
	}

	err := s.Setup()
	if err == nil || !strings.Contains(err.Error(), "camera") {
		t.Fatalf("expected the camera setup error to be reported, got %v", err)
	}
	want := []string{"equipment", "ato", "temperature", "journal"}
	if strings.Join(started, ",") != strings.Join(want, ",") {
		t.Fatalf("expected start order %v, got %v", want, started)
	}
}
