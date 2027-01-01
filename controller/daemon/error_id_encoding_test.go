package daemon

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// An alert id has spaces and quotes. Browsers encode the spaces but not the
// quotes, which makes Go keep the encoded path, and chi then matched the
// still-encoded id: the delete answered 200 and removed nothing.
func TestDeleteErrorWithAnAlertIDAsBrowsersSendIt(t *testing.T) {
	r := newHTTPCompositionTestReefPi(t)
	if err := r.setUpErrorBucket(); err != nil {
		t.Fatal(err)
	}
	router := chi.NewRouter()
	router.Get("/api/errors/{id}", r.getError)
	router.Delete("/api/errors/{id}", r.deleteError)

	const id = "alert:temperature sensor 'Agua' is below acceptable range"
	for _, path := range []string{
		// What the web UI sends: apiPath puts the id in the path as it is,
		// and the browser encodes the spaces but not the quotes.
		"/api/errors/alert:temperature%20sensor%20'Agua'%20is%20below%20acceptable%20range",
		// Fully encoded, as other clients send it.
		"/api/errors/alert:temperature%20sensor%20%27Agua%27%20is%20below%20acceptable%20range",
	} {
		if err := r.LogError(id, "temperature sensor 'Agua' is below acceptable range"); err != nil {
			t.Fatal(err)
		}
		get := httptest.NewRecorder()
		router.ServeHTTP(get, httptest.NewRequest(http.MethodGet, path, nil))
		if get.Code != http.StatusOK {
			t.Fatalf("GET %s: status %d, body %s", path, get.Code, get.Body)
		}
		del := httptest.NewRecorder()
		router.ServeHTTP(del, httptest.NewRequest(http.MethodDelete, path, nil))
		if del.Code != http.StatusOK {
			t.Fatalf("DELETE %s: status %d, body %s", path, del.Code, del.Body)
		}
		if _, err := r.GetError(id); err == nil {
			t.Fatalf("DELETE %s left the error in place", path)
		}
	}
}
