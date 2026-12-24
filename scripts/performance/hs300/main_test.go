package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/drivers/tplink"
)

type fake struct{ fail bool }

func (f *fake) Read(_ map[string]string) (map[string]tplink.HS300Realtime, error) {
	if f.fail {
		return nil, errors.New("offline")
	}
	return map[string]tplink.HS300Realtime{"02": {Current: 250, Voltage: 120000, Power: 3000, Total: 2}}, nil
}
func TestScrape(t *testing.T) {
	f := new(fake)
	c := &collector{reader: f, boards: []mapping{{"pi4", "02", "private"}}}
	c.poll()
	srv := httptest.NewServer(handler(c))
	defer srv.Close()
	get := func() string {
		resp, e := http.Get(srv.URL + "/metrics")
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return string(b)
	}
	s := get()
	if path, err := exec.LookPath("promtool"); err == nil {
		cmd := exec.Command(path, "check", "metrics")
		cmd.Stdin = strings.NewReader(s)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v %s", err, out)
		}
		t.Log("promtool accepted fixture")
	}
	for _, v := range []string{"amperes", "volts", "watts", "joules", " 0.25\n", " 120\n", " 3\n", " 7200\n"} {
		if !strings.Contains(s, v) {
			t.Fatal(s)
		}
	}
	if strings.Contains(s, "private") {
		t.Fatal(s)
	}
	c.mu.Lock()
	c.at = c.at.Add(-time.Minute)
	c.mu.Unlock()
	if strings.Contains(get(), "watts") {
		t.Fatal("stale")
	}
	f.fail = true
	c.poll()
	if s = get(); strings.Contains(s, "watts") || !strings.Contains(s, "success 0") {
		t.Fatal(s)
	}
}

func TestConfig(t *testing.T) {
	m := mapping{"pi4", "02", "lab"}
	cfg := config{"10.0.0.1:9999", []mapping{m}}
	if !cfg.valid() {
		t.Fatal("private mapping rejected")
	}
	for _, bad := range []mapping{{"pi5", "02", "two"}, {"pi4", "01", "two"}, {"bad label", "01", "two"}, {"pi5", "", "two"}, {"pi5", "01", ""}} {
		cfg.Outlets = []mapping{m, bad}
		if cfg.valid() {
			t.Fatal("invalid mapping accepted")
		}
	}
	cfg.Outlets = []mapping{m}
	cfg.Address = "example.invalid:9999"
	if cfg.valid() {
		t.Fatal("non-private address")
	}
}
