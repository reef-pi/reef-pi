// Package w1 reads 1-Wire temperature sensors (DS18B20 and relatives)
// through the kernel w1_therm driver's sysfs attributes.
//
// Kernels since 5.9 expose a per-device "temperature" file that returns the
// reading in millidegrees Celsius, or fails with EIO on a CRC error, and a
// "therm_bulk_read" file on the bus master that starts a conversion on every
// sensor at once. Reading several sensors with a bulk conversion takes one
// conversion time (about 750 ms at 12-bit) instead of one per sensor.
package w1

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// DevicesDir is where the kernel lists 1-Wire devices.
const DevicesDir = "/sys/bus/w1/devices"

const (
	// powerOnReset is the scratchpad value a DS18B20 holds before its first
	// conversion; reading it means the conversion did not run.
	powerOnReset = 85000
	minMilliC    = -55000
	maxMilliC    = 125000

	attempts = 3
	// bulkWindow is how long one bulk conversion serves reads of the other
	// sensors on the same bus. Reads outside it start a new conversion, so
	// no reading is older than this.
	bulkWindow  = 2 * time.Second
	pollEvery   = 50 * time.Millisecond
	pollTimeout = 1500 * time.Millisecond
)

// validID matches the kernel's 1-Wire slave names: a two-digit family code,
// a dash and a 12-digit serial, all hex ("28-0316a2b8c1ff").
var validID = regexp.MustCompile(`^[0-9a-fA-F]{2}-[0-9a-fA-F]{12}$`)

// ValidDevice reports whether id is a well-formed 1-Wire device name. Device
// names come from user configuration and are joined into sysfs paths, so
// anything else, such as a path with separators or "..", is rejected.
func ValidDevice(id string) bool {
	return validID.MatchString(id)
}

var (
	// ErrInvalidDevice means the device name is not a 1-Wire slave name.
	ErrInvalidDevice = errors.New("w1: invalid 1-Wire device ID")
	// ErrNoTemperatureFile means the kernel predates the temperature
	// attribute; callers should fall back to parsing w1_slave.
	ErrNoTemperatureFile = errors.New("w1: device has no temperature attribute")
	// ErrPowerOnReset means the sensor returned its 85 °C power-on value.
	ErrPowerOnReset = errors.New("w1: sensor returned the 85 °C power-on value, conversion did not run")
)

// thermFamilies are the w1_therm family codes (DS18S20, DS18B20, DS1822,
// DS28EA00, MAX31850).
var thermFamilies = []string{"10-", "22-", "28-", "3b-", "42-"}

// Reader reads temperatures and coordinates bulk conversions per bus.
type Reader struct {
	root  string
	now   func() time.Time
	sleep func(time.Duration)

	mu   sync.Mutex
	bulk map[string]*bulkState
}

type bulkState struct {
	at   time.Time
	read map[string]bool
}

// Default reads from DevicesDir.
var Default = New(DevicesDir)

// New returns a Reader for the devices listed under root.
func New(root string) *Reader {
	return &Reader{root: root, now: time.Now, sleep: time.Sleep, bulk: make(map[string]*bulkState)}
}

// HasTemperatureFile reports whether device exposes the temperature attribute.
func (r *Reader) HasTemperatureFile(device string) bool {
	if !ValidDevice(device) {
		return false
	}
	_, err := os.Stat(filepath.Join(r.root, device, "temperature"))
	return err == nil
}

// Temperature returns the reading of device in degrees Celsius. CRC errors
// and the 85 °C power-on value are retried, then reported as errors.
func (r *Reader) Temperature(device string) (float64, error) {
	if !ValidDevice(device) {
		return 0, ErrInvalidDevice
	}
	if !r.HasTemperatureFile(device) {
		return 0, ErrNoTemperatureFile
	}
	var lastErr error
	for i := 0; i < attempts; i++ {
		r.prepareBulk(device)
		v, err := r.readOnce(device)
		if err == nil {
			return v, nil
		}
		lastErr = err
	}
	return 0, lastErr
}

func (r *Reader) readOnce(device string) (float64, error) {
	data, err := os.ReadFile(filepath.Join(r.root, device, "temperature"))
	if err != nil {
		return 0, fmt.Errorf("w1: reading %s: %w", device, err)
	}
	v, err := strconv.Atoi(strings.TrimSpace(string(data)))
	if err != nil {
		return 0, fmt.Errorf("w1: %s returned %q: %w", device, strings.TrimSpace(string(data)), err)
	}
	if v == powerOnReset {
		return 0, ErrPowerOnReset
	}
	if v < minMilliC || v > maxMilliC {
		return 0, fmt.Errorf("w1: %s reading %d m°C is outside the sensor range", device, v)
	}
	return float64(v) / 1000.0, nil
}

// prepareBulk starts or reuses a bulk conversion on device's bus. It is best
// effort: on any problem the read below falls back to a single conversion,
// which the kernel starts by itself.
func (r *Reader) prepareBulk(device string) {
	master, ok := r.master(device)
	if !ok {
		return
	}
	bulkFile := filepath.Join(master, "therm_bulk_read")
	if _, err := os.Stat(bulkFile); err != nil {
		return
	}
	if countTherm(master) < 2 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	now := r.now()
	st := r.bulk[master]
	if st == nil || now.Sub(st.at) > bulkWindow || st.read[device] {
		if err := os.WriteFile(bulkFile, []byte("trigger\n"), 0o200); err != nil {
			delete(r.bulk, master)
			return
		}
		st = &bulkState{at: now, read: make(map[string]bool)}
		r.bulk[master] = st
	}
	st.read[device] = true
	r.waitBulk(bulkFile)
}

// waitBulk polls until the kernel no longer reports a conversion in progress
// (-1). 0 or 1 mean the results are ready.
func (r *Reader) waitBulk(bulkFile string) {
	for waited := time.Duration(0); waited < pollTimeout; waited += pollEvery {
		data, err := os.ReadFile(bulkFile)
		if err != nil || strings.TrimSpace(string(data)) != "-1" {
			return
		}
		r.sleep(pollEvery)
	}
}

// master resolves the bus master directory that holds device.
func (r *Reader) master(device string) (string, bool) {
	p, err := filepath.EvalSymlinks(filepath.Join(r.root, device))
	if err != nil {
		return "", false
	}
	return filepath.Dir(p), true
}

func countTherm(master string) int {
	entries, err := os.ReadDir(master)
	if err != nil {
		return 0
	}
	n := 0
	for _, e := range entries {
		for _, f := range thermFamilies {
			if strings.HasPrefix(e.Name(), f) {
				n++
				break
			}
		}
	}
	return n
}
