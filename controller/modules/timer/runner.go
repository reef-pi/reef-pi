package timer

import (
	"encoding/json"
	"fmt"
	"log"
	"time"

	cron "github.com/robfig/cron/v3"

	"github.com/reef-pi/reef-pi/controller"
)

type Trigger struct {
	ID       string        `json:"id"`
	Revert   bool          `json:"revert"`
	On       bool          `json:"on"`
	Duration time.Duration `json:"duration"`
}

type SubSystemRunner struct {
	Type    string
	sub     controller.Subsystem
	trigger Trigger
	stop    <-chan struct{} // closed at shutdown: revert now
}

func NewSubSystemRunner(j Job, c controller.Controller) (cron.Job, error) {
	var trigger Trigger
	if err := json.Unmarshal(j.Target, &trigger); err != nil {
		return nil, err
	}
	sub, err := c.Subsystem(j.Type)
	if err != nil {
		return nil, fmt.Errorf("failed to load target subsyetm %s error: %w", j.Type, err)
	}
	return &SubSystemRunner{
		Type:    j.Type,
		sub:     sub,
		trigger: trigger,
	}, nil
}

func (m *SubSystemRunner) Run() {
	log.Println("timer subsystem. Executing module ", m.Type, "element", m.trigger.ID)
	// A subsystem with background workers can tie the revert to the
	// exact command that started it and cancel it on replacement.
	if timed, ok := m.sub.(interface {
		OnFor(string, bool, time.Duration) error
	}); ok && m.trigger.Revert {
		if err := timed.OnFor(m.trigger.ID, m.trigger.On, m.trigger.Duration*time.Second); err != nil {
			log.Println("ERROR:", m.Type, "timed command failed:", err)
		}
		return
	}
	if err := m.sub.On(m.trigger.ID, m.trigger.On); err != nil {
		log.Println("ERROR:", m.Type, "subsystem, Failed to trigger. Error:", err)
		return
	}
	if m.trigger.Revert {
		t := time.NewTimer(m.trigger.Duration * time.Second)
		defer t.Stop()
		select {
		case <-t.C:
		case <-m.stop:
			log.Println("timer subsystem: shutting down, reverting early")
		}
		if err := m.sub.On(m.trigger.ID, !m.trigger.On); err != nil {
			log.Println("ERROR:", m.Type, "subsystem, Failed to revert. Error:", err)
		}
		log.Println("timer subsystem. Executing module ", m.Type, "element", m.trigger.ID, "reversed")
	}
}
