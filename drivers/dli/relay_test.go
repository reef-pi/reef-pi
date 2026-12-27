package dli

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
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
	if len(bodies) != 2 || bodies[0] != "value=false" || bodies[1] != "value=false" || r.LastState() {
		t.Fatalf("bodies %q, state %v", bodies, r.LastState())
	}
}
