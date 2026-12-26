package lighting

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

// mapUsage is how light usage was stored before samples shared channel names.
// The API and the database must keep producing exactly this JSON.
type mapUsage struct {
	Channels map[string]float64 `json:"channels"`
	Time     telemetry.TeleTime `json:"time"`
}

const sampleTime = `"Jan-02-15:04, 2026"`

func TestUsageJSONIsUnchanged(t *testing.T) {
	for _, channels := range []string{
		`{}`,
		`null`,
		`{"Blue":40.25}`,
		`{"White":1,"Blue":0,"Deep Red":33.3}`,
		`{"a<b>&\"c\"":1e-7,"青":1e21,"":-0.5}`,
		`{"Blue":1,"Blue":2}`,
	} {
		in := []byte(`{"time":` + sampleTime + `,"channels":` + channels + `}`)
		var old mapUsage
		var u Usage
		if err := json.Unmarshal(in, &old); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(in, &u); err != nil {
			t.Fatal(err)
		}
		want, _ := json.Marshal(old)
		got, err := json.Marshal(u)
		if err != nil || string(got) != string(want) {
			t.Errorf("%s: got %s, want %s, error %v", channels, got, want, err)
		}
	}
	want, _ := json.Marshal(mapUsage{})
	if got, err := json.Marshal(Usage{}); err != nil || string(got) != string(want) {
		t.Errorf("empty usage: got %s, want %s, error %v", got, want, err)
	}
}

func (l levels) toMap() map[string]float64 {
	if l.names == nil {
		return nil
	}
	m := make(map[string]float64, len(l.values))
	for i, name := range l.names.names {
		m[name] = l.values[i]
	}
	return m
}

// usageController returns a controller with one enabled light that has been
// saved but not started, so a test decides when it is sampled.
func usageController(t *testing.T) (*Controller, Light) {
	t.Helper()
	w := log.Writer()
	log.SetOutput(io.Discard)
	t.Cleanup(func() { log.SetOutput(w) })
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	c, err := New(Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	l := Light{Name: "Reef", Enable: true, Channels: map[int]*Channel{}}
	for i := range 6 {
		l.Channels[i] = &Channel{Name: fmt.Sprintf("channel-%d", i+1), Manual: true, Value: float64(i), Pin: i}
	}
	if l, err = c.repo.Create(l); err != nil {
		t.Fatal(err)
	}
	return c, l
}

func TestUsageSavedAsMapsStillLoads(t *testing.T) {
	c, l := usageController(t)
	var saved struct {
		Current    []mapUsage `json:"current"`
		Historical []mapUsage `json:"historical"`
	}
	at := telemetry.TeleTime(time.Date(2026, time.January, 2, 15, 4, 0, 0, time.UTC))
	for i := range 3 {
		saved.Current = append(saved.Current, mapUsage{map[string]float64{"White": float64(i), "Blue": 0.5}, at})
	}
	saved.Historical = saved.Current[2:]
	if err := c.c.Store().Update(UsageBucket, l.ID, saved); err != nil {
		t.Fatal(err)
	}
	before, err := c.c.Store().RawGet(UsageBucket, l.ID)
	if err != nil {
		t.Fatal(err)
	}

	// The light has no jack, so Start loads its history without sampling it.
	c.Start()
	got, err := c.statsMgr.Get(l.ID)
	if err != nil {
		t.Fatal(err)
	}
	if b, err := json.Marshal(got); err != nil || string(b) != string(before) {
		t.Errorf("API: got %s, want %s, error %v", b, before, err)
	}
	if err := c.statsMgr.Save(l.ID); err != nil {
		t.Fatal(err)
	}
	if after, err := c.c.Store().RawGet(UsageBucket, l.ID); err != nil || string(after) != string(before) {
		t.Errorf("database: got %s, want %s, error %v", after, before, err)
	}
}

func retainedBytes(build func() any) uint64 {
	var before, after runtime.MemStats
	runtime.GC()
	runtime.GC()
	runtime.ReadMemStats(&before)
	kept := build()
	runtime.GC()
	runtime.GC()
	runtime.ReadMemStats(&after)
	runtime.KeepAlive(kept)
	if after.HeapAlloc < before.HeapAlloc {
		return 0
	}
	return after.HeapAlloc - before.HeapAlloc
}

// A light keeps up to 2,160 samples, so each one has to be small. One map per
// sample took about 290 bytes on a 64-bit system; the values and time of six
// channels need far less.
func TestUsageSamplesShareChannelNames(t *testing.T) {
	const samples, limit = 1400, 200
	c, l := usageController(t)
	c.syncLight(l) // creates the history lists

	sampled := retainedBytes(func() any {
		for range samples {
			c.syncLight(l)
		}
		return c
	}) / samples
	if sampled > limit {
		t.Errorf("a new sample keeps %d bytes, want at most %d", sampled, limit)
	}

	raw := []byte(`{"channels":{"a":1,"b":2,"c":3,"d":4,"e":5,"f":6},"time":` + sampleTime + `}`)
	loaded := retainedBytes(func() any {
		us := make([]Usage, samples)
		for i := range us {
			if err := json.Unmarshal(raw, &us[i]); err != nil {
				t.Fatal(err)
			}
		}
		return us
	}) / samples
	if loaded > limit {
		t.Errorf("a loaded sample keeps %d bytes, want at most %d", loaded, limit)
	}
}

// Run with -race: samples, reads and saves of several lights share names.
func TestUsageReadsWhileSampling(t *testing.T) {
	c, l := usageController(t)
	c.syncLight(l)
	want := `{"channel-1":0,"channel-2":1,"channel-3":2,"channel-4":3,"channel-5":4,"channel-6":5}`

	var wg sync.WaitGroup
	for n := range 3 {
		light := l
		light.ID = fmt.Sprint(l.ID, "-", n)
		light.Channels = map[int]*Channel{}
		for pin, ch := range l.Channels {
			own := *ch
			light.Channels[pin] = &own
		}
		wg.Go(func() {
			for range 200 {
				c.syncLight(light)
			}
		})
		wg.Go(func() {
			for range 50 {
				c.syncLight(light2(light, n))
			}
		})
	}
	for range 3 {
		wg.Go(func() {
			for range 50 {
				resp, err := c.statsMgr.Get(l.ID)
				if err != nil {
					t.Error(err)
					return
				}
				b, err := json.Marshal(resp.Current[0].(Usage).Channels)
				if err != nil || string(b) != want {
					t.Errorf("got %s, want %s, error %v", b, want, err)
					return
				}
				if err := c.statsMgr.Save(l.ID); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Wait()
}

// light2 is a light of its own with a channel name no other light has.
func light2(l Light, n int) Light {
	return Light{ID: l.ID + "-renamed", Name: l.Name, Channels: map[int]*Channel{
		0: {Name: fmt.Sprint("renamed-", n), Manual: true},
	}}
}

func TestNameListsStayBounded(t *testing.T) {
	old := newLevels(map[string]float64{"first": 1})
	for i := range 3 * maxNameLists {
		newLevels(map[string]float64{fmt.Sprint("renamed-", i): 1})
	}
	if len(nameLists) > maxNameLists {
		t.Errorf("%d name lists kept, want at most %d", len(nameLists), maxNameLists)
	}
	if got := old.toMap()["first"]; got != 1 {
		t.Errorf("an older sample lost its channel: %v", old.toMap())
	}
}
