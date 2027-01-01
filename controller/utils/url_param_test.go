package utils

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestURLParamDecodesWhatChiLeavesEncoded(t *testing.T) {
	cases := map[string]string{
		// Go keeps RawPath: the quotes are not encoded the way Go would.
		"/x/a%20b's": "a b's",
		// Go drops RawPath: chi matches on the decoded path already.
		"/x/a%20b%27s": "a b's",
		"/x/plain":     "plain",
		// A literal '%' in an id is decoded once, not twice.
		"/x/100%2525": "100%25",
	}
	for path, want := range cases {
		var got string
		router := chi.NewRouter()
		router.Get("/x/{id}", func(_ http.ResponseWriter, r *http.Request) { got = URLParam(r, "id") })
		router.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
		if got != want {
			t.Errorf("%s: got %q, want %q", path, got, want)
		}
	}
}
