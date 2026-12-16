package controller

import "testing"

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
