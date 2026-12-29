package lighting

import (
	"errors"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/hal"
)

func TestLightingController(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal("Failed to create test controller. Error:", err)
	}

	defer func(store storage.Store) {
		err := store.Close()
		if err != nil {
			t.Fatal("Failed to close store. Error:", err)
		}
	}(con.Store())

	if err = con.DM().Outlets().Setup(); err != nil {
		t.Fatal("Failed to setup outlets. Error:", err)
	}

	config := Config{
		Interval: time.Second,
	}

	c, err := New(config, con)
	if err != nil {
		t.Fatal("Failed to create lighting controller. Error:", err)
	}

	if err = c.Setup(); err != nil {
		t.Fatal("Failed to setup lighting controller. Error:", err)
	}

	c.Start()
	c.Stop()
}

func TestLightingInUseAndGetEntity(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()

	if err := con.DM().Outlets().Setup(); err != nil {
		t.Fatal(err)
	}
	c, err := New(Config{Interval: time.Second}, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}

	// InUse for jack type — no lights yet, should return empty
	deps, err := c.InUse(storage.JackBucket, "j1")
	if err != nil {
		t.Error("InUse(jacks) should not error:", err)
	}
	_ = deps

	// InUse for unknown type — should error
	if _, err := c.InUse("unknown", "x"); err == nil {
		t.Error("Expected error for unknown dep type")
	}

	// GetEntity — not supported
	if _, err := c.GetEntity("1"); err == nil {
		t.Error("GetEntity should return error (not supported)")
	}
}

func TestLightingUsageRollupBefore(t *testing.T) {
	u1 := Usage{
		Channels: newLevels(map[string]float64{"ch1": 50.0}),
		Time:     telemetry.TeleTime(time.Now().Add(-2 * time.Hour)),
	}
	u2 := Usage{
		Channels: newLevels(map[string]float64{"ch1": 75.0}),
		Time:     telemetry.TeleTime(time.Now()),
	}

	if !u1.Before(u2) {
		t.Error("Expected u1 to be Before u2 (older timestamp)")
	}
	if u2.Before(u1) {
		t.Error("Expected u2.Before(u1) to be false")
	}
}

func TestLightingUsageHistoryIsHourly(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	if err := con.Store().CreateBucket(UsageBucket); err != nil {
		t.Fatal(err)
	}
	stats := con.Telemetry().NewStatsManager(UsageBucket)

	start := time.Date(2026, time.January, 1, 10, 0, 0, 0, time.UTC)
	for i := 0; i < 3*120; i++ { // three hours of samples, one every 30 seconds
		stats.Update("1", Usage{
			Channels: newLevels(map[string]float64{"ch1": float64(i)}),
			Time:     telemetry.TeleTime(start.Add(time.Duration(i) * 30 * time.Second)),
		})
	}
	resp, err := stats.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	if len(resp.Current) != 360 {
		t.Error("Expected 360 current samples. Found:", len(resp.Current))
	}
	if len(resp.Historical) != 3 {
		t.Fatal("Expected one historical entry per hour. Found:", len(resp.Historical))
	}
	for i, want := range []float64{119, 239, 359} {
		if got := resp.Historical[i].(Usage).Channels.toMap()["ch1"]; got != want {
			t.Errorf("Hour %d: expected the latest sample %v. Found: %v", i, want, got)
		}
	}
}

func TestLightingUsageAndDisable(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()

	driver := drivers.Driver{
		Name:   "lighting",
		Type:   "pca9685",
		Config: []byte(`{"address":64, "frequency":1000}`),
	}
	if err := con.DM().Drivers().Create(driver); err != nil {
		t.Fatal(err)
	}
	jacks := con.DM().Jacks()
	if err := jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "J1", Pins: []int{3}, Driver: "1"}); err != nil {
		t.Fatal(err)
	}

	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.Create(Light{
		Name:   "Refugium",
		Jack:   "1",
		Enable: true,
		Channels: map[int]*Channel{
			3: {Name: "white", Manual: true, Value: 42},
		},
	}); err != nil {
		t.Fatal(err)
	}
	c.Stop()

	if _, err := c.Usage("1"); err != nil {
		t.Fatal(err)
	}

	restarted, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	restarted.Start()
	restarted.Stop()
	usage, err := restarted.Usage("1")
	if err != nil {
		t.Fatal(err)
	}
	if len(usage.Current) != 2 {
		t.Error("Expected the samples from before and after the restart. Found:", len(usage.Current))
	}
	if err := c.On("1", false); err != nil {
		t.Fatal(err)
	}
	l, err := c.Get("1")
	if err != nil {
		t.Fatal(err)
	}
	if l.Enable {
		t.Fatal("expected light to be disabled")
	}
}

