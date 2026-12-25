package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/reef-pi/reef-pi/controller/api/gen"
)

// provisioner mimics how a controller stores fixture records. Builds before
// reef-pi#3466 add an outlet with each driver; later builds leave a pin that is
// both a digital output and a PWM channel for the user to assign.
func provisioner(t *testing.T, auto bool) (*api, map[string][]map[string]any) {
	store := map[string][]map[string]any{"drivers": {}, "outlets": {}, "equipment": {}, "timers": {}, "macros": {}}
	add := func(route string, row map[string]any) string {
		id := strconv.Itoa(len(store[route]) + 1)
		row["id"] = id
		store[route] = append(store[route], row)
		return id
	}
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		route := filepath.Base(r.URL.Path)
		if r.Method == "GET" {
			json.NewEncoder(w).Encode(store[route])
			return
		}
		var row map[string]any
		if r.Method != "PUT" || json.NewDecoder(r.Body).Decode(&row) != nil {
			w.WriteHeader(400)
			return
		}
		if route == "drivers" {
			row["parameters"] = row["config"]
			if err := os.WriteFile(row["config"].(map[string]any)["Path"].(string), []byte("0"), 0600); err != nil {
				t.Error(err)
			}
		}
		id := add(route, row)
		if route == "drivers" && auto {
			add("outlets", map[string]any{"name": row["name"].(string) + "-0", "driver": id, "pin": 0, "reverse": false})
		}
	}))
	t.Cleanup(s.Close)
	return client(s.URL, "x=y"), store
}

func TestSetupWithAndWithoutAutomaticOutlets(t *testing.T) {
	for name, auto := range map[string]bool{"automatic": true, "manual": false} {
		t.Run(name, func(t *testing.T) {
			a, store := provisioner(t, auto)
			dir := t.TempDir()
			for range 2 { // the second pass must find everything and add nothing
				if err := a.setup(dir, uint32(os.Getuid()), 3, true); err != nil {
					t.Fatal(err)
				}
				for _, route := range []string{"drivers", "outlets", "equipment"} {
					if len(store[route]) != 3 {
						t.Errorf("%d %s, want 3", len(store[route]), route)
					}
				}
			}
			for i, o := range store["outlets"] {
				if o["name"] != nameAt(i)+"-0" || o["driver"] != store["drivers"][i]["id"] {
					t.Error("wrong outlet", o)
				}
			}
		})
	}
}

func TestSetupRefusesDriverLeftWithoutOutlet(t *testing.T) {
	a, store := provisioner(t, false)
	dir := t.TempDir()
	if err := a.call("PUT", "drivers", gen.Driver{Name: nameAt(0), Type: "file-digital", Config: map[string]string{"Path": stateFile(dir, 0)}}, nil); err != nil {
		t.Fatal(err)
	}
	if err := a.setup(dir, uint32(os.Getuid()), 1, true); err == nil || len(store["outlets"]) != 0 {
		t.Fatal("adopted a driver it did not create", err, store["outlets"])
	}
}
