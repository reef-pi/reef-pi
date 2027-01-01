package drivers

import (
	"path/filepath"
	"testing"

	"github.com/reef-pi/reef-pi/controller/storage"
)

// Tasmota drivers saved by reef-pi 6.0 hold only an address. Output is now
// required, so they load only once storage migration 5 has written it.
func TestLoadsTasmotaDriversSavedByReefPi6(t *testing.T) {
	path := filepath.Join(t.TempDir(), "reef-pi.db")
	s, err := storage.NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateBucket(storage.DriverBucket); err != nil {
		t.Fatal(err)
	}
	// Real data from a 6.0 install. No schema version: written before it existed.
	for id, v := range map[string]string{
		"10": `{"id":"10","name":"co2","type":"tasmota-http","config":{"address":"192.168.1.103"},"parameters":{"Address":"192.168.1.103"}}`,
		"3":  `{"id":"3","name":"heater","type":"tasmota-http","config":{"domain or address":"192.168.1.47","address":"192.168.69.125"},"parameters":null}`,
		"6":  `{"id":"6","name":"fan","type":"tasmota-http","config":{"address":"192.168.1.218"},"parameters":null}`,
	} {
		if err := s.RawUpdate(storage.DriverBucket, id, []byte(v)); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}

	store, err := storage.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	d := TestDrivers(store)
	for _, id := range []string{"10", "3", "6"} {
		out, err := d.DigitalOutputDriver(id)
		if err != nil {
			t.Errorf("driver %s did not load: %v", id, err)
			continue
		}
		if pins := out.DigitalOutputPins(); len(pins) != 1 {
			t.Errorf("driver %s: expected the single output reef-pi 6 drove, got %d", id, len(pins))
		}
	}
}
