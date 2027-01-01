package api

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	temperatureModule "github.com/reef-pi/reef-pi/controller/modules/temperature"
)

// currentReadingBody is the JSON GET /api/tcs/{id}/current_reading sends.
func currentReadingBody(t *testing.T, s *ReefPiServer, id string) map[string]interface{} {
	t.Helper()
	resp, err := s.GetCurrentTemperature(context.Background(), gen.GetCurrentTemperatureRequestObject{Id: id})
	if err != nil {
		t.Fatal(err)
	}
	ok, isOK := resp.(gen.GetCurrentTemperature200JSONResponse)
	if !isOK {
		t.Fatalf("expected 200 response, got %#v", resp)
	}
	rec := httptest.NewRecorder()
	if err := ok.VisitGetCurrentTemperatureResponse(rec); err != nil {
		t.Fatal(err)
	}
	var body map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode %q: %v", rec.Body.String(), err)
	}
	return body
}

// reef-pi 6.0 answered {"temperature": v}, and the Home Assistant integration
// reads that field; 7.0-rc1 answered {"value": v}. Both must be sent, and with
// the reading itself, also when it is 0.
func TestCurrentTemperatureKeepsTheFieldOf60(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	temp, err := temperatureModule.New(true, con)
	if err != nil {
		t.Fatal(err)
	}
	if err := temp.Setup(); err != nil {
		t.Fatal(err)
	}
	tc := &temperatureModule.TC{Name: "Tank", Sensor: "28-devmodeenable", Period: 60}
	if err := temp.Create(tc); err != nil {
		t.Fatal(err)
	}
	s := NewReefPiServer(ServerConfig{Temperature: temp})

	before := currentReadingBody(t, s, tc.ID)
	if before["temperature"] != 0.0 || before["value"] != 0.0 {
		t.Fatalf("before the first reading: got %v, want temperature and value 0", before)
	}

	tc.Enable = true
	if _, err := temp.Check(tc); err != nil {
		t.Fatal(err)
	}
	want, err := temp.CurrentReading(tc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if want == 0 {
		t.Fatal("the dev mode sensor gave no reading")
	}
	after := currentReadingBody(t, s, tc.ID)
	if after["temperature"] != want || after["value"] != want {
		t.Fatalf("got %v, want temperature and value %v", after, want)
	}
	if len(after) != 2 {
		t.Fatalf("unexpected fields: %v", after)
	}
}
