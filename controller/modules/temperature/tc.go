package temperature

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/hal"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type ChartConfig struct {
	YMin  float64 `json:"ymin"`
	YMax  float64 `json:"ymax"`
	Color string  `json:"color"`
}

type Notify struct {
	Enable bool    `json:"enable"`
	Max    float64 `json:"max"`
	Min    float64 `json:"min"`
}

//swagger:model temperatureController
type TC struct {
	sync.Mutex
	ID           string        `json:"id"`
	Name         string        `json:"name"`
	Max          float64       `json:"max"`
	Min          float64       `json:"min"`
	Hysteresis   float64       `json:"hysteresis"`
	Heater       string        `json:"heater"`
	Cooler       string        `json:"cooler"`
	Period       time.Duration `json:"period"`
	Control      bool          `json:"control"`
	Enable       bool          `json:"enable"`
	FailSafe     bool          `json:"fail_safe"`
	Notify       Notify        `json:"notify"`
	Sensor       string        `json:"sensor"`
	AnalogInput  string        `json:"analog_input"`
	Fahrenheit   bool          `json:"fahrenheit"`
	IsMacro      bool          `json:"is_macro"`
	OneShot      bool          `json:"one_shot"`
	Chart        ChartConfig   `json:"chart"`
	h            *controller.Homeostasis
	devTank      devTank
	currentValue float64
	calibrator   hal.Calibrator
}

func (t *TC) loadHomeostasis(c controller.Controller) {
	t.Lock()
	defer t.Unlock()
	hConf := controller.HomeoStasisConfig{
		Name:       t.Name,
		Upper:      t.Heater,
		Downer:     t.Cooler,
		Min:        t.Min,
		Max:        t.Max,
		Period:     int(t.Period),
		Hysteresis: t.Hysteresis,
		IsMacro:    t.IsMacro,
	}
	t.h = controller.NewHomeostasis(c, hConf)
}

func (c *Controller) Get(id string) (*TC, error) {
	c.Lock()
	tc, ok := c.tcs[id]
	defer c.Unlock()
	if !ok {
		return nil, fmt.Errorf("temperature controller with id '%s' is not present", id)
	}
	return tc, nil
}

func (c *Controller) List() ([]*TC, error) {
	return c.repo.List()
}

func (c *Controller) Create(tc *TC) error {
	if tc.Period <= 0 {
		return fmt.Errorf("Check period for temperature controller must be greater than zero")
	}
	c.Lock()
	if err := c.repo.Create(tc); err != nil {
		c.Unlock()
		return err
	}

	c.tcs[tc.ID] = tc
	c.statsMgr.Initialize(tc.ID)
	c.Unlock()
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.replaceWorkerLocked(nil, tc)
	return nil
}

func (c *Controller) Update(id string, tc *TC) error {
	tc.ID = id
	if tc.Period <= 0 {
		return fmt.Errorf("Period should be positive. Supplied:%d", tc.Period)
	}
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.Lock()
	if err := c.repo.Update(id, tc); err != nil {
		c.Unlock()
		return err
	}
	old := c.tcs[tc.ID]
	c.tcs[tc.ID] = tc
	c.Unlock()
	c.replaceWorkerLocked(old, tc)
	return nil
}

// releaseOutputs turns off the heater and cooler that old controlled and next
// no longer does (it is deleted, disabled, not controlling, or moved to other
// equipment), so they don't stay on with nothing watching them. A restart
// leaves them alone: a heater keeps its own thermostat while reef-pi is down.
func (c *Controller) releaseOutputs(old, next *TC) {
	if old == nil {
		return
	}
	old.Lock()
	h := old.h
	old.Unlock()
	if !old.Control || h == nil {
		return
	}
	keep := map[string]bool{}
	if next != nil && next.Enable && next.Control && next.IsMacro == old.IsMacro {
		keep[next.Heater], keep[next.Cooler] = true, true
	}
	for _, id := range []string{old.Heater, old.Cooler} {
		if id == "" || keep[id] {
			continue
		}
		if err := h.Sub().On(id, false); err != nil {
			log.Println("ERROR: temperature subsystem: failed to switch off", id, "released by", old.Name, "Error:", err)
		}
	}
}

func (c *Controller) Delete(id string) error {
	tc, err := c.Get(id)
	if err != nil {
		return err
	}

	tcs, err := c.List()
	if err != nil {
		return err
	}

	deleteCalibration := true
	for _, t := range tcs {
		if t.ID != tc.ID && t.Sensor == tc.Sensor {
			deleteCalibration = false
		}
	}
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	c.workers.Stop(id)
	c.releaseOutputs(tc, nil)
	c.Lock()
	defer c.Unlock()

	if deleteCalibration {

		c.repo.DeleteCalibration(tc.Sensor)
		delete(c.calibrators, tc.Sensor)
	}

	if err := c.repo.Delete(id); err != nil {
		return err
	}
	if err := c.repo.DeleteUsage(id); err != nil {
		log.Println("ERROR:  temperature subsystem: Failed to delete usage details for sensor:", id)
	}
	delete(c.tcs, id)
	return nil
}

