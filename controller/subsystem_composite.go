package controller

import (
	"errors"
	"fmt"
	"log"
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

func (s *SubsystemComposite) UnloadAll() error {
	var result error
	// ATO and other consumers can request equipment-off from Stop.
	// Snapshot the order without holding a lock during those callbacks.
	s.mu.RLock()
	names := make([]string, 0, len(s.components))
	for name := range s.components {
		if name != storage.EquipmentBucket {
			names = append(names, name)
		}
	}
	if _, ok := s.components[storage.EquipmentBucket]; ok {
		names = append(names, storage.EquipmentBucket)
	}
	s.mu.RUnlock()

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

func (s *SubsystemComposite) Setup() error {
	for sName, sController := range s.components {
		log.Println("Starting subsystem:", sName)
		if err := sController.Setup(); err != nil {
			log.Println("ERROR: Failed to setup subsystem:", sName)
			return fmt.Errorf("%s:%w", sName, err)
		}
		sController.Start()
		log.Println("Successfully started subsystem:", sName)
	}
	return nil
}
