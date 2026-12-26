package timer

import (
	"encoding/json"
	"fmt"
	"log"
	"strings"

	cron "github.com/robfig/cron/v3"

	"github.com/reef-pi/reef-pi/controller/storage"
)

const Bucket = storage.TimerBucket

//swagger:model timerJob
type Job struct {
	ID     string          `json:"id"`
	Name   string          `json:"name"`
	Enable bool            `json:"enable"`
	Type   string          `json:"type"`
	Month  string          `json:"month"`
	Week   string          `json:"week"`
	Day    string          `json:"day"`
	Hour   string          `json:"hour"`
	Minute string          `json:"minute"`
	Second string          `json:"second"`
	Target json.RawMessage `json:"target"`
}

func (j *Job) CronSpec() string {
	return strings.Join([]string{j.Second, j.Minute, j.Hour, j.Day, j.Month, j.Week}, " ")
}

func (j *Job) Validate() error {
	parser := cron.NewParser(_cronParserSpec)
	if _, err := parser.Parse(j.CronSpec()); err != nil {
		return err
	}
	switch j.Type {
	case "reminder":
		var reminder Reminder
		if err := json.Unmarshal(j.Target, &reminder); err != nil {
			return err
		}
		if reminder.Title == "" {
			return fmt.Errorf("Missing reminder title")
		}
	case storage.MacroBucket,
		storage.EquipmentBucket,
		storage.ATOBucket,
		storage.CameraBucket,
		storage.DoserBucket,
		storage.LightingBucket,
		storage.PhBucket,
		storage.TemperatureBucket:
		var m Trigger
		if err := json.Unmarshal(j.Target, &m); err != nil {
			return err
		}
		if m.ID == "" {
			return fmt.Errorf("Missing %s ID", j.Type)
		}
	default:
		return fmt.Errorf("Invalid timer type: %s", j.Type)
	}
	return nil
}

func (c *Controller) Get(id string) (Job, error) {
	return c.repo.Get(id)
}

func (c *Controller) List() ([]Job, error) {
	return c.repo.List()
}

func (c *Controller) Create(job Job) error {
	if err := job.Validate(); err != nil {
		return err
	}
	created, err := c.repo.Create(job)
	if err != nil {
		return err
	}
	if created.Enable {
		return c.addToCron(created)
	}
	return nil
}

func (c *Controller) Update(id string, payload Job) error {
	if err := payload.Validate(); err != nil {
		return err
	}
	j, err := c.Get(id)
	if err != nil {
		return err
	}
	if j.Enable {
		if err := c.deleteFromCron(id); err != nil {
			log.Println("ERROR: timer subsystem: Failed to remove running job from cron. Error:", err)
			return err
		}
	}
	payload.ID = id
	if err := c.repo.Update(id, payload); err != nil {
		return err
	}
	if payload.Enable {
		return c.addToCron(payload)
	}
	return nil
}

func (c *Controller) Delete(id string) error {
	j, err := c.Get(id)
	if err != nil {
		return err
	}
	if err := c.repo.Delete(id); err != nil {
		return err
	}
	if j.Enable {
		return c.deleteFromCron(id)
	}
	return nil
}

func (c *Controller) loadAllJobs() error {
	jobs, err := c.List()
	if err != nil {
		log.Println("WARNING: timer sub system failed to list jobs. Error:", err)
		return err
	}
	if jobs == nil {
		log.Printf("No jobs present")
		return nil
	}
	for _, job := range jobs {
		if job.Enable {
			if err := c.addToCron(job); err != nil {
				log.Println("ERROR: Failed to add job in cron runner. Error:", err)
			}
		}
	}
	return nil
}

func (c *Controller) addToCron(job Job) error {
	runner, err := c.Runner(job)
	if err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	// A Stop and Start (for example from a macro step) loads every job again.
	// Drop the old entry so the job does not fire twice.
	if old, ok := c.cronIDs[job.ID]; ok && c.runner != nil {
		c.runner.Remove(old)
	}
	cronID, err := c.runner.AddJob(job.CronSpec(), runner)
	if err != nil {
		delete(c.cronIDs, job.ID)
		return err
	}
	log.Println("Successfully added cron entry. ID:", cronID)
	c.cronIDs[job.ID] = cronID
	return nil
}

func (c *Controller) deleteFromCron(jobID string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	id, ok := c.cronIDs[jobID]
	if !ok {
		// Not scheduled (adding it failed, or the subsystem is stopped):
		// nothing to remove, and the job must stay editable.
		return nil
	}
	if c.runner != nil {
		c.runner.Remove(id)
		delete(c.cronIDs, jobID)
	}
	return nil
}
