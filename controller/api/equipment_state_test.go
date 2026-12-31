package api

import (
	"context"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	equipmentModule "github.com/reef-pi/reef-pi/controller/modules/equipment"
)

func TestGetEquipmentState(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	outlets := con.DM().Outlets()
	if err := outlets.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := outlets.Create(connectors.Outlet{Name: "O1", Pin: 23, Driver: "rpi"}); err != nil {
		t.Fatal(err)
	}
	eqs := equipmentModule.New(con)
	if err := eqs.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := eqs.Create(equipmentModule.Equipment{Name: "Return", Outlet: "1", On: true}); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Equipment: eqs, Outlets: outlets})
	ctx := context.Background()

	// Before the first read, the reported state is unknown and not sampled.
	r, err := s.GetEquipmentState(ctx, gen.GetEquipmentStateRequestObject{Id: "1"})
	if err != nil {
		t.Fatal(err)
	}
	st, ok := r.(gen.GetEquipmentState200JSONResponse)
	if !ok {
		t.Fatalf("get state: got %T", r)
	}
	if st.Disagrees {
		t.Error("disagrees before any read")
	}
	if st.EquipmentId != "1" || !st.CommandedOn {
		t.Errorf("got equipment %q commanded_on %v, want 1 and true", st.EquipmentId, st.CommandedOn)
	}
	if st.Reported.State != gen.Unknown || st.Reported.Source != gen.None || st.Reported.SampledAt != nil {
		t.Errorf("reported = %+v, want unknown, none, not sampled", st.Reported)
	}
	if st.Observed.State != gen.Unknown || st.Observed.Source != gen.None {
		t.Errorf("observed = %+v, want unknown from none", st.Observed)
	}

	if r, _ := s.GetEquipmentState(ctx, gen.GetEquipmentStateRequestObject{Id: "42"}); !isType[gen.GetEquipmentState404JSONResponse](r) {
		t.Errorf("missing equipment: got %T, want 404", r)
	}
	if r, _ := NewReefPiServer(ServerConfig{}).GetEquipmentState(ctx, gen.GetEquipmentStateRequestObject{Id: "1"}); !isType[gen.GetEquipmentState503JSONResponse](r) {
		t.Errorf("no equipment subsystem: got %T, want 503", r)
	}
}
