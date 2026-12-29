package ph

import (
	"fmt"
	"log"
	"math/rand"
	"time"

	"github.com/casbin/govaluate"

	"github.com/reef-pi/reef-pi/controller/utils"

	"github.com/reef-pi/reef-pi/hal"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"

	"github.com/reef-pi/reef-pi/controller/telemetry"
)

const ReadingsBucket = storage.PhReadingsBucket

type Notify struct {
	Enable bool    `json:"enable"`
	Min    float64 `json:"min"`
	Max    float64 `json:"max"`
}

type ChartConfig struct {
	YMin  float64 `json:"ymin"`
	YMax  float64 `json:"ymax"`
	Color string  `json:"color"`
	Unit  string  `json:"unit"`
}

//swagger:model phProbe
type Probe struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Enable      bool          `json:"enable"`
	Period      time.Duration `json:"period"`
	AnalogInput string        `json:"analog_input"`
	Control     bool          `json:"control"`
	Notify      Notify        `json:"notify"`
	UpperEq     string        `json:"upper_eq"`
	DownerEq    string        `json:"downer_eq"`
	Min         float64       `json:"min"`
	Max         float64       `json:"max"`
	Hysteresis  float64       `json:"hysteresis"`
	IsMacro     bool          `json:"is_macro"`
	OneShot     bool          `json:"one_shot"`
	Chart       ChartConfig   `json:"chart"`
	Transformer string        `json:"transformer"`
	h           *controller.Homeostasis
}

func (p *Probe) loadHomeostasis(c controller.Controller) {
	hConf := controller.HomeoStasisConfig{
		Name:       p.Name,
		Upper:      p.UpperEq,
		Downer:     p.DownerEq,
		Min:        p.Min,
		Max:        p.Max,
		Period:     int(p.Period),
		IsMacro:    p.IsMacro,
		Hysteresis: p.Hysteresis,
	}
	p.h = controller.NewHomeostasis(c, hConf)
}

//swagger:model calibrationPoint
type CalibrationPoint struct {
	Type     string  `json:"type"`
	Expected float64 `json:"expected"`
	Observed float64 `json:"observed"`
}

func (c *Controller) Get(id string) (Probe, error) {
	return c.repo.Get(id)
}

func (c *Controller) List() ([]Probe, error) {
	return c.repo.List()
}

func (p Probe) Validate() error {
	if p.Period <= 0 {
		return fmt.Errorf("Period should be positive. Supplied: %d", p.Period)
	}
	if p.Transformer != "" {
		expr, err := govaluate.NewEvaluableExpression(p.Transformer)
		if err != nil {
			return fmt.Errorf("invalid transformer expression '%s'. Failed to parse: %w", p.Transformer, err)
		}
		parameters := make(map[string]interface{}, 1)
		parameters["v"] = 0.0
		result, err := expr.Evaluate(parameters)
		if err != nil {
			return fmt.Errorf("invalid transformer expression '%s'. Failed to evaluate: %w", p.Transformer, err)
		}
		_, ok := result.(float64)
		if !ok {
			return fmt.Errorf("invalid transformer expression '%s'. failed to typecast result '%v' into float64", p.Transformer, result)
		}
	}
	return nil
}

func (c *Controller) Create(p Probe) error {
	if err := p.Validate(); err != nil {
		return err
	}
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	p, err := c.repo.Create(p)
	if err != nil {
		return err
	}
	c.statsMgr.Initialize(p.ID)
	if p.Enable {
		p.CreateFeed(c.c.Telemetry())
		c.replacePollerLocked(p)
	}
	return nil
}

func (c *Controller) Update(id string, p Probe) error {
	p.ID = id
	if err := p.Validate(); err != nil {
		return err
	}
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	old, oldErr := c.Get(id)
	if err := c.repo.Update(id, p); err != nil {
		return err
	}
	if p.Enable {
		p.CreateFeed(c.c.Telemetry())
	}
	c.replacePollerLocked(p)
	if oldErr == nil {
		c.releaseOutputs(old, &p)
	}
	// Save the last sample after the poller exits. Stop only flushes active workers.
	if !p.Enable && c.statsMgr.IsLoaded(id) {
		return c.statsMgr.Save(id)
	}
	return nil
}

