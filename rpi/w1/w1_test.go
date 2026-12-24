package w1

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fakeBus lays out sysfs the way the kernel does: devices live under the
// bus master, and the devices directory holds symlinks to them.
type fakeBus struct {
	t       *testing.T
	root    string
	master  string
	devices string
}

func newFakeBus(t *testing.T, bulk bool, sensors map[string]string) *fakeBus {
	t.Helper()
	base := t.TempDir()
	b := &fakeBus{t: t, master: filepath.Join(base, "devices", "w1_bus_master1"), devices: filepath.Join(base, "bus", "w1", "devices")}
	for _, d := range []string{b.master, b.devices} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if bulk {
		b.write(filepath.Join(b.master, "therm_bulk_read"), "0\n")
	}
	for id, value := range sensors {
		dir := filepath.Join(b.master, id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if value != "" {
			b.write(filepath.Join(dir, "temperature"), value)
		}
		if err := os.Symlink(dir, filepath.Join(b.devices, id)); err != nil {
			t.Fatal(err)
		}
	}
	b.root = b.devices
	return b
}

func (b *fakeBus) write(path, value string) {
	b.t.Helper()
	if err := os.WriteFile(path, []byte(value), 0o644); err != nil {
		b.t.Fatal(err)
	}
}

func (b *fakeBus) bulkContent() string {
	data, err := os.ReadFile(filepath.Join(b.master, "therm_bulk_read"))
	if err != nil {
		b.t.Fatal(err)
	}
	return strings.TrimSpace(string(data))
}

func TestTemperatureReadsMillidegrees(t *testing.T) {
	b := newFakeBus(t, false, map[string]string{"28-00000000000a": "23375\n", "28-0000000000ff": "-1000\n"})
	r := New(b.root)
	v, err := r.Temperature("28-00000000000a")
	if err != nil || v != 23.375 {
		t.Fatalf("got %v, %v", v, err)
	}
	if v, err := r.Temperature("28-0000000000ff"); err != nil || v != -1 {
		t.Fatalf("negative reading: %v, %v", v, err)
	}
}

func TestTemperatureRejectsBadReadings(t *testing.T) {
	for _, value := range []string{"85000\n", "126000\n", "-56000\n", "warm\n", "\n"} {
		b := newFakeBus(t, false, map[string]string{"28-00000000000a": value})
		if v, err := New(b.root).Temperature("28-00000000000a"); err == nil {
			t.Errorf("%q returned %v without an error", value, v)
		}
	}
	b := newFakeBus(t, false, map[string]string{"28-00000000000a": "85000\n"})
	if _, err := New(b.root).Temperature("28-00000000000a"); !errors.Is(err, ErrPowerOnReset) {
		t.Errorf("expected ErrPowerOnReset, got %v", err)
	}
}

func TestTemperatureWithoutAttributeAsksForFallback(t *testing.T) {
	b := newFakeBus(t, false, map[string]string{"28-000000000001": ""})
	r := New(b.root)
	if r.HasTemperatureFile("28-000000000001") {
		t.Fatal("expected no temperature attribute")
	}
	if _, err := r.Temperature("28-000000000001"); !errors.Is(err, ErrNoTemperatureFile) {
		t.Fatalf("expected ErrNoTemperatureFile, got %v", err)
	}
}

func TestBulkConversionIsSharedAcrossSensors(t *testing.T) {
	b := newFakeBus(t, true, map[string]string{"28-00000000000a": "21000", "28-00000000000b": "22000"})
	r := New(b.root)
	now := time.Unix(1000, 0)
	r.now = func() time.Time { return now }

	if _, err := r.Temperature("28-00000000000a"); err != nil {
		t.Fatal(err)
	}
	if got := b.bulkContent(); got != "trigger" {
		t.Fatalf("expected a bulk trigger, therm_bulk_read holds %q", got)
	}
	b.write(filepath.Join(b.master, "therm_bulk_read"), "1\n")

	now = now.Add(500 * time.Millisecond)
	if _, err := r.Temperature("28-00000000000b"); err != nil {
		t.Fatal(err)
	}
	if got := b.bulkContent(); got != "1" {
		t.Fatalf("second sensor in the window should reuse the conversion, got %q", got)
	}

	// Reading a sensor again starts a fresh conversion.
	if _, err := r.Temperature("28-00000000000a"); err != nil {
		t.Fatal(err)
	}
	if got := b.bulkContent(); got != "trigger" {
		t.Fatalf("a repeat read should trigger again, got %q", got)
	}
}

func TestBulkConversionExpires(t *testing.T) {
	b := newFakeBus(t, true, map[string]string{"28-00000000000a": "21000", "28-00000000000b": "22000"})
	r := New(b.root)
	now := time.Unix(1000, 0)
	r.now = func() time.Time { return now }
	if _, err := r.Temperature("28-00000000000a"); err != nil {
		t.Fatal(err)
	}
	b.write(filepath.Join(b.master, "therm_bulk_read"), "0\n")
	now = now.Add(bulkWindow + time.Second)
	if _, err := r.Temperature("28-00000000000b"); err != nil {
		t.Fatal(err)
	}
	if got := b.bulkContent(); got != "trigger" {
		t.Fatalf("a read after the window should trigger a new conversion, got %q", got)
	}
}

func TestBulkWaitsForConversion(t *testing.T) {
	b := newFakeBus(t, true, map[string]string{"28-00000000000a": "21000", "28-00000000000b": "22000"})
	r := New(b.root)
	sleeps := 0
	r.sleep = func(time.Duration) {
		sleeps++
		if sleeps == 3 {
			b.write(filepath.Join(b.master, "therm_bulk_read"), "1\n")
		}
	}
	// Simulate the kernel reporting a conversion in progress after trigger.
	r.now = time.Now
	orig := filepath.Join(b.master, "therm_bulk_read")
	b.write(orig, "-1\n")
	r.bulk[b.master] = &bulkState{at: time.Now(), read: map[string]bool{"28-00000000000a": true}}
	if _, err := r.Temperature("28-00000000000b"); err != nil {
		t.Fatal(err)
	}
	if sleeps != 3 {
		t.Fatalf("expected to poll until ready, slept %d times", sleeps)
	}
}

func TestSingleSensorSkipsBulk(t *testing.T) {
	b := newFakeBus(t, true, map[string]string{"28-00000000000a": "21000"})
	if _, err := New(b.root).Temperature("28-00000000000a"); err != nil {
		t.Fatal(err)
	}
	if got := b.bulkContent(); got != "0" {
		t.Fatalf("one sensor should not trigger a bulk conversion, got %q", got)
	}
}

func TestRejectsInvalidDeviceIDs(t *testing.T) {
	b := newFakeBus(t, false, map[string]string{"28-00000000000a": "21000"})
	r := New(b.root)
	for _, id := range []string{"", ".", "..", "../28-00000000000a", "28-00000000000a/../x", "28-a", "w1_bus_master1"} {
		if _, err := r.Temperature(id); !errors.Is(err, ErrInvalidDevice) {
			t.Errorf("%q: expected ErrInvalidDevice, got %v", id, err)
		}
		if r.HasTemperatureFile(id) {
			t.Errorf("%q: should not report a temperature file", id)
		}
	}
	if !ValidDevice("28-0316A2B8C1FF") || !ValidDevice("10-000802b3c4d5") {
		t.Error("real device IDs should be valid")
	}
}
