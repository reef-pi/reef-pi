package utils

import (
	"net/http"
	"net/url"

	"github.com/go-chi/chi/v5"
)

// URLParam returns the route parameter key, decoded.
//
// chi matches routes on r.URL.RawPath when it is set, and then returns the
// parameter still percent-encoded. Go sets RawPath when the client encoded the
// path differently from Go's default, which browsers do for ids such as
// "alert:temperature sensor 'Agua' is below acceptable range": they encode the
// spaces but not the quotes. Without decoding, such an id matches nothing.
// When RawPath is empty chi has already matched on the decoded path, so the
// value is returned as it is, and an id with a literal '%' stays intact.
func URLParam(r *http.Request, key string) string {
	v := chi.URLParam(r, key)
	if r.URL.RawPath == "" {
		return v
	}
	decoded, err := url.PathUnescape(v)
	if err != nil {
		return v
	}
	return decoded
}
