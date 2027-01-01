package api

import (
	"context"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	doserModule "github.com/reef-pi/reef-pi/controller/modules/doser"
)

func newDoserTestServer(t *testing.T) (*ReefPiServer, *doserModule.Controller, string) {
	t.Helper()
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	if err := con.DM().Drivers().Create(drivers.Driver{
		Name:   "pwm",
		Type:   "pca9685",
		Config: []byte(`{"address":64, "frequency":1000}`),
	}); err != nil {
		t.Fatal(err)
	}
	jacks := con.DM().Jacks()
	if err := jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "j", Pins: []int{1}, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	d, err := doserModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := d.Setup(); err != nil {
		t.Fatal(err)
	}
	pump := doserModule.Pump{
		Name: "alk",
		Jack: "1",
		Regiment: doserModule.DosingRegiment{
			Schedule: doserModule.Schedule{Hour: "8", Minute: "0", Second: "0", Day: "*", Month: "*", Week: "?"},
			Speed:    60,
			Duration: 5,
			Enable:   true,
		},
	}
	if err := d.Create(pump); err != nil {
		t.Fatal(err)
	}
	pumps, err := d.List()
	if err != nil || len(pumps) != 1 {
		t.Fatalf("expected one pump, got %v, %v", pumps, err)
	}
	return NewReefPiServer(ServerConfig{Doser: d}), d, pumps[0].ID
}

func TestScheduleDoserPumpKeepsTheRestOfTheRegiment(t *testing.T) {
	s, d, id := newDoserTestServer(t)
	duration := 12
	resp, err := s.ScheduleDoserPump(context.Background(), gen.ScheduleDoserPumpRequestObject{
		Id:   id,
		Body: &gen.ScheduleDoserPumpJSONRequestBody{Duration: &duration},
	})
	if _, ok := resp.(gen.ScheduleDoserPump200JSONResponse); !ok || err != nil {
		t.Fatalf("schedule: %#v %v", resp, err)
	}
	p, err := d.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if p.Regiment.Duration != 12 || p.Regiment.Speed != 60 || !p.Regiment.Enable || p.Regiment.Schedule.Hour != "8" {
		t.Fatalf("expected only the duration to change, got %+v", p.Regiment)
	}
}

func TestCalibrateDoserPumpUsesRequestAndValidates(t *testing.T) {
	s, d, id := newDoserTestServer(t)
	ctx := context.Background()

	resp, _ := s.CalibrateDoserPump(ctx, gen.CalibrateDoserPumpRequestObject{Id: id})
	if _, ok := resp.(gen.CalibrateDoserPump400JSONResponse); !ok {
		t.Fatalf("expected 400 without a body, got %#v", resp)
	}

	speed, duration := 150.0, 1.0
	resp, _ = s.CalibrateDoserPump(ctx, gen.CalibrateDoserPumpRequestObject{
		Id:   id,
		Body: &gen.CalibrateDoserPumpJSONRequestBody{Speed: &speed, Duration: &duration},
	})
	if _, ok := resp.(gen.CalibrateDoserPump400JSONResponse); !ok {
		t.Fatalf("expected 400 for speed above 100, got %#v", resp)
	}

	speed, duration = 50, 0.01
	resp, _ = s.CalibrateDoserPump(ctx, gen.CalibrateDoserPumpRequestObject{
		Id:   id,
		Body: &gen.CalibrateDoserPumpJSONRequestBody{Speed: &speed, Duration: &duration},
	})
	if _, ok := resp.(gen.CalibrateDoserPump400JSONResponse); !ok {
		t.Fatalf("expected 400 while the doser's schedule is enabled, got %#v", resp)
	}

	p, err := d.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	p.Regiment.Enable = false
	if err := d.Schedule(id, p.Regiment); err != nil {
		t.Fatal(err)
	}
	resp, _ = s.CalibrateDoserPump(ctx, gen.CalibrateDoserPumpRequestObject{
		Id:   id,
		Body: &gen.CalibrateDoserPumpJSONRequestBody{Speed: &speed, Duration: &duration},
	})
	if _, ok := resp.(gen.CalibrateDoserPump200JSONResponse); !ok {
		t.Fatalf("expected a valid calibration to start, got %#v", resp)
	}
}

