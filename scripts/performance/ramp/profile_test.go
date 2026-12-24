package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRejectNonFixtureProfiles(t *testing.T) {
	if e := client("http://127.0.0.1:80", "").capture(t.TempDir(), "before", "heap"); e != unsafeGraph {
		t.Fatal(e)
	}
}
func TestSimulationRequiresOff(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/equipment" {
			w.Write([]byte(`[{"name":"Simulation circulation","on":true}]`))
			return
		}
		w.Write([]byte(`[{"enable":false}]`))
	}))
	defer s.Close()
	if e := client(s.URL, "").checkSimulation(); e != unsafeGraph {
		t.Fatal(e)
	}
}
