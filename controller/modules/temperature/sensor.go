package temperature

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/reef-pi/reef-pi/controller/utils"
	"github.com/reef-pi/reef-pi/rpi/w1"
)

// sensorID matches a 1-Wire temperature sensor ID (family 28 or 10). It
// allows no path separator or dot, so the ID can only name a directory
// directly under the 1-Wire devices directory.
var sensorID = regexp.MustCompile(`^(28|10)-[0-9A-Za-z_-]+$`)

func (c *Controller) Read(tc *TC) (float64, error) {
	if c.devMode {
		return c.readDevTemperature(tc, time.Now()), nil
	}

	if tc.AnalogInput != "" {
		log.Println("Reading temperature from analog input:", tc.AnalogInput)
		v, err := c.ais.Read(tc.AnalogInput)
		if err != nil {
			return -1, err
		}
		if tc.Fahrenheit {
			v = ((v * 9.0) / 5.0) + 32.0
		}
		return utils.RoundToTwoDecimal(v), nil
	}

	if !sensorID.MatchString(tc.Sensor) {
		return -1, fmt.Errorf("invalid 1-Wire sensor ID")
	}
	sensor := tc.Sensor
	log.Println("Reading temperature from device:", sensor)
	// Prefer the temperature attribute (kernel 5.9+): it reports CRC errors
	// directly and shares bulk conversions across sensors on the same bus.
	if v, err := w1.Default.Temperature(sensor); !errors.Is(err, w1.ErrNoTemperatureFile) {
		if err != nil {
			return -1, err
		}
		return tc.convert(v), nil
	}
	return tc.readProbeFile(filepath.Join(w1.DevicesDir, sensor, "w1_slave"))
}

// convert applies the controller's unit and rounding to a Celsius reading.
func (tc *TC) convert(celsius float64) float64 {
	if tc.Fahrenheit {
		celsius = ((celsius * 9.0) / 5.0) + 32.0
	}
	return utils.RoundToTwoDecimal(celsius)
}

func (tc *TC) readProbeFile(path string) (float64, error) {
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		fi, err := os.Open(path)
		if err != nil {
			return -1, err
		}
		v, err := tc.readTemperature(fi)
		fi.Close()
		if err == nil {
			return v, nil
		}
		lastErr = err
	}
	return -1, lastErr
}

func (t *TC) readTemperature(fi io.Reader) (float64, error) {
	reader := bufio.NewReader(fi)
	l1, _, err := reader.ReadLine()
	if err != nil {
		return -1, err
	}
	if !strings.HasSuffix(string(l1), "YES") {
		return -1, fmt.Errorf("First line of device file does not ends with YES")
	}
	l2, _, err := reader.ReadLine()
	if err != nil {
		return -1, err
	}
	vals := strings.Split(string(l2), "=")
	if len(vals) < 2 {
		return -1, fmt.Errorf("Second line of device file does not have '=' separated temperature value")
	}
	v, err := strconv.Atoi(vals[1])
	if err != nil {
		return -1, err
	}
	if v == 85000 {
		return -1, fmt.Errorf("sensor returned the 85°C power-on value, conversion did not run")
	}
	temp := float64(v) / 1000.0

	if temp < -55 || temp > 125 {
		return -1, fmt.Errorf("temperature reading out of range: -55 < %v < 125", temp)
	}
	return t.convert(temp), nil
}
