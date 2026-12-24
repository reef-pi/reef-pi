package main

import (
	"context"
	"encoding/json"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNativeInstall(t *testing.T) {
	for _, mode := range []string{"dry", "reserved", "inlet", "used", "apply", "reversed", "output-high", "unconfirmed"} {
		t.Run(mode, func(t *testing.T) {
			var outlets []gen.Outlet
			var equipment []gen.Equipment
			writes := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == "PUT" {
					writes++
					switch r.URL.Path {
					case "/api/outlets":
						var o gen.Outlet
						if json.NewDecoder(r.Body).Decode(&o) != nil || o.Driver != "rpi" || *o.Pin != 17 || *o.Reverse {
							t.Error("unsafe outlet")
						}
						o.Id = new("7")
						if mode == "reversed" {
							o.Reverse = new(true)
						}
						outlets = append(outlets, o)
					case "/api/equipment":
						var e gen.Equipment
						if json.NewDecoder(r.Body).Decode(&e) != nil || e.Outlet != "7" || *e.On || !*e.StayOffOnBoot {
							t.Error("unsafe equipment")
						}
						e.Id = new("8")
						equipment = append(equipment, e)
					default:
						t.Error("unexpected write")
					}
					return
				}
				switch r.URL.Path {
				case "/api/inlets":
					if mode == "inlet" {
						w.Write([]byte(`[{"driver":"rpi","pin":17}]`))
						return
					}
				case "/api/outlets":
					json.NewEncoder(w).Encode(outlets)
					return
				case "/api/equipment":
					json.NewEncoder(w).Encode(equipment)
					return
				}
				w.Write([]byte("[]"))
			}))
			defer srv.Close()
			pin := 17
			if mode == "reserved" {
				pin = 10
			}
			err := client(srv.URL, "").installNative(context.Background(), pin, mode != "unconfirmed", mode != "dry", func(driven bool) bool { return mode != "used" && (!driven || mode != "output-high") })
			expected := map[string]int{"apply": 2, "reversed": 1, "output-high": 2}[mode]
			if writes != expected || (err == nil) != (mode == "dry" || mode == "apply") {
				t.Fatalf("writes %d, err %v", writes, err)
			}
		})
	}
}
