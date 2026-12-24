package system

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestLocalProfiles(t *testing.T) {
	for _, name := range []string{"heap", "goroutine", "allocs", "mutex", "block"} {
		for _, tc := range []struct {
			enabled, dev, local bool
			want                int
		}{{true, true, true, 200}, {false, true, true, 404}, {true, false, true, 404}, {true, true, false, 404}} {
			r := chi.NewRouter()
			c := Controller{config: Config{Pprof: tc.enabled, DevMode: tc.dev}}
			c.LoadAPI(r)
			req := httptest.NewRequest("GET", "/debug/pprof/"+name+"?debug=1", nil)
			req.RemoteAddr = "127.0.0.1:9876"
			ip := net.IPv4(127, 0, 0, 1)
			if !tc.local {
				ip = net.IPv4(192, 0, 2, 1)
			}
			req = req.WithContext(context.WithValue(req.Context(), http.LocalAddrContextKey, &net.TCPAddr{IP: ip}))
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("%s %+v got %d", name, tc, rec.Code)
			}
		}
	}
}
