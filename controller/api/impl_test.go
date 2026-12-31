package api

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	atoModule "github.com/reef-pi/reef-pi/controller/modules/ato"
	macroModule "github.com/reef-pi/reef-pi/controller/modules/macro"
	phModule "github.com/reef-pi/reef-pi/controller/modules/ph"
	temperatureModule "github.com/reef-pi/reef-pi/controller/modules/temperature"
)

func TestListTemperatureSensors(t *testing.T) {
	t.Parallel()
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	temperature, err := temperatureModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	server := NewReefPiServer(ServerConfig{Temperature: temperature})

	response, err := server.ListTemperatureSensors(context.Background(), gen.ListTemperatureSensorsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	sensors, ok := response.(gen.ListTemperatureSensors200JSONResponse)
	if !ok {
		t.Fatalf("expected 200 response, got %T", response)
	}
	if len(sensors) != 2 {
		t.Fatalf("expected dev mode sensors, got %#v", sensors)
	}
	if sensors[0] != "28-devmodeenable" || sensors[1] != "10-devmodeenable" {
		t.Fatalf("unexpected sensors: %#v", sensors)
	}
}

func newMacroTestServer(t *testing.T) (*ReefPiServer, *macroModule.Subsystem) {
	t.Helper()
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	macros, err := macroModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := macros.Setup(); err != nil {
		t.Fatal(err)
	}
	return NewReefPiServer(ServerConfig{Macro: macros}), macros
}

func macroStep(stepType string, config map[string]interface{}) map[string]interface{} {
	return map[string]interface{}{"type": stepType, "config": config}
}

func TestGetMacroSerializesRuntime(t *testing.T) {
	server, macros := newMacroTestServer(t)
	m := macroModule.Macro{Name: "Runtime fixture", Steps: []macroModule.Step{{Type: "invalid"}}}
	if err := macros.Create(m); err != nil {
		t.Fatal(err)
	}
	list, err := macros.List()
	if err != nil || len(list) != 1 {
		t.Fatalf("list macros: %v, %v", list, err)
	}
	m = list[0]
	for _, want := range []string{"idle", "failed"} {
		if want == "failed" && macros.Run(m, false) == nil {
			t.Fatal("invalid step succeeded")
		}
		resp, err := server.GetMacro(context.Background(), gen.GetMacroRequestObject{Id: m.ID})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		if err := resp.VisitGetMacroResponse(w); err != nil {
			t.Fatal(err)
		}
		var body struct {
			Runtime struct {
				State string
				Step  *int
			}
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if w.Code != 200 || body.Runtime.State != want || body.Runtime.Step != nil {
			t.Fatalf("want %s without step, got %d %s", want, w.Code, w.Body.String())
		}
	}
}

func TestCreateMacroPersistsSteps(t *testing.T) {
	server, macros := newMacroTestServer(t)
	steps := []map[string]interface{}{
		macroStep("equipment", map[string]interface{}{"id": "5", "on": true}),
		macroStep("wait", map[string]interface{}{"duration": 300}),
	}

	response, err := server.CreateMacro(context.Background(), gen.CreateMacroRequestObject{
		Body: &gen.Macro{Name: "Feed", Steps: &steps},
	})
	if err != nil {
		t.Fatal(err)
	}
	created, ok := response.(gen.CreateMacro200JSONResponse)
	if !ok {
		t.Fatalf("expected 200 response, got %T", response)
	}
	if created.Steps == nil || len(*created.Steps) != 2 {
		t.Fatalf("expected 2 steps in the response, got %#v", created.Steps)
	}

	stored, err := macros.Get(*created.Id)
	if err != nil {
		t.Fatal(err)
	}
	if len(stored.Steps) != 2 || stored.Steps[0].Type != "equipment" || stored.Steps[1].Type != "wait" {
		t.Fatalf("steps were not stored: %#v", stored.Steps)
	}
	var generic macroModule.GenericStep
	if err := json.Unmarshal(stored.Steps[0].Config, &generic); err != nil {
		t.Fatal(err)
	}
	if generic.ID != "5" || !generic.On {
		t.Fatalf("unexpected stored config: %s", stored.Steps[0].Config)
	}
}

func TestCreateMacroRejectsStepWithoutType(t *testing.T) {
	server, macros := newMacroTestServer(t)
	steps := []map[string]interface{}{{"config": map[string]interface{}{"id": "5"}}}

	response, err := server.CreateMacro(context.Background(), gen.CreateMacroRequestObject{
		Body: &gen.Macro{Name: "Broken", Steps: &steps},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := response.(gen.CreateMacro400JSONResponse); !ok {
		t.Fatalf("expected 400 response, got %T", response)
	}
	list, err := macros.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 0 {
		t.Fatalf("macro should not have been created: %#v", list)
	}
}

func TestUpdateMacroReplacesStepsOnlyWhenProvided(t *testing.T) {
	server, macros := newMacroTestServer(t)
	original := []map[string]interface{}{macroStep("equipment", map[string]interface{}{"id": "1", "on": true})}
	response, err := server.CreateMacro(context.Background(), gen.CreateMacroRequestObject{
		Body: &gen.Macro{Name: "Feed", Steps: &original},
	})
	if err != nil {
		t.Fatal(err)
	}
	id := *response.(gen.CreateMacro200JSONResponse).Id

	// A rename without steps keeps the existing ones.
	if _, err := server.UpdateMacro(context.Background(), gen.UpdateMacroRequestObject{
		Id: id, Body: &gen.Macro{Name: "Feed 2"},
	}); err != nil {
		t.Fatal(err)
	}
	stored, err := macros.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Name != "Feed 2" || len(stored.Steps) != 1 {
		t.Fatalf("rename should keep steps: %#v", stored)
	}

	// Providing steps replaces them.
	replacement := []map[string]interface{}{
		macroStep("equipment", map[string]interface{}{"id": "2", "on": false}),
		macroStep("wait", map[string]interface{}{"duration": 10}),
	}
	update, err := server.UpdateMacro(context.Background(), gen.UpdateMacroRequestObject{
		Id: id, Body: &gen.Macro{Name: "Feed 2", Steps: &replacement},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := update.(gen.UpdateMacro200JSONResponse); !ok {
		t.Fatalf("expected 200 response, got %T", update)
	}
	stored, err = macros.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if len(stored.Steps) != 2 {
		t.Fatalf("steps were not replaced: %#v", stored.Steps)
	}
}

func TestMissingUsageIsNotAnAuthenticationFailure(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	ato, err := atoModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	temp, err := temperatureModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Temperature: temp, ATO: ato})
	ctx := context.Background()
	a, err := s.GetATOUsage(ctx, gen.GetATOUsageRequestObject{Id: "missing"})
	if _, ok := a.(gen.GetATOUsage404JSONResponse); !ok || err != nil {
		t.Errorf("missing ATO history: %T %v", a, err)
	}
	v, err := s.GetTemperatureUsage(ctx, gen.GetTemperatureUsageRequestObject{Id: "missing"})
	if _, ok := v.(gen.GetTemperatureUsage404JSONResponse); !ok || err != nil {
		t.Errorf("missing temperature history: %T %v", v, err)
	}
}

func TestTemperatureReadErrors(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	temp, err := temperatureModule.New(false, con)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	req := gen.ReadTemperatureSensorRequestObject{Id: "missing"}
	s := NewReefPiServer(ServerConfig{})
	v, err := s.ReadTemperatureSensor(ctx, req)
	if _, ok := v.(gen.ReadTemperatureSensor503JSONResponse); !ok || err != nil {
		t.Fatalf("unavailable temperature subsystem: %T %v", v, err)
	}
	s.temperature = temp
	v, err = s.ReadTemperatureSensor(ctx, req)
	if _, ok := v.(gen.ReadTemperatureSensor404JSONResponse); !ok || err != nil {
		t.Fatalf("missing temperature controller: %T %v", v, err)
	}

	if err := temp.Setup(); err != nil {
		t.Fatal(err)
	}
	tc := &temperatureModule.TC{Name: "Offline", Sensor: "missing-test-probe", Period: 60}
	if err := temp.Create(tc); err != nil {
		t.Fatal(err)
	}
	req.Id = tc.ID
	v, err = s.ReadTemperatureSensor(ctx, req)
	if _, ok := v.(gen.ReadTemperatureSensor503JSONResponse); !ok || err != nil {
		t.Fatalf("disconnected sensor: %T %v", v, err)
	}
}

func TestReadPhProbeErrors(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	s := &ReefPiServer{}
	check := func(id string, want int) {
		t.Helper()
		r, err := s.ReadPhProbe(context.Background(), gen.ReadPhProbeRequestObject{Id: id})
		if err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		if err := r.VisitReadPhProbeResponse(rec); err != nil {
			t.Fatal(err)
		}
		if rec.Code != want {
			t.Fatalf("got %d, want %d: %s", rec.Code, want, rec.Body)
		}
	}
	check("1", 503)
	s.ph = phModule.New(false, c)
	if err := s.ph.Setup(); err != nil {
		t.Fatal(err)
	}
	check("missing", 404)
	if err := s.ph.Create(phModule.Probe{Name: "probe", Period: 5, AnalogInput: "missing"}); err != nil {
		t.Fatal(err)
	}
	check("1", 503)
}

// Errors other than authentication used to answer 401, which the UI shows
// as "Authentication failure" (#3558).
func TestErrorsAreNotAuthenticationFailures(t *testing.T) {
	ctx := context.Background()
	none := NewReefPiServer(ServerConfig{})
	if r, err := none.ListMacros(ctx, gen.ListMacrosRequestObject{}); err != nil {
		t.Fatal(err)
	} else if _, ok := r.(gen.ListMacros503JSONResponse); !ok {
		t.Errorf("macros not loaded: %T", r)
	}
	if r, err := none.DeleteLight(ctx, gen.DeleteLightRequestObject{Id: "1"}); err != nil {
		t.Fatal(err)
	} else if _, ok := r.(gen.DeleteLight503JSONResponse); !ok {
		t.Errorf("lighting not loaded: %T", r)
	}
	if r, err := none.ListDrivers(ctx, gen.ListDriversRequestObject{}); err != nil {
		t.Fatal(err)
	} else if _, ok := r.(gen.ListDrivers503JSONResponse); !ok {
		t.Errorf("drivers not loaded: %T", r)
	}

	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	macros, err := macroModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := macros.Setup(); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Macro: macros})
	// A closed store fails every read with an error that is not "not found".
	con.Store().Close()
	if r, err := s.ListMacros(ctx, gen.ListMacrosRequestObject{}); err != nil {
		t.Fatal(err)
	} else if _, ok := r.(gen.ListMacros500JSONResponse); !ok {
		t.Errorf("storage failure on list: %T", r)
	}
	if r, err := s.RunMacro(ctx, gen.RunMacroRequestObject{Id: "1"}); err != nil {
		t.Fatal(err)
	} else if _, ok := r.(gen.RunMacro500JSONResponse); !ok {
		t.Errorf("storage failure on run: %T", r)
	}
}