func TestSaveDoserPumpCalibrationReportsErrors(t *testing.T) {
	s, d, id := newDoserTestServer(t)
	ctx := context.Background()

	zero := 0.0
	resp, _ := s.SaveDoserPumpCalibration(ctx, gen.SaveDoserPumpCalibrationRequestObject{
		Id:   id,
		Body: &gen.SaveDoserPumpCalibrationJSONRequestBody{Duration: &zero, Volume: &zero},
	})
	if _, ok := resp.(gen.SaveDoserPumpCalibration400JSONResponse); !ok {
		t.Fatalf("expected 400 for a zero duration, got %#v", resp)
	}

	duration, volume := 2.5, 10.0
	resp, _ = s.SaveDoserPumpCalibration(ctx, gen.SaveDoserPumpCalibrationRequestObject{
		Id:   id,
		Body: &gen.SaveDoserPumpCalibrationJSONRequestBody{Duration: &duration, Volume: &volume},
	})
	if _, ok := resp.(gen.SaveDoserPumpCalibration200JSONResponse); !ok {
		t.Fatalf("expected the calibration to save, got %#v", resp)
	}
	p, err := d.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if p.Regiment.VolumePerSecond != 4 {
		t.Fatalf("expected 4 ml/s from a fractional duration, got %v", p.Regiment.VolumePerSecond)
	}
}

// A pump that hasn't dosed yet has empty usage, not "not found"; an unknown
// pump is still not found (#3625).
func TestDoserUsageIsEmptyUntilTheFirstDose(t *testing.T) {
	s, _, id := newDoserTestServer(t)
	ctx := context.Background()
	v, err := s.GetDoserPumpUsage(ctx, gen.GetDoserPumpUsageRequestObject{Id: id})
	usage, ok := v.(gen.GetDoserPumpUsage200JSONResponse)
	if !ok || err != nil {
		t.Fatalf("usage before the first dose: %T %v", v, err)
	}
	if usage.Current == nil || usage.Historical == nil || len(*usage.Current) != 0 || len(*usage.Historical) != 0 {
		t.Fatalf("expected empty current and historical, got %#v", usage)
	}
	v, err = s.GetDoserPumpUsage(ctx, gen.GetDoserPumpUsageRequestObject{Id: "999"})
	if _, ok := v.(gen.GetDoserPumpUsage404JSONResponse); !ok || err != nil {
		t.Fatalf("unknown pump: %T %v", v, err)
	}
}

func TestRelayDoserPumpKeepsItsOutlet(t *testing.T) {
	s, d, _ := newDoserTestServer(t)
	ctx := context.Background()
	name, kind, outlet := "ferts", doserModule.RelayType, "7"
	regiment := map[string]interface{}{
		"duration": 10,
		"schedule": map[string]interface{}{"hour": "11", "minute": "0", "second": "0", "day": "*", "month": "*", "week": "*"},
	}
	resp, err := s.CreateDoserPump(ctx, gen.CreateDoserPumpRequestObject{
		Body: &gen.CreateDoserPumpJSONRequestBody{Name: name, Type: &kind, Outlet: &outlet, Regiment: &regiment},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := resp.(gen.CreateDoserPump200JSONResponse); !ok {
		t.Fatalf("create: got %#v", resp)
	}
	pumps, err := d.List()
	if err != nil {
		t.Fatal(err)
	}
	var id string
	for _, p := range pumps {
		if p.Name == name {
			id = p.ID
			if p.Type != doserModule.RelayType || p.Outlet != outlet {
				t.Fatalf("stored %+v", p)
			}
		}
	}
	got, err := s.GetDoserPump(ctx, gen.GetDoserPumpRequestObject{Id: id})
	if err != nil {
		t.Fatal(err)
	}
	body, ok := got.(gen.GetDoserPump200JSONResponse)
	if !ok || body.Outlet == nil || *body.Outlet != outlet {
		t.Fatalf("get: got %#v", got)
	}
}
