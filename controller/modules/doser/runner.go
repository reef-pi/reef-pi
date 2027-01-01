package doser

import (
	"log"
	"time"

	"github.com/reef-pi/reef-pi/controller/device_manager"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type Runner struct {
	pump     *Pump
	dm       *device_manager.DeviceManager
	statsMgr telemetry.StatsManager
	t        telemetry.Telemetry
	control  func(string, map[int]float64) error
	outlet   func(string, bool) error // switches a relay pump's outlet; nil uses the device manager
	sleep    func(time.Duration)
	stop     <-chan struct{} // closed at shutdown: cut the dose short
}

func (r *Runner) Run() {
	usage := Usage{
		Time: telemetry.TeleTime(time.Now()),
	}
	if r.pump.Type == "stepper" && r.pump.Stepper != nil {
		log.Println("doser sub system: running doser(stepper)", r.pump.Name, "for", r.pump.Regiment.Volume, "(ml)")
		if err := r.pump.Stepper.Dose(r.dm.Outlets(), r.pump.Regiment.Volume); err != nil {
			log.Println("ERROR: dosing subsystem. Failed to run stepper. Error:", err)
			r.logError("Failed to run stepper doser " + r.pump.Name + ". Error: " + err.Error())
			return
		}
		usage.Pump = int(r.pump.Regiment.Duration)
	} else if r.pump.Type == RelayType {
		duration := r.pump.doseDuration()
		log.Println("doser sub system: running doser(relay)", r.pump.Name, "for", duration, "(s)")
		if err := r.RelayDose(duration); err != nil {
			log.Println("ERROR: dosing subsystem. Failed to switch outlet. Error:", err)
			r.logError("Failed to run doser " + r.pump.Name + ". Error: " + err.Error())
			return
		}
		usage.Pump = int(duration)
	} else {
		duration := r.pump.doseDuration()
		log.Println("doser sub system: running doser(dcmotor)", r.pump.Name, "at", r.pump.Regiment.Speed, "%speed for", duration, "(s)")
		if err := r.PWMDose(r.pump.Regiment.Speed, duration); err != nil {
			log.Println("ERROR: dosing subsystem. Failed to control jack. Error:", err)
			r.logError("Failed to run doser " + r.pump.Name + ". Error: " + err.Error())
			return
		}
		usage.Pump = int(duration)
	}
	r.statsMgr.Update(r.pump.ID, usage)
	r.statsMgr.Save(r.pump.ID)
	r.t.EmitMetric("doser", r.pump.Name+"-usage", float64(usage.Pump))
	log.Println("dosing sub system: finished scheduled run for:", r.pump.Name)
}

const _softStartSteps = 10

// doseDuration is how long a DC or relay pump runs for one dose: the volume at
// the calibrated rate when both are known, the configured duration otherwise.
func (p *Pump) doseDuration() float64 {
	if p.Regiment.Volume > 0 && p.Regiment.VolumePerSecond > 0 {
		return p.Regiment.Volume / p.Regiment.VolumePerSecond
	}
	return p.Regiment.Duration
}

// logError records a failed scheduled run where the UI shows errors, not only
// in the system log.
func (r *Runner) logError(msg string) {
	if r.t == nil {
		return
	}
	if err := r.t.LogError("doser-"+r.pump.ID, msg); err != nil {
		log.Println("ERROR: dosing subsystem. Failed to record error:", err)
	}
}

func (r *Runner) controlJack(jack string, values map[int]float64) error {
	if r.control != nil {
		return r.control(jack, values)
	}
	return r.dm.Jacks().Control(jack, values)
}

func (r *Runner) pause(d time.Duration) {
	if r.sleep != nil {
		r.sleep(d)
		return
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
	case <-r.stop:
		// Stopping waits for running doses. A long dose would outlast systemd's
		// stop timeout and be killed with the pump still on.
		log.Println("dosing subsystem: shutting down, ending dose early for", r.pump.Name)
	}
}

func (r *Runner) setPWM(value float64) error {
	return r.controlJack(r.pump.Jack, map[int]float64{r.pump.Pin: value})
}

func (r *Runner) rampPWM(speed float64, start int, end int, step int, stepDur time.Duration) error {
	for i := start; i != end; i += step {
		if err := r.setPWM(speed * float64(i) / _softStartSteps); err != nil {
			return err
		}
		r.pause(stepDur)
	}
	return nil
}

// PWMDose runs the pump at speed for duration seconds. If any step fails it
// still tries to set the output to 0, so a failed write never leaves a dosing
// pump running.
func (r *Runner) PWMDose(speed float64, duration float64) (err error) {
	defer func() {
		p := recover()
		if err == nil && p == nil {
			return
		}
		if p != nil {
			// cron.Recover logs the panic; the pump still has to stop first.
			defer panic(p)
		}
		for attempt := 0; attempt < 2; attempt++ {
			if offErr := r.setPWM(0); offErr == nil {
				return
			} else if attempt == 1 {
				log.Println("ERROR: dosing subsystem. Failed to stop pump after an error; check pump", r.pump.Name, "Error:", offErr)
			}
		}
	}()
	softStart := r.pump.Regiment.SoftStart
	if softStart > 0 {
		stepDur := time.Duration(softStart / _softStartSteps * float64(time.Second))
		if err := r.rampPWM(speed, 1, _softStartSteps+1, 1, stepDur); err != nil {
			return err
		}
	} else {
		if err := r.setPWM(speed); err != nil {
			return err
		}
	}
	r.pause(time.Duration(duration * float64(time.Second)))
	if softStart > 0 {
		stepDur := time.Duration(softStart / _softStartSteps * float64(time.Second))
		return r.rampPWM(speed, _softStartSteps-1, -1, -1, stepDur)
	}
	return r.setPWM(0)
}

func (r *Runner) switchOutlet(on bool) error {
	if r.outlet != nil {
		return r.outlet(r.pump.Outlet, on)
	}
	return r.dm.Outlets().Configure(r.pump.Outlet, on)
}

// RelayDose switches a relay pump on for duration seconds. Like PWMDose, if
// anything fails after the relay may have closed it still tries to open it,
// so a failed write never leaves a dosing pump running.
func (r *Runner) RelayDose(duration float64) (err error) {
	defer func() {
		p := recover()
		if err == nil && p == nil {
			return
		}
		if p != nil {
			defer panic(p)
		}
		for attempt := 0; attempt < 2; attempt++ {
			if offErr := r.switchOutlet(false); offErr == nil {
				return
			} else if attempt == 1 {
				log.Println("ERROR: dosing subsystem. Failed to stop pump after an error; check pump", r.pump.Name, "Error:", offErr)
			}
		}
	}()
	if err := r.switchOutlet(true); err != nil {
		return err
	}
	r.pause(time.Duration(duration * float64(time.Second)))
	return r.switchOutlet(false)
}
