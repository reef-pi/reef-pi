package lighting

import (
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
)

// Updating a driver rebuilds it with every output off. A running light on its
// jacks must set its channels again at once, not at the next tick.
func TestDriverReloadRestartsLights(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	drvrs := con.DM().Drivers()
	pca := drivers.Driver{Name: "pca", Type: "pca9685", Config: []byte(`{"address":64,"frequency":1000}`)}
	if err := drvrs.Create(pca); err != nil {
		t.Fatal(err)
	}
	jacks := con.DM().Jacks()
	if err := jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "J1", Pins: []int{0}, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "J2", Pins: []int{0}, Driver: "rpi"}); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "J3", Pins: []int{1}, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	// An hour-long tick: a light that writes again did so because it restarted.
	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	for _, l := range []Light{
		{Name: "Display", Jack: "1", Enable: true, Channels: map[int]*Channel{0: {Name: "white", Manual: true, Value: 40}}},
		{Name: "Refugium", Jack: "2", Enable: true, Channels: map[int]*Channel{0: {Name: "red", Manual: true, Value: 20}}},
		{Name: "Spare", Jack: "3", Channels: map[int]*Channel{0: {Name: "blue", Manual: true}}},
	} {
		if err := c.Create(l); err != nil {
			t.Fatal(err)
		}
	}
	c.Lock()
	before := map[string]lightWorker{}
	for id, w := range c.workers {
		before[id] = w
	}
	c.Unlock()
	if len(before) != 2 {
		t.Fatalf("running lights = %d, want 2", len(before))
	}

	pca.Config = []byte(`{"address":64,"frequency":1500}`)
	if err := drvrs.Update("1", pca); err != nil {
		t.Fatal(err)
	}
	c.Lock()
	defer c.Unlock()
	if w, ok := c.workers["1"]; !ok || w == before["1"] {
		t.Error("light on the reloaded driver was not restarted")
	}
	if w := c.workers["2"]; w != before["2"] {
		t.Error("light on another driver was restarted")
	}
	if _, ok := c.workers["3"]; ok {
		t.Error("a disabled light was started")
	}
}
