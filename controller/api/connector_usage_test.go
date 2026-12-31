package api

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	equipmentModule "github.com/reef-pi/reef-pi/controller/modules/equipment"
	lightingModule "github.com/reef-pi/reef-pi/controller/modules/lighting"
	temperatureModule "github.com/reef-pi/reef-pi/controller/modules/temperature"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func TestOutletReportsEquipmentUsingIt(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	outlets := con.DM().Outlets()
	if err := outlets.Setup(); err != nil {
		t.Fatal(err)
	}
	for _, o := range []connectors.Outlet{{Name: "O1", Pin: 23, Driver: "rpi"}, {Name: "O2", Pin: 24, Driver: "rpi"}} {
		if err := outlets.Create(o); err != nil {
			t.Fatal(err)
		}
	}
	eqs := equipmentModule.New(con)
	if err := eqs.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := eqs.Create(equipmentModule.Equipment{Name: "Return", Outlet: "1"}); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Equipment: eqs, Outlets: outlets})
	ctx := context.Background()

	listed, err := s.ListOutlets(ctx, gen.ListOutletsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	list, ok := listed.(gen.ListOutlets200JSONResponse)
	if !ok || len(list) != 2 {
		t.Fatalf("list outlets: %T %v", listed, listed)
	}
	used := map[string][]string{}
	for _, o := range list {
		if o.UsedBy == nil {
			t.Fatalf("outlet %s has no used_by", o.Name)
		}
		used[o.Name] = *o.UsedBy
	}
	if len(used["O1"]) != 1 || used["O1"][0] != "Return" {
		t.Errorf("O1 used_by = %v, want [Return]", used["O1"])
	}
	if len(used["O2"]) != 0 {
		t.Errorf("O2 used_by = %v, want []", used["O2"])
	}

	got, err := s.GetOutlet(ctx, gen.GetOutletRequestObject{Id: "1"})
	if err != nil {
		t.Fatal(err)
	}
	if o, ok := got.(gen.GetOutlet200JSONResponse); !ok || o.UsedBy == nil || len(*o.UsedBy) != 1 {
		t.Fatalf("get outlet: %T %v", got, got)
	}

	// An outlet in use cannot be deleted, and the reason names the equipment.
	del, err := s.DeleteOutlet(ctx, gen.DeleteOutletRequestObject{Id: "1"})
	if err != nil {
		t.Fatal(err)
	}
	conflict, ok := del.(gen.DeleteOutlet409JSONResponse)
	if !ok {
		t.Fatalf("delete outlet in use: got %T, want 409", del)
	}
	if !strings.Contains(conflict.Message, "Outlet O1 is used by Return") {
		t.Errorf("conflict message = %q", conflict.Message)
	}
	if _, err := outlets.Get("1"); err != nil {
		t.Fatal("outlet in use was deleted:", err)
	}

	// Once the equipment is gone the outlet can be deleted.
	if err := eqs.Delete("1"); err != nil {
		t.Fatal(err)
	}
	del, err = s.DeleteOutlet(ctx, gen.DeleteOutletRequestObject{Id: "1"})
	if _, ok := del.(gen.DeleteOutlet200JSONResponse); !ok || err != nil {
		t.Fatalf("delete free outlet: %T %v", del, err)
	}
	del, err = s.DeleteOutlet(ctx, gen.DeleteOutletRequestObject{Id: "1"})
	if _, ok := del.(gen.DeleteOutlet404JSONResponse); !ok || err != nil {
		t.Fatalf("delete missing outlet: %T %v", del, err)
	}
}

