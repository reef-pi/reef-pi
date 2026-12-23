package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestBlockedEndpoint(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { <-release; w.Write([]byte("[]")) }))
	defer srv.Close()
	a := client(srv.URL, "")
	result := stage(context.Background(), 20, 1, time.Second, func(i int) error {
		var rows []any
		return a.call("GET", "equipment", nil, &rows)
	}, func() { close(release) })
	if result.Scheduled != 20 || result.Sent != 1 || result.Dropped != 19 || result.Completed != 1 || result.OfferedMS[0] < 850 {
		t.Fatal(result)
	}
}
func TestBounded(t *testing.T) {
	for _, p := range []Profile{{}, {Rates: []int{5, 4}, Inflight: 2, Seconds: 1}, {Rates: []int{1}, Inflight: 100, Seconds: 1}} {
		if p.valid() {
			t.Fatal("accepted invalid profile")
		}
	}
}
func TestRefusePhysical(t *testing.T) {
	if safeDriver("rpi", map[string]any{"Path": "a"}, "a") || safeDriver("file-digital", map[string]any{"Path": "b"}, "a") {
		t.Fatal("unsafe mapping")
	}
}

func TestIndependentPulses(t *testing.T) {
	if !validEdges([]string{"1", "0", "1", "0"}, 2) || validEdges([]string{"1", "1", "0", "0"}, 2) || validEdges([]string{"1"}, 1) {
		t.Fatal("edge validation")
	}
}
func TestResponseAccounting(t *testing.T) {
	r := stage(context.Background(), 20, 2, time.Second, func(i int) error {
		switch i % 4 {
		case 0:
			return wrong
		case 1:
			return context.DeadlineExceeded
		case 2:
			return context.Canceled
		}
		return nil
	}, nil)
	if r.Scheduled != r.Sent+r.Dropped || r.Sent != r.Completed+r.Timeouts+r.Wrong+r.Errors || r.Errors*r.Wrong*r.Timeouts*r.Completed == 0 {
		t.Fatal(r)
	}
}
func TestStrictTarget(t *testing.T) {
	for _, h := range []host{{}, {Address: "127.0.0.1", Disposable: true}, {Address: "192.0.2.1", Disposable: true}} {
		if _, e := h.ssh(); e == nil {
			t.Fatal("unexpected target accepted")
		}
	}
}
func TestMeter(t *testing.T) {
	v := 1.25
	samples := []reading{{10, &v}}
	if got, e := peak(samples, 11, 15); e != nil || got != "" {
		t.Fatal(got, e)
	}
	if got, e := peak(samples, 10, 15); e != nil || got != "1.25" {
		t.Fatal(got, e)
	}
}

func TestChangedDashboardIsWrong(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/dashboard" {
			w.Write([]byte(`{"grid_details":[]}`))
			return
		}
		w.Write([]byte(`[{"id":"1"}]`))
	}))
	defer srv.Close()
	a := client(srv.URL, "")
	q, err := a.workload()
	if err != nil || q(3) != nil {
		t.Fatal("baseline failed", err)
	}
	changed := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"grid_details":[[]]}`))
	}))
	defer changed.Close()
	a.base = changed.URL
	if q(3) != wrong {
		t.Fatal("missed dashboard mutation")
	}
}
func TestLoginDoesNotFollowRedirect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/auth/signin" {
			t.Error("followed redirect")
		}
		http.Redirect(w, r, "/forbidden", 302)
	}))
	defer srv.Close()
	if client(srv.URL, "").login("", "") == nil {
		t.Fatal("accepted redirect")
	}
}
