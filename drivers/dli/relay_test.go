package dli

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

func TestRelayWriteSendsWantedStateInBothRequests(t *testing.T) {
	var bodies []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		bodies = append(bodies, string(b))
		if r.Header.Get("Authorization") == "" {
			w.Header().Set("WWW-Authenticate", `Digest realm="dli", nonce="n", opaque="o"`)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()

	r := &Relay{channel: 2, config: Config{addr: strings.TrimPrefix(srv.URL, "http://"), username: "u", password: "p"}, state: true}
	if err := r.Write(false); err != nil {
		t.Fatal(err)
	}
	if len(bodies) != 2 || bodies[0] != "value=false" || bodies[1] != "value=false" || written(t, r) {
		t.Fatalf("bodies %q, state %v", bodies, written(t, r))
	}
}

// written returns the state a latch-only output last wrote. Such a driver
// cannot ask the device, so LastState must say so.
func written(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if !errors.Is(err, hal.ErrStateNotReported) {
		t.Fatalf("LastState error = %v, want ErrStateNotReported", err)
	}
	return on
}
