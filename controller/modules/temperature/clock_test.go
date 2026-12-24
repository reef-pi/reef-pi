package temperature

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
)

func TestRestoreControllerWallTime(t *testing.T) {
	var u controller.Observation
	if err := json.Unmarshal([]byte(`{"time":"Dec-15-12:00, 2026","value":74.2}`), &u); err != nil {
		t.Fatal(err)
	}
	zone := time.FixedZone("west", -8*3600)
	u = restoreObservation(u, zone)
	if u.TimeMS != time.Date(2026, 12, 15, 20, 0, 0, 0, time.UTC).UnixMilli() {
		t.Fatal(u)
	}
	u.TimeMS += 12345
	wire, err := json.Marshal(u)
	if err != nil {
		t.Fatal(err)
	}
	var round controller.Observation
	if err = json.Unmarshal(wire, &round); err != nil {
		t.Fatal(err)
	}
	round = restoreObservation(round, time.UTC)
	if time.Time(round.Time).UnixMilli() != u.TimeMS {
		t.Fatal(round)
	}
	rolled, _ := round.Rollup(round)
	if rolled.(controller.Observation).TimeMS != u.TimeMS {
		t.Fatal(rolled)
	}
}
