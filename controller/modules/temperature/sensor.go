package temperature

import (
	"bufio"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/reef-pi/reef-pi/controller/utils"
)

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

	sensor := filepath.Base(tc.Sensor)
	if sensor != tc.Sensor || !(strings.HasPrefix(sensor, "28-") || strings.HasPrefix(sensor, "10-")) {
		return -1, fmt.Errorf("invalid 1-Wire sensor ID")
	}
	log.Println("Reading temperature from device:", sensor)
	return tc.readProbeFile(filepath.Join("/sys/bus/w1/devices", sensor, "w1_slave"))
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
	temp := float64(v) / 1000.0

	if temp < -55 || temp > 125 {
		return -1, fmt.Errorf("temperature reading out of range: -55 < %v < 125", temp)
	}

	if t.Fahrenheit {
		temp = ((temp * 9.0) / 5.0) + 32.0
	}
	return utils.RoundToTwoDecimal(temp), nil
}