func (c *Controller) IsEquipmentInUse(id string) (bool, error) {
	c.Lock()
	defer c.Unlock()
	tcs, err := c.List()
	if err != nil {
		return false, err
	}
	for _, tc := range tcs {
		if tc.Heater == id {
			return true, nil
		}
		if tc.Cooler == id {
			return true, nil
		}
	}
	return false, nil
}

func (c *Controller) Run(t *TC, quit chan struct{}) error {
	return c.run(t, quit, false)
}

// run is one controller's loop. A managed loop belongs to c.workers and must
// not call Update, which would wait for this same loop to exit.
func (c *Controller) run(t *TC, quit <-chan struct{}, managed bool) error {
	t.CreateFeed(c.c.Telemetry())
	if t.Period <= 0 {
		log.Printf("ERROR: temperature subsystem. Invalid period set for sensor:%s. Expected positive, found:%d\n", t.Name, t.Period)
		return nil
	}
	t.loadHomeostasis(c.c)
	ticker := time.NewTicker(t.Period * time.Second)
	// The systemd watchdog restarts reef-pi if this loop stops making
	// progress, such as on a sensor read that never returns (#3493).
	heart := c.c.Liveness().Watch("temperature controller "+t.Name, t.Period*time.Second)
	defer heart.Stop()
	defer func() {
		if r := recover(); r != nil {
			log.Printf("ERROR: temperature subsystem. Panic in Run goroutine for sensor:%s: %v\n", t.Name, r)
			c.c.LogError("tc-"+t.ID, fmt.Sprintf("temperature controller goroutine panicked: %v", r))
		}
	}()
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			reading, err := c.Check(t)
			heart.Beat()
			if t.OneShot {
				if err != nil {
					return err
				}
				if t.WithinRange(reading) {
					// Hysteresis keeps the heater or cooler on inside the range,
					// and nothing watches it once this loop ends.
					if t.Control {
						if err := t.h.Off(); err != nil {
							log.Println("ERROR: temperature subsystem: one-shot failed to switch off heater and cooler, retrying:", t.Name, "Error:", err)
							c.c.LogError("tc-"+t.ID, "Failed to switch off heater and cooler after one-shot run of "+t.Name+". Error:"+err.Error())
							continue
						}
					}
					t.SetEnable(false)
					if managed {
						return c.saveOneShotDone(t)
					}
					return c.Update(t.ID, t)
				}
			}
		case <-quit:
			return nil
		}
	}
}

// saveOneShotDone records that a managed one-shot loop finished. The loop
// then returns on its own, so it does not go through Update.
func (c *Controller) saveOneShotDone(t *TC) error {
	c.Lock()
	defer c.Unlock()
	return c.repo.Update(t.ID, t)
}

// clone copies the saved settings of a controller, without its runtime state.
func (t *TC) clone() (*TC, error) {
	t.Lock()
	b, err := json.Marshal(t)
	t.Unlock()
	if err != nil {
		return nil, err
	}
	n := new(TC)
	return n, json.Unmarshal(b, n)
}

func (tc *TC) SetEnable(b bool) {
	tc.Lock()
	defer tc.Unlock()
	tc.Enable = b
}

func (tc *TC) CreateFeed(telemetry telemetry.Telemetry) {
	tc.Lock()
	defer tc.Unlock()
	if !tc.Enable {
		return
	}
	telemetry.CreateFeedIfNotExist(tc.Name + "-reading")
	if !tc.Control {
		return
	}
	if tc.Heater != "" {
		telemetry.CreateFeedIfNotExist(tc.Name + "-heater")
	}
	if tc.Cooler != "" {
		telemetry.CreateFeedIfNotExist(tc.Name + "-cooler")
	}
}

// CalibrationPoints reads the durable measurements shared by each sensor.
func (c *Controller) CalibrationPoints() (map[string][]hal.Measurement, error) {
	return c.repo.ListCalibrations()
}

func (c *Controller) Calibrate(id string, ms []hal.Measurement) error {
	tc, err := c.Get(id)
	if err != nil {
		return err
	}
	cal, err := hal.CalibratorFactory(ms)
	if err != nil {
		return err
	}
	c.Lock()
	defer c.Unlock()

	if err := c.repo.UpdateCalibration(tc.Sensor, ms); err != nil {
		return err
	}
	c.calibrators[tc.Sensor] = cal
	return nil
}

func (t *TC) WithinRange(v float64) bool {
	return v >= t.Min && v <= t.Max
}
