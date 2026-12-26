package temperature

import (
	"fmt"
	"log"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

func (c *Controller) recordReading(tc *TC, reading float64) float64 {
	c.Lock()
	defer c.Unlock()
	if calibrator, ok := c.calibrators[tc.Sensor]; ok {
		reading = calibrator.Calibrate(reading)
	}
	tc.currentValue = reading
	return reading
}

func (c *Controller) Check(tc *TC) (float64, error) {
	if !tc.Enable {
		return 0, nil
	}

	reading, err := c.Read(tc)
	if err != nil {
		log.Println("ERROR: temperature subsystem. Failed to read  sensor. Error:", err)
		// Fail-safe first: the alert below can block on a slow mail server.
		// Off covers the heater and the cooler, as equipment or as macros.
		if tc.FailSafe && tc.Control && tc.h != nil {
			if oErr := tc.h.Off(); oErr != nil {
				log.Println("ERROR: temperature subsystem: failsafe: failed to turn off heater and cooler:", oErr)
			} else {
				log.Println("temperature subsystem: failsafe: turned off heater and cooler due to sensor read failure:", tc.Name)
			}
		}
		c.c.LogError("tc-"+tc.ID, "temperature subsystem. Failed to read  sensor "+tc.Name+". Error:"+err.Error())
		subject := fmt.Sprintf("Temperature sensor '%s' failed", tc.Name)
		c.c.Telemetry().Alert(subject, "Error:"+err.Error())
		return reading, err
	}

	reading = c.recordReading(tc, reading)
	log.Println("temperature subsystem:  sensor", tc.Name, "value:", reading)
	c.c.Telemetry().EmitMetric(tc.Name, "reading", reading)
	now := time.Now()
	u := controller.Observation{
		Time: telemetry.TeleTime(now), TimeMS: now.UnixMilli(),
		Value: reading,
	}
	if tc.Control {
		if err := tc.h.Sync(&u); err != nil {
			log.Println("temperature subsystem: ERROR: Failed to execute:", err)
			c.c.LogError("tc-"+tc.ID, "Failed to execute temperature control logic for:"+tc.Name+". Error:"+err.Error())
		}
	}
	c.NotifyIfNeeded(tc, reading)
	c.statsMgr.Update(tc.ID, u)
	resp, err := c.statsMgr.Get(tc.ID)
	if err != nil {
		log.Println("ERROR: temperature-subsystem. Failed to get usage statistics for sensor:", tc.Name, "Error:", err)
		return reading, err
	}
	if len(resp.Historical) < 1 {
		return reading, nil
	}
	m := resp.Historical[len(resp.Historical)-1]
	u, ok := m.(controller.Observation)
	if !ok {
		log.Println("ERROR: temperature-subsystem: failed to convert generic metric to temperature controller usage")
		return reading, nil
	}
	if tc.Heater != "" {
		c.c.Telemetry().EmitMetric(tc.Name, "heater", float64(u.Upper))
	}
	if tc.Cooler != "" {
		c.c.Telemetry().EmitMetric(tc.Name, "cooler", float64(u.Downer))
	}
	return reading, nil
}

func (c *Controller) NotifyIfNeeded(tc *TC, reading float64) {
	if !tc.Notify.Enable {
		return
	}
	format := "Current value (%v) is out of acceptable range ( %v - %v )"
	body := fmt.Sprintf(format, reading, tc.Notify.Min, tc.Notify.Max)
	if reading >= tc.Notify.Max {
		subject := fmt.Sprintf("temperature sensor '%s' is above acceptable range", tc.Name)
		c.c.Telemetry().Alert(subject, body)
		return
	}
	if reading <= tc.Notify.Min {
		subject := fmt.Sprintf("temperature sensor '%s' is below acceptable range", tc.Name)
		c.c.Telemetry().Alert(subject, "Tank is running cold. "+body)
		return
	}
}
