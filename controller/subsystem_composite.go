package controller

import (
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/storage"
)

type SubsystemComposite struct {
	mu         *sync.RWMutex
	components map[string]Subsystem
}

func NewSubsystemComposite() *SubsystemComposite {
	return &SubsystemComposite{
		mu:         new(sync.RWMutex),
		components: make(map[string]Subsystem),
	}
}

func (s *SubsystemComposite) Unload(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.components, name)
}

// UnloadAll stops every subsystem in start order, except macros and equipment.
// ATO and other consumers can request equipment-off from Stop, so equipment
// goes last. Stopping macros waits for running ones to finish, which can take
// longer than systemd allows, so by then the control loops must have turned
// their outputs off and saved their usage.
func (s *SubsystemComposite) UnloadAll() error {
	var result error
	var names, last []string
	for _, name := range s.orderedNames() {
		switch name {
		case storage.EquipmentBucket:
			last = append(last, name)
		case storage.MacroBucket:
			last = append([]string{name}, last...)
		default:
			names = append(names, name)
		}
	}
	names = append(names, last...)

	for _, sName := range names {
		sController, err := s.Sub(sName)
		if err != nil {
			continue
		}
		log.Println("Unloading module:", sName)
		if checked, ok := sController.(interface{ StopWithError() error }); ok {
			if err := checked.StopWithError(); err != nil {
				result = errors.Join(result, fmt.Errorf("%s shutdown: %w", sName, err))
			}
		} else {
			sController.Stop()
		}
		s.Unload(sName)
		log.Println("Successfully unloaded module:", sName)
	}
	return result
}

func (s *SubsystemComposite) Load(name string, sub Subsystem) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.components[name] = sub
}

func (s *SubsystemComposite) Sub(name string) (Subsystem, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	sub, ok := s.components[name]
	if !ok {
		return nil, fmt.Errorf("subsystem not present: %s", name)
	}
	return sub, nil
}

func (s *SubsystemComposite) LoadAPI(router chi.Router) {
	for _, sController := range s.components {
		sController.LoadAPI(router)
	}
}

// startOrder lists subsystems that must start before the rest. Equipment
// comes first because ATO, temperature, pH, doser and macros switch it, and
// the control loops come before scheduled and optional modules. Subsystems
// not named here start afterwards in name order.
var startOrder = []string{
	storage.EquipmentBucket,
	storage.ATOBucket,
	storage.TemperatureBucket,
	storage.PhBucket,
	storage.DoserBucket,
	storage.LightingBucket,
	storage.TimerBucket,
	storage.MacroBucket,
}

// orderedNames returns the loaded subsystems in start order.
func (s *SubsystemComposite) orderedNames() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	names := make([]string, 0, len(s.components))
	seen := make(map[string]bool, len(startOrder))
	for _, name := range startOrder {
		if _, ok := s.components[name]; ok {
			names = append(names, name)
			seen[name] = true
		}
	}
	var rest []string
	for name := range s.components {
		if !seen[name] {
			rest = append(rest, name)
		}
	}
	sort.Strings(rest)
	return append(names, rest...)
}

// Setup sets up and starts every subsystem in a fixed order. A subsystem that
// fails to set up is skipped and reported, and the others still start, so a
// broken camera or journal never keeps temperature or ATO control off.
func (s *SubsystemComposite) Setup() error {
	var result error
	for _, sName := range s.orderedNames() {
		sController, err := s.Sub(sName)
		if err != nil {
			continue
		}
		log.Println("Starting subsystem:", sName)
		if err := sController.Setup(); err != nil {
			log.Println("ERROR: Failed to setup subsystem:", sName, "Error:", err)
			result = errors.Join(result, fmt.Errorf("%s:%w", sName, err))
			continue
		}
		sController.Start()
		log.Println("Successfully started subsystem:", sName)
	}
	return result
}
