package drivers

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

// tasmotaServer counts the commands it receives.
func tasmotaServer(t *testing.T) (*httptest.Server, *int32) {
	var hits int32
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"POWER":"ON"}`))
	}))
	t.Cleanup(s.Close)
	return s, &hits
}

func createDriver(t *testing.T, d *Drivers, d1 Driver) string {
	t.Helper()
	if err := d.Create(d1); err != nil {
		t.Fatal(err)
	}
	ds, err := d.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, d2 := range ds {
		if d2.Name == d1.Name {
			return d2.ID
		}
	}
	t.Fatal("driver not listed:", d1.Name)
	return ""
}

func writePin(t *testing.T, d *Drivers, id string) {
	t.Helper()
	out, err := d.DigitalOutputDriver(id)
	if err != nil {
		t.Fatal(err)
	}
	pin, err := out.DigitalOutputPin(0)
	if err != nil {
		t.Fatal(err)
	}
	if err := pin.Write(true); err != nil {
		t.Fatal(err)
	}
}

func tasmotaConfig(s *httptest.Server) []byte {
	return []byte(`{"address":"` + strings.TrimPrefix(s.URL, "http://") + `","output":"1"}`)
}

func TestUpdateRebuildsRunningDriver(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	oldServer, oldHits := tasmotaServer(t)
	newServer, newHits := tasmotaServer(t)

	id := createDriver(t, d, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(oldServer)})
	running := &closeFaultDriver{Driver: d.drivers[id]}
	d.drivers[id] = running

	if err := d.Update(id, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(newServer)}); err != nil {
		t.Fatal(err)
	}
	if running.calls != 1 {
		t.Errorf("old driver close calls = %d, want 1", running.calls)
	}
	writePin(t, d, id)
	if got := atomic.LoadInt32(newHits); got != 1 {
		t.Errorf("updated address got %d requests, want 1", got)
	}
	if got := atomic.LoadInt32(oldHits); got != 0 {
		t.Errorf("old address got %d requests after the update, want 0", got)
	}
}

func TestUpdateKeepsDriverWhenCloseFails(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	oldServer, oldHits := tasmotaServer(t)
	newServer, _ := tasmotaServer(t)

	oldConfig := tasmotaConfig(oldServer)
	id := createDriver(t, d, Driver{Name: "plug", Type: "tasmota-http", Config: oldConfig})
	fault := errors.New("output shutdown unconfirmed")
	running := &closeFaultDriver{Driver: d.drivers[id], err: fault}
	d.drivers[id] = running

	err := d.Update(id, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(newServer)})
	if !errors.Is(err, ErrDriverShutdown) || !errors.Is(err, fault) {
		t.Fatalf("expected a wrapped shutdown error, got %v", err)
	}
	if d.drivers[id] != running {
		t.Error("running driver was replaced although it did not close")
	}
	if got, _ := d.store.get(id); string(got.Config) != string(oldConfig) {
		t.Error("update was saved although the driver did not close:", string(got.Config))
	}
	// The wrapper hides the output pins: unwrap the retained driver to use it.
	d.drivers[id] = running.Driver
	writePin(t, d, id)
	if got := atomic.LoadInt32(oldHits); got != 1 {
		t.Errorf("old address got %d requests, want 1", got)
	}
}

// failingFactory builds drivers unless the "Fail" parameter is set.
type failingFactory struct {
	hal.DriverFactory
	built int
}

func (f *failingFactory) ValidateParameters(map[string]interface{}) (bool, map[string][]string) {
	return true, nil
}

func (f *failingFactory) NewDriver(p map[string]interface{}, r interface{}) (hal.Driver, error) {
	if p["Fail"] == true {
		return nil, errors.New("device not found")
	}
	f.built++
	return f.DriverFactory.NewDriver(map[string]interface{}{"Address": "192.168.1.4", "Output": "1"}, r)
}

func withFactory(t *testing.T, name string, f hal.DriverFactory) {
	t.Helper()
	prev, had := driversMap[name]
	driversMap[name] = f
	t.Cleanup(func() {
		if had {
			driversMap[name] = prev
		} else {
			delete(driversMap, name)
		}
	})
}

