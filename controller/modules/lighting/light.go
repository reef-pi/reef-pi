package lighting

import (
	"fmt"
	"log"
	"time"

	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type Usage struct {
	Channels levels             `json:"channels"`
	Time     telemetry.TeleTime `json:"time"`
}

// Rollup keeps the latest sample of each hour.
func (u1 Usage) Rollup(ux telemetry.Metric) (telemetry.Metric, bool) {
	u2 := ux.(Usage)
	return u2, u1.Time.Hour() != u2.Time.Hour()
}

func (u1 Usage) Before(ux telemetry.Metric) bool {
	u2 := ux.(Usage)
	return u1.Time.Before(u2.Time)
}

type Light struct {
	ID       string           `json:"id"`
	Name     string           `json:"name"`
	Channels map[int]*Channel `json:"channels"`
	Jack     string           `json:"jack"`
	Enable   bool             `json:"enable"`
}

func (l *Light) LoadChannels() error {
	for _, ch := range l.Channels {
		if !ch.Manual {
			if err := ch.loadProfile(); err != nil {
				return fmt.Errorf("failed to load profile for light:%s, channel:%s, error:%w", l.Name, ch.Name, err)
			}
		}
	}
	return nil
}

func (c *Controller) Get(id string) (Light, error) {
	return c.repo.Get(id)
}

func (c *Controller) List() ([]Light, error) {
	return c.repo.List()
}

// validate checks a light before it is saved or started. previous is the
// saved light, nil for a new one. A light that keeps its jack is not checked
// against the others: reef-pi 6 let lights share one, and such lights must
// still start and stay editable until they are moved.
func (c *Controller) validate(l *Light, previous *Light) error {
	if l.Name == "" {
		return fmt.Errorf("Light name cannot be empty")
	}
	if previous == nil || previous.Jack != l.Jack {
		existing, err := c.List()
		if err != nil {
			return err
		}
		for _, e := range existing {
			if e.ID != l.ID && e.Jack == l.Jack {
				return fmt.Errorf("jack '%s' is already in use by light '%s'", l.Jack, e.Name)
			}
		}
	}
	j, err := c.jacks.Get(l.Jack)
	if err != nil {
		return fmt.Errorf("Non existent jack: '%s'. Error: %s", l.Jack, err.Error())
	}
	if l.Channels == nil {
		l.Channels = make(map[int]*Channel)
	}
	for i, pin := range j.Pins {
		ch, ok := l.Channels[pin]
		if !ok {
			ch = new(Channel)
		}
		ch.Pin = pin
		if ch.Name == "" {
			ch.Name = fmt.Sprintf("channel-%d", i+1)
		}
		if ch.ProfileSpec.Type == "" {
			ch.Manual = true
		}
		if !ch.Manual {
			if err := ch.loadProfile(); err != nil {
				return fmt.Errorf("invalid profile for channel: %s. Error: %w", ch.Name, err)
			}
		}
		if ch.Max == 0 {
			ch.Max = 100
		}
		l.Channels[pin] = ch
	}
	l.LoadChannels()
	return nil
}

type lightWorker struct {
	quit, done chan struct{}
}

// Worker lifecycle changes are serialized by the controller lock.
func (c *Controller) startLight(l Light) {
	// Start can run again without Stop (a macro subsystem step); replace the
	// old worker instead of leaking it.
	c.stopLight(l.ID)
	w := lightWorker{quit: make(chan struct{}), done: make(chan struct{})}
	c.workers[l.ID] = w
	go func() {
		defer close(w.done)
		c.Run(l, w.quit)
	}()
}

func (c *Controller) stopLight(id string) {
	if w, ok := c.workers[id]; ok {
		close(w.quit)
		// Wait for any in-flight write before clearing or reassigning the jack.
		<-w.done
		delete(c.workers, id)
	}
}

// jackDriven reports whether an enabled light other than id uses jack, as
// reef-pi 6 allowed. Its worker keeps setting the jack, so clearing it would
// only blink it off until the next tick.
func (c *Controller) jackDriven(jack, id string) bool {
	lights, err := c.List()
	if err != nil {
		return false
	}
	for _, l := range lights {
		if l.ID != id && l.Enable && l.Jack == jack {
			return true
		}
	}
	return false
}

func (c *Controller) clearLight(l Light) error {
	values := make(map[int]float64)
	for pin := range l.Channels {
		values[pin] = 0
	}
	return c.jacks.Control(l.Jack, values)
}

func (c *Controller) Create(l Light) error {
	c.Lock()
	defer c.Unlock()
	if err := c.validate(&l, nil); err != nil {
		return err
	}
	var err error
	l, err = c.repo.Create(l)
	if err != nil {
		return err
	}
	c.statsMgr.Initialize(l.ID)
	if l.Enable {
		c.startLight(l)
	}
	return nil
}

func (c *Controller) Update(id string, l Light) error {
	c.Lock()
	defer c.Unlock()
	l.ID = id
	old, err := c.Get(id)
	if err != nil {
		return err
	}
	if err := c.validate(&l, &old); err != nil {
		return err
	}
	c.stopLight(id)
	if old.Enable && (!l.Enable || old.Jack != l.Jack) && !c.jackDriven(old.Jack, id) {
		if err := c.clearLight(old); err != nil {
			c.startLight(old)
			return err
		}
	}
	if err := c.repo.Update(id, l); err != nil {
		if old.Enable {
			c.startLight(old)
		}
		return err
	}
	if l.Enable {
		c.startLight(l)
	}
	return nil
}

func (c *Controller) Delete(id string) error {
	c.Lock()
	defer c.Unlock()
	old, err := c.Get(id)
	if err != nil {
		return err
	}
	c.stopLight(id)
	if old.Enable && !c.jackDriven(old.Jack, id) {
		if err := c.clearLight(old); err != nil {
			c.startLight(old)
			return err
		}
	}
	if err := c.repo.Delete(id); err != nil {
		if old.Enable {
			c.startLight(old)
		}
		return err
	}
	return nil
}

func (c *Controller) syncLight(light Light) {
	vals := make(map[string]float64)
	for _, ch := range light.Channels {
		v, err := ch.ValueAt(time.Now())
		if err != nil {
			log.Println("ERROR: lighting subsystem. Profile value computation error. Light:", light.Name, "channel:", ch.Name, "Error:", err)
		}
		log.Println("lighting subsystem: Setting Light: ", light.Name, "Channel:", ch.Name, "Value:", v)
		c.UpdateChannel(light.Jack, *ch, v)
		ch.Value = v
		vals[ch.Name] = v
		c.c.Telemetry().EmitMetric(light.Name, ch.Name, v)
	}
	c.statsMgr.Update(light.ID, Usage{
		Time:     telemetry.TeleTime(time.Now()),
		Channels: newLevels(vals),
	})
}
func (c *Controller) Run(l Light, quit chan struct{}) {
	if err := l.LoadChannels(); err != nil {
		log.Println("ERROR:lighting subsystem: ", err)
	}
	for _, ch := range l.Channels {
		c.c.Telemetry().CreateFeedIfNotExist(l.Name + "-" + ch.Name)
	}
	c.syncLight(l)
	ticker := time.NewTicker(c.config.Interval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			c.syncLight(l)
		case <-quit:
			return
		}
	}
}
