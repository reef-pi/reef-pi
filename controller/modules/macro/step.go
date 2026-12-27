package macro

import (
	"encoding/json"
	"fmt"
	"log"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
)

type GenericStep struct {
	ID string `json:"id"`
	On bool   `json:"on"`
}

type WaitStep struct {
	Duration time.Duration `json:"duration"`
}
type AlertStep struct {
	Title   string `json:"title"`
	Message string `json:"message"`
}

type PWMStep struct {
	ID    string  `json:"id"`
	Value float64 `json:"value"`
}

type Step struct {
	Type   string          `json:"type"`
	Config json.RawMessage `json:"config"`
}

func (s *Step) Run(c controller.Controller, reverse bool) error {
	return s.run(c, reverse, nil)
}

// run executes the step. A wait step ends early once quit is closed, so a
// macro that is running at shutdown finishes its remaining steps instead of
// being killed partway with equipment left in its middle state.
func (s *Step) run(c controller.Controller, reverse bool, quit <-chan struct{}) error {
	switch s.Type {
	case storage.EquipmentBucket, storage.ATOBucket, storage.TemperatureBucket, storage.LightingBucket,
		storage.DoserBucket, storage.PhBucket, storage.TimerBucket, storage.MacroBucket:
		var g GenericStep
		if err := json.Unmarshal(s.Config, &g); err != nil {
			return err
		}
		state := g.On
		if reverse {
			state = !state
		}
		sub, err := c.Subsystem(s.Type)
		if err != nil {
			return err
		}
		log.Println("macro-subsystem: executing step: ", s.Type, "id:", g.ID, " state:", state)
		return sub.On(g.ID, state)
	case "subsystem":
		var g GenericStep
		if err := json.Unmarshal(s.Config, &g); err != nil {
			return err
		}
		state := g.On
		if reverse {
			state = !state
		}
		if g.ID == storage.MacroBucket {
			// Stopping the macro subsystem waits for running macros, this one
			// included, so it could never return.
			return fmt.Errorf("a macro step can not start or stop the macro subsystem")
		}
		sub, err := c.Subsystem(g.ID)
		if err != nil {
			return err
		}
		if state {
			sub.Start()
			return nil
		}
		sub.Stop()
		return nil
	case "wait":
		var w WaitStep
		if err := json.Unmarshal(s.Config, &w); err != nil {
			return err
		}
		log.Println("macro-subsystem: executing step: sleep for", int(w.Duration), "seconds")
		t := time.NewTimer(w.Duration * time.Second)
		defer t.Stop()
		select {
		case <-t.C:
		case <-quit:
			log.Println("macro-subsystem: shutting down, ending wait step early")
		}
		return nil
	case "alert":
		var a AlertStep
		if err := json.Unmarshal(s.Config, &a); err != nil {
			return err
		}
		log.Println("macro-subsystem: executing step: alert")
		_, err := c.Telemetry().Mail(a.Title, a.Message)
		return err
	case "pwm":
		var p PWMStep
		if err := json.Unmarshal(s.Config, &p); err != nil {
			return err
		}
		j, err := c.DM().Jacks().Get(p.ID)
		if err != nil {
			return err
		}
		values := connectors.PinValues{}
		for _, pin := range j.Pins {
			values[pin] = p.Value
		}
		log.Println("macro-subsystem: executing step: pwm jack:", j.Name, "value:", p.Value)
		return c.DM().Jacks().Control(p.ID, values)
	default:
		return fmt.Errorf("Unknown step type:%s", s.Type)
	}
}
