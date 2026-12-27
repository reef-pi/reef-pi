package daemon

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// dbRoutesSubsystem stands in for the system module's admin and pprof
// routes, which the composition fixture does not load.
type dbRoutesSubsystem struct{ apiLoadCountingSubsystem }

func (s *dbRoutesSubsystem) LoadAPI(r chi.Router) {
	ok := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }
	r.Get("/api/admin/reef-pi.db", ok)
	r.Post("/api/admin/reef-pi.db", ok)
	// Stand-ins for the generated admin routes, which need the system module.
	for _, action := range []string{"poweroff", "reboot", "reload", "upgrade"} {
		r.Post("/api/admin/"+action, ok)
	}
	r.HandleFunc("/debug/pprof/", ok)
	r.Post("/api/dev/smoke/reset", ok)
}

func TestAPITokenFlowThroughServerHandler(t *testing.T) {
	r := newHTTPCompositionTestReefPi(t)
	r.subsystems.Load("db-routes", &dbRoutesSubsystem{})
	handler := r.serverHandler()

	send := func(method, path, body string, header map[string]string, cookies []*http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		for k, v := range header {
			req.Header.Set(k, v)
		}
		for _, c := range cookies {
			req.AddCookie(c)
		}
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		return rr
	}

	signIn := send("POST", "/auth/signin", `{"user":"reef-pi","password":"reef-pi"}`, nil, nil)
	if signIn.Code != http.StatusOK {
		t.Fatalf("sign in failed: %d", signIn.Code)
	}
	session := signIn.Result().Cookies()

	created := send("POST", "/api/tokens", `{"name":"ha"}`, nil, session)
	if created.Code != http.StatusOK {
		t.Fatalf("expected a session to create a token, got %d: %s", created.Code, created.Body.String())
	}
	var token struct {
		ID    string `json:"id"`
		Token string `json:"token"`
	}
	if err := json.Unmarshal(created.Body.Bytes(), &token); err != nil {
		t.Fatal(err)
	}
	bearer := map[string]string{"Authorization": "Bearer " + token.Token}

	me := send("GET", "/api/me", "", bearer, nil)
	if me.Code != http.StatusOK {
		t.Fatalf("expected the token to reach the API, got %d", me.Code)
	}
	if me.Header().Get("Set-Cookie") != "" {
		t.Fatal("a token request must not get a session cookie")
	}
	if rr := send("GET", "/api/me", "", nil, nil); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected no credentials to be refused, got %d", rr.Code)
	}

	// A token cannot manage tokens or change the password.
	for _, c := range []struct{ method, path, body string }{
		{"GET", "/api/tokens", ""},
		{"POST", "/api/tokens", `{"name":"more"}`},
		{"DELETE", "/api/tokens/" + token.ID, ""},
		{"POST", "/api/credentials", `{"user":"x","password":"y"}`},
		// The export holds the cookie signing keys and the import replaces
		// credentials and tokens: either would turn a token into a session.
		{"GET", "/api/admin/reef-pi.db", ""},
		{"POST", "/api/admin/reef-pi.db", ""},
		// Admin actions and saving settings could make the controller
		// unreachable, for example by moving its listen address.
		{"POST", "/api/admin/poweroff", ""},
		{"POST", "/api/admin/reboot", ""},
		{"POST", "/api/admin/reload", ""},
		{"POST", "/api/admin/upgrade", `{"version":"1.0"}`},
		{"POST", "/api/settings", `{"address":"127.0.0.1:1"}`},
		// Saving telemetry keeps the stored secrets, so a new host would get them.
		{"POST", "/api/telemetry", `{"mailer":{"server":"attacker.example"}}`},
		{"POST", "/api/telemetry/test_message", ""},
		// pprof, when enabled, is mounted in the same authenticated group.
		{"GET", "/debug/pprof/", ""},
		// The dev-mode reset wipes most of the configuration.
		{"POST", "/api/dev/smoke/reset", ""},
	} {
		if rr := send(c.method, c.path, c.body, bearer, nil); rr.Code != http.StatusForbidden {
			t.Fatalf("expected %s %s with a token to be forbidden, got %d", c.method, c.path, rr.Code)
		}
	}

	// Reading the telemetry config (secrets masked) stays open to tokens.
	// The fixture saves none, so the handler may answer 404: what matters is
	// that auth let it through.
	if rr := send("GET", "/api/telemetry", "", bearer, nil); rr.Code == http.StatusUnauthorized || rr.Code == http.StatusForbidden {
		t.Fatalf("expected a token to read the telemetry config, got %d", rr.Code)
	}

	// Reading settings stays open to tokens. The fixture saves no settings,
	// so the handler answers 404; what matters is that auth let it through.
	if rr := send("GET", "/api/settings", "", bearer, nil); rr.Code == http.StatusUnauthorized || rr.Code == http.StatusForbidden {
		t.Fatalf("expected a token to read settings, got %d", rr.Code)
	}

	if rr := send("GET", "/api/admin/reef-pi.db", "", nil, session); rr.Code != http.StatusOK {
		t.Fatalf("expected a session to export the database, got %d", rr.Code)
	}

	if rr := send("DELETE", "/api/tokens/"+token.ID, "", nil, session); rr.Code != http.StatusOK {
		t.Fatalf("expected a session to revoke the token, got %d", rr.Code)
	}
	if rr := send("GET", "/api/me", "", bearer, nil); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected a revoked token to be refused, got %d", rr.Code)
	}
}

func TestCORSPreflightIsAnsweredBeforeAuthentication(t *testing.T) {
	r := newHTTPCompositionTestReefPi(t)
	r.settings.CORS = true
	handler := r.serverHandler()

	req := httptest.NewRequest("OPTIONS", "/api/equipment", nil)
	req.Header.Set("Origin", "http://dashboard.local")
	req.Header.Set("Access-Control-Request-Method", "GET")
	req.Header.Set("Access-Control-Request-Headers", "authorization")
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	if rr.Code != http.StatusNoContent {
		t.Fatalf("expected the preflight to get %d, got %d", http.StatusNoContent, rr.Code)
	}
	if got := rr.Header().Get("Access-Control-Allow-Headers"); !bytes.Contains([]byte(got), []byte("Authorization")) {
		t.Fatalf("expected Authorization to be allowed explicitly, got %q", got)
	}

	// A plain request without credentials is still refused.
	assertHTTPStatus(t, handler, "GET", "/api/equipment", nil, http.StatusUnauthorized)

	// Sign-in stays closed to other origins, so a page on another site
	// cannot read whether a password guess worked.
	req = httptest.NewRequest("OPTIONS", "/auth/signin", nil)
	req.Header.Set("Origin", "http://evil.example")
	req.Header.Set("Access-Control-Request-Method", "POST")
	req.Header.Set("Access-Control-Request-Headers", "content-type")
	rr = httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	if rr.Code == http.StatusNoContent || rr.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("expected no CORS preflight answer for /auth/signin, got %d with %q", rr.Code, rr.Header().Get("Access-Control-Allow-Origin"))
	}
	req = httptest.NewRequest("POST", "/auth/signin", bytes.NewBufferString(`{"user":"reef-pi","password":"wrong"}`))
	req.Header.Set("Origin", "http://evil.example")
	rr = httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	if got := rr.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("expected no CORS header on a sign-in reply, got %q", got)
	}
}
