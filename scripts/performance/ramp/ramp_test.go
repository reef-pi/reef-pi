package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/reef-pi/reef-pi/controller/api/gen"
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

func TestCancelledArrival(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r := stage(ctx, 10, 1, time.Second, func(int) error { cancel(); return nil }, nil)
	if r.Sent != 1 || r.Cancelled != 9 || r.Dropped != 9 || r.pass(Profile{LossPct: 100, LimitMS: 500}) {
		t.Fatal(r)
	}
}

func TestTrialCSV(t *testing.T) {
	in := strings.NewReader(`{"Rate":20,"Trial":"mixed-1","Late":2,"Busy":3,"Cancelled":4,"Expired":5,"Samples":[{}]}`)
	var b strings.Builder
	if err := report(in, &b, ""); err != nil || !strings.Contains(b.String(), ",2,3,4,5,mixed-1") {
		t.Fatal(err, b.String())
	}
}

func TestOnlyLabCounts(t *testing.T) {
	g := graph{
		equipment: []gen.Equipment{{Name: nameAt(0)}, {Name: "Return"}},
		timers:    []gen.TimerJob{{Name: nameAt(0) + " A"}, {Name: nameAt(0) + " B"}, {Name: "Other"}},
		macros:    []gen.Macro{{Name: nameAt(0) + " flush"}, {Name: "Other"}},
	}
	if got := g.tagged(); got != (counts{1, 2, 1}) {
		t.Fatal(got)
	}
}

func TestCompositeRejectsPartialInventoryBeforeWrites(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" {
			t.Errorf("unexpected %s", r.Method)
		}
		w.Write([]byte("[]"))
	}))
	defer srv.Close()
	if err := client(srv.URL, "").composite(context.Background(), 0, t.TempDir(), 0, 8); err != unsafeGraph {
		t.Fatal(err)
	}
}

func TestAgentBudgetAfterSignIn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		err := runAgent(context.Background(), func() error {
			// Simulate waiting at the terminal, then a slow successful sign-in.
			time.Sleep(5 * time.Minute)
			time.Sleep(60*time.Second - 260*time.Millisecond)
			return nil
		}, func(ctx context.Context) error {
			r := stage(ctx, 20, 4, 20*time.Second, func(int) error { return nil }, nil)
			if r.Completed != 400 || r.Cancelled != 0 {
				t.Fatalf("completed=%d cancelled=%d elapsed=%v", r.Completed, r.Cancelled, r.Elapsed)
			}
			deadline, ok := ctx.Deadline()
			if !ok || time.Until(deadline) != 340*time.Second {
				t.Fatal("expected a fresh six-minute budget")
			}
			return ctx.Err()
		})
		if err != nil {
			t.Fatal(err)
		}
	})
}

func TestAgentRespectsParentCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	err := runAgent(ctx, func() error { cancel(); return nil }, func(context.Context) error { t.Fatal("started cancelled workload"); return nil })
	if err != context.Canceled {
		t.Fatal(err)
	}
}
