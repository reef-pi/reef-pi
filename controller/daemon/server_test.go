package daemon

import (
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestStartAPIServerReportsBusyPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if _, err := startAPIServer(ln.Addr().String(), false, http.NotFoundHandler()); err == nil {
		t.Fatal("expected an error when the port is already in use")
	}

	srv, err := startAPIServer("127.0.0.1:0", false, http.NotFoundHandler())
	if err != nil {
		t.Fatal(err)
	}
	if srv.ReadHeaderTimeout == 0 || srv.IdleTimeout == 0 {
		t.Fatal("expected header and idle timeouts on the API server")
	}
	if err := srv.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestLimitRequestBodies(t *testing.T) {
	var readErr error
	handler := limitRequestBodies(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		_, readErr = io.Copy(io.Discard, req.Body)
	}))

	big := bytes.Repeat([]byte("a"), maxRequestBody+1)
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/api/equipment", bytes.NewReader(big)))
	if readErr == nil {
		t.Fatal("expected a body over the JSON limit to be cut off")
	}

	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, dbImportPath, bytes.NewReader(big)))
	if readErr != nil {
		t.Fatalf("expected a database import of that size to be accepted, got %v", readErr)
	}
}

func TestCacheHashedAssets(t *testing.T) {
	handler := cacheHashedAssets(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	for path, cached := range map[string]bool{
		"/js/vendor.Bx3k9QaZ.js":      true,
		"/css/home.D4aF_e-1.css":      true,
		"/fonts/inter.AbCdEfGh.woff2": true,
		"/favicon.png":                false,
		"/js/app.js":                  false,
	} {
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, httptest.NewRequest(http.MethodGet, path, nil))
		got := strings.Contains(rr.Header().Get("Cache-Control"), "immutable")
		if got != cached {
			t.Errorf("%s: immutable cache = %t, want %t", path, got, cached)
		}
	}
}