func TestUpdateRestoresDriverWhenRebuildFails(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	f := &failingFactory{DriverFactory: driversMap["tasmota-http"]}
	withFactory(t, "test-failing", f)

	id := createDriver(t, d, Driver{Name: "dev", Type: "test-failing", Config: []byte(`{}`)})
	running := &closeFaultDriver{Driver: d.drivers[id]}
	d.drivers[id] = running

	err := d.Update(id, Driver{Name: "dev", Type: "test-failing", Config: []byte(`{"fail":true}`)})
	if err == nil {
		t.Fatal("expected the rebuild error")
	}
	if running.calls != 1 {
		t.Errorf("old driver close calls = %d, want 1", running.calls)
	}
	restored, ok := d.drivers[id]
	if !ok || restored == running {
		t.Errorf("old driver was not rebuilt: running = %t", ok)
	}
	if f.built != 2 {
		t.Errorf("drivers built = %d, want 2 (create and restore)", f.built)
	}
	if got, _ := d.store.get(id); string(got.Config) != `{}` {
		t.Error("failed update was saved:", string(got.Config))
	}
}

func TestUpdateStartsDriverThatFailedToLoad(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	server, hits := tasmotaServer(t)

	id := createDriver(t, d, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(server)})
	// As if the driver had failed to load at boot.
	d.Lock()
	delete(d.drivers, id)
	d.Unlock()
	if _, err := d.DigitalOutputDriver(id); err == nil {
		t.Fatal("expected the driver to be unavailable")
	}

	if err := d.Update(id, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(server)}); err != nil {
		t.Fatal(err)
	}
	writePin(t, d, id)
	if got := atomic.LoadInt32(hits); got != 1 {
		t.Errorf("driver got %d requests, want 1", got)
	}
}

func TestUpdateKeepsDriverWhenOnlyNameChanges(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	server, _ := tasmotaServer(t)
	reloads := 0
	d.OnReload = func(string) { reloads++ }

	id := createDriver(t, d, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(server)})
	running := &closeFaultDriver{Driver: d.drivers[id]}
	d.drivers[id] = running

	// The stored driver holds its parameters as JSON numbers; the UI sends
	// only the config. Both must count as the same parameters.
	if err := d.Update(id, Driver{Name: "return pump", Type: "tasmota-http", Config: tasmotaConfig(server)}); err != nil {
		t.Fatal(err)
	}
	if running.calls != 0 {
		t.Errorf("driver was closed %d times for a name change, want 0", running.calls)
	}
	if d.drivers[id] != running {
		t.Error("driver was rebuilt for a name change")
	}
	if reloads != 0 {
		t.Errorf("OnReload ran %d times for a name change, want 0", reloads)
	}
	if got, _ := d.store.get(id); got.Name != "return pump" {
		t.Errorf("saved name = %q, want %q", got.Name, "return pump")
	}
}

func TestUpdateKeepsNumericParametersAsSame(t *testing.T) {
	a := Driver{Parameters: map[string]interface{}{"Address": float64(64), "Frequency": float64(1000)}}
	b := Driver{Config: []byte(`{"address":64,"frequency":1000}`)}
	if !sameParameters(a, b) {
		t.Error("stored and parsed parameters with the same values differ")
	}
	c := Driver{Config: []byte(`{"address":64,"frequency":1500}`)}
	if sameParameters(a, c) {
		t.Error("a new frequency counted as the same parameters")
	}
}

func TestUpdateRunsOnReloadAfterRebuild(t *testing.T) {
	d, store := newDrivers(t)
	defer store.Close()
	oldServer, _ := tasmotaServer(t)
	newServer, _ := tasmotaServer(t)
	var reloaded []string
	d.OnReload = func(id string) {
		// The new driver must already be in place when OnReload runs.
		if _, err := d.DigitalOutputDriver(id); err != nil {
			t.Error("OnReload ran before the new driver was registered:", err)
		}
		reloaded = append(reloaded, id)
	}

	id := createDriver(t, d, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(oldServer)})
	if err := d.Update(id, Driver{Name: "plug", Type: "tasmota-http", Config: tasmotaConfig(newServer)}); err != nil {
		t.Fatal(err)
	}
	if len(reloaded) != 1 || reloaded[0] != id {
		t.Errorf("OnReload calls = %v, want [%s]", reloaded, id)
	}

	// A failed rebuild keeps the old driver: nothing to apply again.
	f := &failingFactory{DriverFactory: driversMap["tasmota-http"]}
	withFactory(t, "test-failing", f)
	failing := createDriver(t, d, Driver{Name: "dev", Type: "test-failing", Config: []byte(`{}`)})
	reloaded = nil
	if err := d.Update(failing, Driver{Name: "dev", Type: "test-failing", Config: []byte(`{"fail":true}`)}); err == nil {
		t.Fatal("expected the rebuild error")
	}
	if len(reloaded) != 0 {
		t.Errorf("OnReload ran after a failed rebuild: %v", reloaded)
	}
}
