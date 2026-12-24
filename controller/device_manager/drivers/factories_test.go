package drivers

import (
	"testing"

	"github.com/reef-pi/reef-pi/controller/settings"

	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestFactory(t *testing.T) {
	store, err := storage.TestDB()
	defer store.Close()

	if err != nil {
		t.Fatal(err)
	}
	mgr := TestDrivers(store)
	providers := []string{
		"rpi",
		"pca9685",
		"ph-board",
		"pico-board",
		"ph-ezo",
		"hs103",
		"hs110",
		"hs300",
		"tasmota-http",
		"flow-meter",
	}
	for _, p := range providers {
		_, err := AbstractFactory(p)
		if err != nil {
			t.Error(err)
		}
	}
	d := Driver{
		Name:   "foo",
		Type:   "ph-board",
		Config: []byte(`{"address":64}`),
	}
	if err := mgr.Create(d); err != nil {
		t.Error(err)
	}

	d.Config = nil
	d.Parameters = map[string]interface{}{
		"Address": 64,
	}
	if _, err := AbstractFactory("foo"); err == nil {
		t.Error("Expected error")
	}

	if err := mgr.Create(d); err != nil {
		t.Error(err)
	}
	if _, err := mgr.Get("1"); err != nil {
		t.Error(err)
	}

	if _, err := mgr.AnalogInputDriver("1"); err != nil {
		t.Error(err)
	}
}

func TestBuiltInDriverUsesControllerMode(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := settings.DefaultSettings
	s.Capabilities.DevMode = false
	s.RPI_PWMFreq = 123
	live, err := NewDrivers(s, nil, store, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Exercise registration on non-ARM builders without touching hardware.
	if !live.isRaspberryPi {
		if err := live.loadRpi(); err != nil {
			t.Fatal(err)
		}
	}
	simulated := TestDrivers(store)
	for _, test := range []struct {
		mgr *Drivers
		dev bool
		hz  int
	}{{live, false, 123}, {simulated, true, settings.DefaultSettings.RPI_PWMFreq}} {
		list, err := test.mgr.ListAll()
		if err != nil {
			t.Fatal(err)
		}
		if len(list) != 1 || list[0].ID != "rpi" {
			t.Fatalf("missing built-in driver: %v", list)
		}
		d := list[0]
		for _, params := range []map[string]interface{}{d.Parameters, parseParams(d.Config)} {
			if params["Dev Mode"] != test.dev || params["Frequency"] != test.hz {
				t.Errorf("expected dev=%v frequency=%d, got %v", test.dev, test.hz, params)
			}
		}
	}
}

// The UI sends driver config as JSON with string values, and parseParams
// title-cases the keys, so the flow meter's parameter names must survive that.
func TestFlowMeterFromUIConfig(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	mgr := TestDrivers(store)
	d := Driver{
		Name:   "return flow",
		Type:   "flow-meter",
		Config: []byte(`{"GPIO Pins":"17,27","Calibration Factor":"7.5,4.5","Window Seconds":"5","Pull Up":false,"Dev Mode":true}`),
	}
	if err := mgr.Create(d); err != nil {
		t.Fatal(err)
	}
	all, err := mgr.List()
	if err != nil {
		t.Fatal(err)
	}
	var id string
	for _, drv := range all {
		if drv.Type == "flow-meter" {
			id = drv.ID
		}
	}
	ad, err := mgr.AnalogInputDriver(id)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(ad.AnalogInputPins()); n != 2 {
		t.Fatalf("expected 2 flow meters, got %d", n)
	}
}