func (c *Controller) Delete(id string) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	old, oldErr := c.Get(id)
	if err := c.repo.Delete(id); err != nil {
		return err
	}
	c.replacePollerLocked(Probe{ID: id})
	if oldErr == nil {
		c.releaseOutputs(old, nil)
	}
	if err := c.statsMgr.Delete(id); err != nil {
		log.Println("ERROR: ph subsystem: Failed to delete readings for probe:", id)
	}

	c.Lock()
	delete(c.calibrators, id)
	c.Unlock()
	return nil
}

// releaseOutputs turns off the equipment (or macros) that old controlled and
// next no longer does, so a CO2 solenoid or doser does not stay on after its
// probe is deleted, disabled or moved to other equipment.
func (c *Controller) releaseOutputs(old Probe, next *Probe) {
	if !old.Control {
		return
	}
	keep := map[string]bool{}
	if next != nil && next.Enable && next.Control && next.IsMacro == old.IsMacro {
		keep[next.UpperEq], keep[next.DownerEq] = true, true
	}
	old.loadHomeostasis(c.c)
	for _, id := range []string{old.UpperEq, old.DownerEq} {
		if id == "" || keep[id] {
			continue
		}
		if err := old.h.Sub().On(id, false); err != nil {
			log.Println("ERROR: ph subsystem: failed to switch off", id, "released by", old.Name, "Error:", err)
		}
	}
}

func (c *Controller) Read(p Probe) (float64, error) {
	var v float64
	if c.devMode {
		v = 8 + rand.Float64()*2
	} else {
		v1, err := c.ais.Read(p.AnalogInput)
		if err != nil {
			return 0, fmt.Errorf("pH probe %q failed to read analog input %q: %w", p.Name, p.AnalogInput, err)
		}
		v = v1
	}
	if p.Transformer != "" {
		expr, err := govaluate.NewEvaluableExpression(p.Transformer)
		if err != nil {
			return -1, fmt.Errorf("pH probe %q has invalid transformer %q: %w", p.Name, p.Transformer, err)
		}
		parameters := make(map[string]interface{}, 1)
		parameters["v"] = v
		result, err := expr.Evaluate(parameters)
		if err != nil {
			return -1, fmt.Errorf("pH probe %q failed to evaluate transformer %q: %w", p.Name, p.Transformer, err)
		}
		log.Println("ph subsystem executing transform:", p.Transformer, "with value:", v, "result:", result)
		v1, ok := result.(float64)
		if !ok {
			return -1, fmt.Errorf("failed to typecast '%v' into float64", result)
		}
		v = v1
	}
	return utils.RoundToTwoDecimal(v), nil
}

func (c *Controller) Run(p Probe, quit chan struct{}) error {
	return c.run(p, quit, false)
}

func (c *Controller) run(p Probe, quit <-chan struct{}, managed bool) error {
	if p.Period <= 0 {
		log.Printf("ERROR: ph subsystem. Invalid period set for probe:%s. Expected positive, found:%d\n", p.Name, p.Period)
		return fmt.Errorf("invalid period: %d for probe: %s", p.Period, p.Name)
	}
	if p.Control {
		p.loadHomeostasis(c.c)
	}
	p.CreateFeed(c.c.Telemetry())
	ticker := time.NewTicker(p.Period * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			reading, err := c.checkAndControl(p)
			if p.OneShot {
				if err != nil {
					return err
				}
				if p.WithinRange(reading) {
					// Hysteresis keeps the equipment on inside the range, and
					// nothing watches it once this loop ends.
					if p.Control {
						if err := p.h.Off(); err != nil {
							log.Println("ERROR: ph subsystem: one-shot failed to switch off equipment, retrying:", p.Name, "Error:", err)
							c.c.LogError("ph-"+p.ID, "Failed to switch off equipment after one-shot run of "+p.Name+". Error:"+err.Error())
							continue
						}
					}
					p.Enable = false
					if managed {
						// The managed worker is joined while lifecycleMu is held.
						// Persist its one-shot completion without re-entering Update,
						// which would wait on that same lifecycle lock.
						return c.repo.Update(p.ID, p)
					}
					return c.Update(p.ID, p)
				}
			}
		case <-quit:
			return nil
		}
	}
}

