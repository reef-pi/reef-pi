package macro

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

const Bucket = storage.MacroBucket
const UsageBucket = storage.MacroUsageBucket

type Subsystem struct {
	mu         sync.Mutex
	wg         sync.WaitGroup
	devMode    bool
	runtime    map[string]runtimeEntry
	quit       chan struct{} // closed by Stop; wait steps end early
	controller controller.Controller
	repo       repository
}

func New(devMode bool, c controller.Controller) (*Subsystem, error) {
	return &Subsystem{
		devMode:    devMode,
		controller: c,
		repo:       newRepository(c.Store()),
		quit:       make(chan struct{}),
	}, nil
}

func (s *Subsystem) Setup() error {
	return s.repo.Setup()
}

func (s *Subsystem) Start() {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.quit:
		s.quit = make(chan struct{})
	default:
	}
}

// Stop ends the wait steps of running macros early, so each finishes its
// remaining steps, and waits for them. Without this a long wait step held
// shutdown past systemd's stop timeout and the macro was killed partway.
func (s *Subsystem) Stop() {
	s.mu.Lock()
	select {
	case <-s.quit:
	default:
		close(s.quit)
	}
	s.mu.Unlock()
	s.wg.Wait()
}

// begin marks a macro as running and counts it for Stop. It reports false
// when the macro is already running.
func (s *Subsystem) begin(id string) (<-chan struct{}, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.runtime[id].State == "running" {
		return nil, false
	}
	if s.runtime == nil {
		s.runtime = make(map[string]runtimeEntry)
	}
	s.runtime[id] = runtimeEntry{Runtime: Runtime{State: "running"}}
	s.wg.Add(1)
	return s.quit, true
}

func (s *Subsystem) end(id string, success bool) {
	s.mu.Lock()
	if success || s.runtime[id].deleted {
		delete(s.runtime, id)
	} else {
		s.runtime[id] = runtimeEntry{Runtime: Runtime{State: "failed"}}
	}
	s.mu.Unlock()
	s.wg.Done()
}

func (s *Subsystem) On(id string, b bool) error {
	if !b {
		// For macros there is no "turn off" operation; when the ATO sensor reads
		// full (b=false) we simply do nothing rather than running the macro in
		// reverse (which may not even be configured).
		return nil
	}
	m, err := s.Get(id)
	if err != nil {
		return err
	}
	quit, ok := s.begin(id)
	if !ok {
		log.Println("macro-subsystem: macro already running, skipping:", m.Name)
		return nil
	}
	go func() {
		if err := s.execute(m, false, quit); err != nil {
			log.Println("ERROR: macro-subsystem. Failed to run macro:", m.Name, err)
		}
	}()
	return nil
}

func (s *Subsystem) InUse(depType, id string) ([]string, error) {
	var deps []string
	switch depType {
	case storage.ATOBucket:
		fallthrough
	case storage.EquipmentBucket:
		fallthrough
	case storage.TemperatureBucket:
		fallthrough
	case storage.DoserBucket:
		fallthrough
	case storage.PhBucket:
		fallthrough
	case storage.TimerBucket:
		fallthrough
	case storage.MacroBucket:
		ms, err := s.List()
		if err != nil {
			return deps, err
		}
		for _, m := range ms {
			for i, step := range m.Steps {
				if step.Type == depType {
					var g GenericStep
					if err := json.Unmarshal(step.Config, &g); err != nil {
						return deps, err
					}
					if g.ID == id {
						deps = append(deps, fmt.Sprintf("%s(step: %d)", m.Name, i+1))
					}
				}
			}
		}
		return deps, nil
	case storage.JackBucket:
		// pwm steps set a jack directly.
		ms, err := s.List()
		if err != nil {
			return deps, err
		}
		for _, m := range ms {
			for i, step := range m.Steps {
				if step.Type != "pwm" {
					continue
				}
				var p PWMStep
				if err := json.Unmarshal(step.Config, &p); err != nil {
					return deps, err
				}
				if p.ID == id {
					deps = append(deps, fmt.Sprintf("%s(step: %d)", m.Name, i+1))
				}
			}
		}
		return deps, nil
	default:
		return deps, fmt.Errorf("unknown dep type:%s", depType)
	}
}
func (s *Subsystem) GetEntity(id string) (controller.Entity, error) {
	return nil, fmt.Errorf("macro subsystem does not support 'GetEntity' interface")
}
