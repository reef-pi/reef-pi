package macro

import (
	"fmt"
	"log"
)

//swagger:model macro
type Macro struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Steps      []Step `json:"steps"`
	Reversible bool   `json:"reversible"`
}

func (s *Subsystem) Get(id string) (Macro, error) {
	return s.repo.Get(id)
}
func (s *Subsystem) List() ([]Macro, error) {
	return s.repo.List()
}

func (s *Subsystem) Create(m Macro) error {
	return s.repo.Create(m)
}

func (s *Subsystem) Update(id string, m Macro) error {
	return s.repo.Update(id, m)
}

func (s *Subsystem) Delete(id string) error {
	return s.repo.Delete(id)
}

// Run runs a macro and returns when it is done. Stop waits for it, and a
// macro that is already running is not started a second time.
func (s *Subsystem) Run(m Macro, reverse bool) error {
	if reverse && !m.Reversible {
		return fmt.Errorf("macro is not reversible")
	}
	quit, ok := s.begin(m.ID)
	if !ok {
		return fmt.Errorf("macro %q is already running", m.Name)
	}
	defer s.end(m.ID)
	return s.runSteps(m, reverse, quit)
}

func (s *Subsystem) runSteps(m Macro, reverse bool, quit <-chan struct{}) error {
	log.Println("macro-subsystem. Running:", m.Name)
	steps := m.Steps
	if reverse {
		steps = []Step{}
		for i := len(m.Steps); i > 0; i-- {
			steps = append(steps, m.Steps[i-1])
		}
	}
	for i, step := range steps {
		if err := step.run(s.controller, reverse, quit); err != nil {
			return fmt.Errorf("macro %q step %d (%s): %w", m.Name, i+1, step.Type, err)
		}
	}
	log.Println("macro-subsystem. Finished:", m.Name)
	return nil
}
