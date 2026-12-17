package equipment

import (
	"errors"
	"slices"
	"testing"

	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

// updateOutlet emits a state only after a successful output write. Capture
// the whole sequence so even a transient ON during restoration fails the test.
type bootOutputs struct {
	telemetry.Telemetry
	states []float64
}

func (o *bootOutputs) EmitMetric(_, _ string, value float64) {
	o.states = append(o.states, value)
}

func savedPump(t *testing.T, stayOff bool) (*Controller, *bootOutputs) {
	t.Helper()
	c := newTestEquipmentController(t)
	createTestOutlet(t, c, connectors.Outlet{Name: "pump", Driver: "rpi", Pin: 23})
	if err := c.Create(Equipment{Name: "pump", Outlet: "1", On: true, StayOffOnBoot: stayOff}); err != nil {
		t.Fatal(err)
	}
	outputs := &bootOutputs{}
	c.telemetry = outputs
	return c, outputs
}

func TestRestoreSavedPump(t *testing.T) {
	for _, tc := range []struct {
		name, assignment string
		stayOff, wantOn  bool
	}{
		{"no ATO module", "", false, true},
		{"explicit boot preference", "", true, false},
		{"disabled direct pump", `{"pump":"1","control":true,"enable":false}`, false, false},
		{"different pump", `{"pump":"2","control":true}`, false, true},
		{"sensor only", `{"pump":"1","control":false}`, false, true},
		{"macro target", `{"pump":"1","control":true,"is_macro":true}`, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, outputs := savedPump(t, tc.stayOff)
			if tc.assignment != "" {
				if err := c.store.CreateBucket(storage.ATOBucket); err != nil {
					t.Fatal(err)
				}
				if err := c.store.RawUpdate(storage.ATOBucket, "1", []byte(tc.assignment)); err != nil {
					t.Fatal(err)
				}
			}
			c.Start()
			want := 0.0
			if tc.wantOn {
				want = 1
			}
			if !slices.Equal(outputs.states, []float64{want}) {
				t.Fatalf("boot output %v, want only %v", outputs.states, want)
			}
			eq, err := c.Get("1")
			if err != nil || eq.On != tc.wantOn || eq.StayOffOnBoot != tc.stayOff {
				t.Fatalf("saved state %+v, %v", eq, err)
			}
		})
	}
}

func TestBootRejectsUnreadableState(t *testing.T) {
	for _, bucket := range []string{storage.ATOBucket, Bucket} {
		t.Run(bucket, func(t *testing.T) {
			c, outputs := savedPump(t, false)
			if bucket == storage.ATOBucket {
				if err := c.store.CreateBucket(bucket); err != nil {
					t.Fatal(err)
				}
			}
			if err := c.store.RawUpdate(bucket, "2", []byte("{")); err != nil {
				t.Fatal(err)
			}
			c.Start()
			if len(outputs.states) != 0 {
				t.Fatalf("restored from partial data: %v", outputs.states)
			}
		})
	}
}

type failedBootSave struct{ repository }

func (failedBootSave) Update(string, Equipment) error { return errors.New("write unavailable") }

func TestBootOffNeverRollsBackToOn(t *testing.T) {
	c, outputs := savedPump(t, true)
	c.repo = failedBootSave{c.repo}
	c.Start()
	if !slices.Equal(outputs.states, []float64{0}) {
		t.Fatalf("boot OFF was reversed: %v", outputs.states)
	}
	// Ordinary control commands still restore the previous state on failure.
	outputs.states = nil
	if err := c.On("1", false); err == nil {
		t.Fatal("command succeeded despite failed save")
	}
	if !slices.Equal(outputs.states, []float64{0, 1}) {
		t.Fatalf("expected command rollback, got %v", outputs.states)
	}
}

func TestBootDoesNotRecordUnconfirmedOff(t *testing.T) {
	c := newTestEquipmentController(t)
	eq, err := c.repo.Create(Equipment{Name: "missing pump", Outlet: "missing", On: true, StayOffOnBoot: true})
	if err != nil {
		t.Fatal(err)
	}
	c.Start()
	got, err := c.Get(eq.ID)
	if err != nil || !got.On {
		t.Fatalf("recorded OFF despite missing outlet: %+v, %v", got, err)
	}
}
