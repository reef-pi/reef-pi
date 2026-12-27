package macro

// Runtime is an in-memory snapshot of the current execution or its last failure.
// Step is one-based in execution order, including when a macro is reversed.
type Runtime struct {
	State    string
	Step     int
	Total    int
	StepType string
	Reverse  bool
}

type runtimeEntry struct {
	Runtime
	deleted bool
}

func (s *Subsystem) Runtime(id string) Runtime {
	s.mu.Lock()
	defer s.mu.Unlock()
	if entry, ok := s.runtime[id]; ok {
		return entry.Runtime
	}
	return Runtime{State: "idle"}
}

func (s *Subsystem) setRuntimeStep(id string, step, total int, stepType string, reverse bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entry := s.runtime[id]
	entry.Runtime = Runtime{State: "running", Step: step, Total: total, StepType: stepType, Reverse: reverse}
	s.runtime[id] = entry
}