func TestJackReportsLightUsingIt(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	if err := con.DM().Drivers().Create(drivers.Driver{Name: "lighting", Type: "pca9685", Config: []byte(`{"address":64, "frequency":1000}`)}); err != nil {
		t.Fatal(err)
	}
	jacks := con.DM().Jacks()
	if err := jacks.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := jacks.Create(connectors.Jack{Name: "J1", Pins: []int{3}, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	lights, err := lightingModule.New(lightingModule.Config{Interval: time.Hour}, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := lights.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := lights.Create(lightingModule.Light{Name: "Refugium", Jack: "1", Channels: map[int]*lightingModule.Channel{3: {Name: "white", Manual: true}}}); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Lighting: lights, Jacks: jacks})
	ctx := context.Background()

	listed, err := s.ListJacks(ctx, gen.ListJacksRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	list, ok := listed.(gen.ListJacks200JSONResponse)
	if !ok || len(list) != 1 || list[0].UsedBy == nil || len(*list[0].UsedBy) != 1 || (*list[0].UsedBy)[0] != "Refugium" {
		t.Fatalf("list jacks: %T %+v", listed, listed)
	}
	del, err := s.DeleteJack(ctx, gen.DeleteJackRequestObject{Id: "1"})
	if err != nil {
		t.Fatal(err)
	}
	if c, ok := del.(gen.DeleteJack409JSONResponse); !ok || !strings.Contains(c.Message, "Jack J1 is used by Refugium") {
		t.Fatalf("delete jack in use: %T %v", del, del)
	}
}

// A temperature controller can read an analog input instead of a 1-Wire
// sensor. That input is in use too, and must not be deleted.
func TestAnalogInputReportsTemperatureControllerUsingIt(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	if err := con.DM().Drivers().Create(drivers.Driver{Name: "pH Board", Type: "ph-board", Config: []byte(`{"address":64}`)}); err != nil {
		t.Fatal(err)
	}
	ais := con.DM().AnalogInputs()
	if err := ais.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := ais.Create(connectors.AnalogInput{Name: "A1", Pin: 0, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	tcs, err := temperatureModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := tcs.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := tcs.Create(&temperatureModule.TC{Name: "Tank", AnalogInput: "1", Period: time.Hour}); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Temperature: tcs, AnalogInputs: ais})
	ctx := context.Background()

	listed, err := s.ListAnalogInputs(ctx, gen.ListAnalogInputsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	list, ok := listed.(gen.ListAnalogInputs200JSONResponse)
	if !ok || len(list) != 1 || list[0].UsedBy == nil || len(*list[0].UsedBy) != 1 || (*list[0].UsedBy)[0] != "Tank" {
		t.Fatalf("list analog inputs: %T %+v", listed, listed)
	}
	del, err := s.DeleteAnalogInput(ctx, gen.DeleteAnalogInputRequestObject{Id: "1"})
	if err != nil {
		t.Fatal(err)
	}
	if c, ok := del.(gen.DeleteAnalogInput409JSONResponse); !ok || !strings.Contains(c.Message, "Analog input A1 is used by Tank") {
		t.Fatalf("delete analog input in use: %T %v", del, del)
	}
	if _, err := ais.Get("1"); err != nil {
		t.Fatal("analog input in use was deleted:", err)
	}
}

// A module that cannot say what uses a connector is a server error, not an
// authentication failure: the UI turns a 401 into "signed out".
// When a module cannot tell what uses a connector, the connector is still
// listed and fetched, with its use unknown, but it is not deleted.
func TestConnectorUsageErrorLeavesUseUnknown(t *testing.T) {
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
	// Without its bucket, the equipment module cannot list what uses an outlet.
	if err := con.Store().DeleteBucket(storage.EquipmentBucket); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Equipment: eqs, Outlets: outlets})
	ctx := context.Background()

	listed, _ := s.ListOutlets(ctx, gen.ListOutletsRequestObject{})
	if list, ok := listed.(gen.ListOutlets200JSONResponse); !ok || len(list) != 1 || list[0].UsedBy != nil {
		t.Errorf("list outlets: got %T %+v, want the outlet with no used_by", listed, listed)
	}
	got, _ := s.GetOutlet(ctx, gen.GetOutletRequestObject{Id: "1"})
	if o, ok := got.(gen.GetOutlet200JSONResponse); !ok || o.UsedBy != nil {
		t.Errorf("get outlet: got %T %+v, want the outlet with no used_by", got, got)
	}
	if r, _ := s.DeleteOutlet(ctx, gen.DeleteOutletRequestObject{Id: "1"}); !isType[gen.DeleteOutlet500JSONResponse](r) {
		t.Errorf("delete outlet: got %T, want 500", r)
	}
	if _, err := outlets.Get("1"); err != nil {
		t.Errorf("expected the outlet kept when its usage is unknown: %v", err)
	}
}

// An outlet or inlet that stores its own equipment refuses to be deleted, so it
// is in use, and deleting it is a conflict, not a server error.
func TestStoredEquipmentCountsAsUse(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	outlets := con.DM().Outlets()
	if err := outlets.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := outlets.Create(connectors.Outlet{Name: "O1", Pin: 23, Driver: "rpi", Equipment: "3"}); err != nil {
		t.Fatal(err)
	}
	inlets := con.DM().Inlets()
	if err := inlets.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := inlets.Create(connectors.Inlet{Name: "I1", Pin: 16, Driver: "rpi", Equipment: "3"}); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Outlets: outlets, Inlets: inlets})
	ctx := context.Background()

	listed, _ := s.ListOutlets(ctx, gen.ListOutletsRequestObject{})
	if list, ok := listed.(gen.ListOutlets200JSONResponse); !ok || len(list) != 1 || list[0].UsedBy == nil || len(*list[0].UsedBy) != 1 {
		t.Fatalf("list outlets: %T %+v", listed, listed)
	}
	if r, _ := s.DeleteOutlet(ctx, gen.DeleteOutletRequestObject{Id: "1"}); !isType[gen.DeleteOutlet409JSONResponse](r) {
		t.Errorf("delete outlet: got %T, want 409", r)
	}
	gotIn, _ := s.GetInlet(ctx, gen.GetInletRequestObject{Id: "1"})
	if i, ok := gotIn.(gen.GetInlet200JSONResponse); !ok || i.UsedBy == nil || len(*i.UsedBy) != 1 {
		t.Fatalf("get inlet: %T %+v", gotIn, gotIn)
	}
	if r, _ := s.DeleteInlet(ctx, gen.DeleteInletRequestObject{Id: "1"}); !isType[gen.DeleteInlet409JSONResponse](r) {
		t.Errorf("delete inlet: got %T, want 409", r)
	}
}

func isType[T any](v any) bool {
	_, ok := v.(T)
	return ok
}