func TestLightDisableAndDeleteClearPWM(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Stop()
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.jacks.Create(connectors.Jack{Name: "PWM", Driver: "rpi", Pins: []int{0}}); err != nil {
		t.Fatal(err)
	}
	driver, err := con.DM().Drivers().PWMDriver("rpi")
	if err != nil {
		t.Fatal(err)
	}
	pin, err := driver.PWMChannel(0)
	if err != nil {
		t.Fatal(err)
	}
	l := Light{Name: "PWM test", Jack: "1", Enable: true, Channels: map[int]*Channel{0: {Manual: true, Value: 100}}}
	if err := c.Create(l); err != nil {
		t.Fatal(err)
	}
	waitOn := func() {
		t.Helper()
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			if stats, err := c.Usage("1"); err == nil && len(stats.Current) > 0 {
				return
			}
			time.Sleep(time.Millisecond)
		}
		t.Fatal("no lighting sample")
	}
	waitOn()
	if !written(t, pin) {
		t.Fatal("expected simulated PWM to start at 100%")
	}
	l.Enable = false
	if err := c.Update("1", l); err != nil {
		t.Fatal(err)
	}
	if written(t, pin) {
		t.Error("disable left PWM at 100%")
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	if err := c.Delete("1"); err != nil {
		t.Fatal(err)
	}
	if written(t, pin) {
		t.Error("delete left PWM at 100%")
	}
}

func TestStartTwiceReplacesTheLightWorker(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Stop()
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.jacks.Create(connectors.Jack{Name: "PWM", Driver: "rpi", Pins: []int{0}}); err != nil {
		t.Fatal(err)
	}
	if err := c.Create(Light{Name: "L", Jack: "1", Enable: true, Channels: map[int]*Channel{0: {Manual: true, Value: 50}}}); err != nil {
		t.Fatal(err)
	}
	c.Lock()
	first := c.workers["1"]
	c.Unlock()
	c.Start() // a macro "lighting on" subsystem step, without Stop first
	select {
	case <-first.done:
	case <-time.After(2 * time.Second):
		t.Fatal("Start left the old light worker running next to the new one")
	}
}

// reef-pi 6 let lights share a jack. Such lights must still start, switch
// and save, and one must not clear the jack while another still drives it.
// A light can not be moved onto a jack another light uses.
func TestLightsSharingAJackSavedByReefPi6(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Stop()
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	for _, j := range []connectors.Jack{
		{Name: "PWM", Driver: "rpi", Pins: []int{0}},
		{Name: "PWM2", Driver: "rpi", Pins: []int{1}},
	} {
		if err := c.jacks.Create(j); err != nil {
			t.Fatal(err)
		}
	}
	driver, err := con.DM().Drivers().PWMDriver("rpi")
	if err != nil {
		t.Fatal(err)
	}
	pin, err := driver.PWMChannel(0)
	if err != nil {
		t.Fatal(err)
	}
	// Saved without validation, as reef-pi 6 did.
	for _, l := range []Light{
		{Name: "Day", Jack: "1", Enable: true, Channels: map[int]*Channel{0: {Pin: 0, Name: "c", Manual: true, Value: 100, Max: 100}}},
		{Name: "Moon", Jack: "1", Enable: true, Channels: map[int]*Channel{0: {Pin: 0, Name: "c", Manual: true, Value: 100, Max: 100}}},
	} {
		if _, err := c.repo.Create(l); err != nil {
			t.Fatal(err)
		}
	}
	c.Start()
	c.Lock()
	started := len(c.workers)
	c.Unlock()
	if started != 2 {
		t.Fatalf("%d lights started at boot, want 2", started)
	}
	deadline := time.Now().Add(2 * time.Second)
	for !written(t, pin) && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if !written(t, pin) {
		t.Fatal("expected the shared jack on")
	}

	if err := c.On("1", false); err != nil {
		t.Fatal("switching off a light that shares its jack:", err)
	}
	if !written(t, pin) {
		t.Error("disabling Day cleared the jack Moon still drives")
	}
	moon, err := c.Get("2")
	if err != nil {
		t.Fatal(err)
	}
	moon.Name = "Moonlight"
	if err := c.Update("2", moon); err != nil {
		t.Error("saving a light that shares its jack:", err)
	}
	if err := c.Create(Light{Name: "Third", Jack: "1"}); err == nil {
		t.Error("Create accepted a jack another light uses")
	}
	if err := c.Create(Light{Name: "Blue", Jack: "2"}); err != nil {
		t.Fatal(err)
	}
	blue, err := c.Get("3")
	if err != nil {
		t.Fatal(err)
	}
	blue.Jack = "1"
	if err := c.Update("3", blue); err == nil {
		t.Error("Update moved a light onto a jack another light uses")
	}

	// Day is disabled, so deleting Moon leaves nothing driving the jack.
	if err := c.Delete("2"); err != nil {
		t.Fatal(err)
	}
	if written(t, pin) {
		t.Error("deleting the last enabled light left the jack on")
	}
}

// written returns the state a latch-only output last wrote. Such a driver
// cannot ask the device, so LastState must say so.
func written(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if !errors.Is(err, hal.ErrStateNotReported) {
		t.Fatalf("LastState error = %v, want ErrStateNotReported", err)
	}
	return on
}