func (c *Controller) checkAndControl(p Probe) (float64, error) {
	reading, err := c.Read(p)
	if err != nil {
		log.Println("ph subsystem: ERROR: Failed to read probe:", p.Name, ". Error:", err)
		c.c.LogError("ph-"+p.ID, "ph subsystem: Failed read probe:"+p.Name+"Error:"+err.Error())
		return 0, err
	}
	c.Lock()
	calibrator, exists := c.calibrators[p.ID]
	if exists {
		reading = calibrator.Calibrate(reading)
	}

	log.Println("ph subsystem: Probe:", p.Name, "Reading:", reading)
	u := controller.NewObservation(reading)
	if p.Control {
		if err := p.h.Sync(&u); err != nil {
			log.Println("ERROR: Failed to execute ph control logic. Error:", err)
		}
	}
	c.statsMgr.Update(p.ID, u)
	c.Unlock()
	// Control first, and mail without the lock: a slow mail server must not
	// delay switching, or block the other probes.
	notifyIfNeeded(c.c.Telemetry(), p, reading)
	c.c.Telemetry().EmitMetric("ph", p.Name, reading)
	return reading, nil
}

func (c *Controller) Calibrate(id string, ms []hal.Measurement) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	p, err := c.Get(id)
	if err != nil {
		return err
	}
	if p.Enable {
		return fmt.Errorf("Probe must be disabled from automatic polling before running calibration")
	}

	c.Lock()
	defer c.Unlock()
	return c.saveCalibrationLocked(id, ms)
}

func probeCalibrator(ms []hal.Measurement) (hal.Calibrator, error) {
	if len(ms) == 3 {
		return newThreePointCalibrator(ms)
	}
	return hal.CalibratorFactory(ms)
}

func (c *Controller) saveCalibrationLocked(id string, ms []hal.Measurement) error {
	cal, err := probeCalibrator(ms)
	if err != nil {
		return err
	}
	if err := c.repo.SaveCalibration(id, ms); err != nil {
		return err
	}
	c.calibrators[id] = cal
	return nil
}

func (c *Controller) CalibratePoint(id string, point CalibrationPoint) error {
	c.lifecycleMu.Lock()
	defer c.lifecycleMu.Unlock()
	p, err := c.Get(id)
	if err != nil {
		return err
	}
	if p.Enable {
		return fmt.Errorf("Probe must be disabled from automatic polling before running calibration")
	}

	c.Lock()
	defer c.Unlock()
	var calibration []hal.Measurement

	//Append to existing calibration unless the point is the mid point.
	//Receiving a mid point calibration resets the calibration process.
	if point.Type != "mid" {
		var err error
		calibration, err = c.repo.GetCalibration(p.ID)
		if err != nil {
			log.Println("ph-subsystem. No calibration data found for probe:", p.Name)
		}
		// Remove any existing point with the same expected value so re-calibrating
		// a single point does not accumulate duplicates.
		filtered := calibration[:0]
		for _, m := range calibration {
			if m.Expected != point.Expected {
				filtered = append(filtered, m)
			}
		}
		calibration = filtered
	}
	calibration = append(calibration, hal.Measurement{Expected: point.Expected, Observed: point.Observed})
	return c.saveCalibrationLocked(id, calibration)
}

func (p Probe) CreateFeed(t telemetry.Telemetry) {
	t.CreateFeedIfNotExist("ph-" + p.Name)
}
func notifyIfNeeded(t telemetry.Telemetry, p Probe, reading float64) {
	if !p.Notify.Enable {
		return
	}
	subject := fmt.Sprintf("sensor '%s' is out of range", p.Name)
	format := "Current value of probe '%s' (%s) is out of acceptable range ( %s - %s )"
	body := fmt.Sprintf(format, p.Name, utils.FormatFloat(reading), utils.FormatFloat(p.Notify.Min), utils.FormatFloat(p.Notify.Max))
	if reading >= p.Notify.Max {
		t.Alert(subject, p.Name+" is high. "+body)
		return
	}
	if reading <= p.Notify.Min {
		t.Alert(subject, p.Name+" is low. "+body)
		return
	}
}

func (p Probe) WithinRange(v float64) bool {
	return v >= p.Min && v <= p.Max
}
