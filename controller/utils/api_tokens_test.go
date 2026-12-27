package utils

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/reef-pi/reef-pi/controller/storage"
)

func testTokenManager(t *testing.T) (storage.Store, *tokenManager) {
	t.Helper()
	store, err := storage.NewStore(filepath.Join(t.TempDir(), "tokens.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	m, err := newTokenManager(store, TokenBucket)
	if err != nil {
		t.Fatal(err)
	}
	return store, m
}

func TestTokenCreateValidateListDelete(t *testing.T) {
	store, m := testTokenManager(t)

	created, err := m.Create("  home-assistant ")
	if err != nil {
		t.Fatal(err)
	}
	if created.Name != "home-assistant" {
		t.Fatalf("expected the name to be trimmed, got %q", created.Name)
	}
	if !strings.HasPrefix(created.Token, apiTokenPrefix) || len(created.Token) < 40 {
		t.Fatalf("unexpected token format %q", created.Token)
	}

	var stored APIToken
	if err := store.Get(TokenBucket, created.ID, &stored); err != nil {
		t.Fatal(err)
	}
	if stored.Hash != hashToken(created.Token) {
		t.Fatal("expected the database to hold the token's hash")
	}
	raw, err := store.RawGet(TokenBucket, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(created.Token)) {
		t.Fatal("the database must not hold the plaintext token")
	}

	if _, ok := m.Validate(created.Token); !ok {
		t.Fatal("expected the new token to be valid")
	}
	for _, bad := range []string{"", "reefpi_wrong", created.Token + "x", strings.TrimPrefix(created.Token, apiTokenPrefix)} {
		if _, ok := m.Validate(bad); ok {
			t.Fatalf("expected %q to be rejected", bad)
		}
	}

	list := m.List()
	if len(list) != 1 || list[0].ID != created.ID || list[0].LastUsedAt == nil {
		t.Fatalf("unexpected token list %+v", list)
	}

	// Tokens survive a restart.
	reloaded, err := newTokenManager(store, TokenBucket)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := reloaded.Validate(created.Token); !ok {
		t.Fatal("expected the token to be valid after reloading")
	}

	if err := m.Delete(created.ID); err != nil {
		t.Fatal(err)
	}
	if _, ok := m.Validate(created.Token); ok {
		t.Fatal("expected a revoked token to be rejected")
	}
	if err := m.Delete(created.ID); !isNotFound(err) {
		t.Fatalf("expected a not-found error deleting twice, got %v", err)
	}
	if err := store.Get(TokenBucket, created.ID, &stored); !isNotFound(err) {
		t.Fatalf("expected the token to be gone from the database, got %v", err)
	}
}

func TestTokenCreateRejectsBadNames(t *testing.T) {
	_, m := testTokenManager(t)
	for _, name := range []string{"", "   ", strings.Repeat("a", maxTokenNameLen+1), "x\nAPI Request: forged", "tab\there", "nul\x00"} {
		if _, err := m.Create(name); err != ErrInvalidTokenName {
			t.Fatalf("expected ErrInvalidTokenName for %q, got %v", name, err)
		}
	}
	if _, err := m.Create(strings.Repeat("ñ", maxTokenNameLen)); err != nil {
		t.Fatalf("expected a %d-character name to be accepted, got %v", maxTokenNameLen, err)
	}
}

func TestTokenLastUsedIsPersistedAtMostHourly(t *testing.T) {
	store, m := testTokenManager(t)
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	m.now = func() time.Time { return now }

	created, err := m.Create("cron")
	if err != nil {
		t.Fatal(err)
	}
	storedLastUse := func() *time.Time {
		var stored APIToken
		if err := store.Get(TokenBucket, created.ID, &stored); err != nil {
			t.Fatal(err)
		}
		return stored.LastUsedAt
	}

	m.Validate(created.Token)
	first := storedLastUse()
	if first == nil || !first.Equal(now) {
		t.Fatalf("expected the first use to be written, got %v", first)
	}

	now = now.Add(10 * time.Minute)
	view, _ := m.Validate(created.Token)
	if !view.LastUsedAt.Equal(now) {
		t.Fatalf("expected the in-memory last use to move, got %v", view.LastUsedAt)
	}
	if got := storedLastUse(); !got.Equal(*first) {
		t.Fatalf("expected no write within the hour, got %v", got)
	}

	now = now.Add(time.Hour)
	m.Validate(created.Token)
	if got := storedLastUse(); !got.Equal(now) {
		t.Fatalf("expected a write after an hour, got %v", got)
	}
}

func TestAuthenticateWithBearerToken(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "auth-token-test.db")
	store, authHandler := testAuthStore(t, dbPath, Credentials{User: "reef-pi", Password: "reef-pi"})
	defer store.Close()
	a := authHandler.(*auth)

	created, err := a.tokens.Create("script")
	if err != nil {
		t.Fatal(err)
	}

	var method authMethod
	handler := a.Authenticate(func(w http.ResponseWriter, r *http.Request) {
		method, _ = r.Context().Value(authMethodKey{}).(authMethod)
		w.WriteHeader(http.StatusAccepted)
	})

	req := httptest.NewRequest("GET", "/api/test", nil)
	req.Header.Set("Authorization", "Bearer "+created.Token)
	rr := httptest.NewRecorder()
	handler(rr, req)
	if rr.Code != http.StatusAccepted || method != authMethodToken {
		t.Fatalf("expected a valid token to pass as a token request, got %d (method %d)", rr.Code, method)
	}
	if rr.Header().Get("Set-Cookie") != "" {
		t.Fatal("a token request must not get a session cookie")
	}

	req = httptest.NewRequest("GET", "/api/test", nil)
	req.Header.Set("Authorization", "bearer "+created.Token)
	rr = httptest.NewRecorder()
	handler(rr, req)
	if rr.Code != http.StatusAccepted {
		t.Fatalf("expected the scheme to be case-insensitive, got %d", rr.Code)
	}

	// A bad token is refused even with a valid session cookie.
	cookie := signedInCookie(t, a)
	req = httptest.NewRequest("GET", "/api/test", nil)
	req.Header.Set("Authorization", "Bearer reefpi_revoked")
	req.Header.Set("Cookie", cookie)
	rr = httptest.NewRecorder()
	handler(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected a bad token to be refused, got %d", rr.Code)
	}

	// Headers that are not reef-pi tokens, such as Basic credentials or a
	// Bearer JWT from a reverse proxy, leave it to the session.
	for _, header := range []string{"Basic cHJveHk6cHJveHk=", "Bearer eyJhbGciOiJSUzI1NiJ9.e30.sig"} {
		req = httptest.NewRequest("GET", "/api/test", nil)
		req.Header.Set("Authorization", header)
		req.Header.Set("Cookie", cookie)
		rr = httptest.NewRecorder()
		handler(rr, req)
		if rr.Code != http.StatusAccepted || method != authMethodSession {
			t.Fatalf("expected %q with a session to pass as a session, got %d (method %d)", header, rr.Code, method)
		}

		req = httptest.NewRequest("GET", "/api/test", nil)
		req.Header.Set("Authorization", header)
		rr = httptest.NewRecorder()
		handler(rr, req)
		if rr.Code != http.StatusUnauthorized {
			t.Fatalf("expected %q without a session to be refused, got %d", header, rr.Code)
		}
	}
}

func signedInCookie(t *testing.T, a *auth) string {
	t.Helper()
	req := httptest.NewRequest("GET", "/", nil)
	rr := httptest.NewRecorder()
	session, err := a.cookiejar.Get(req, "auth")
	if err != nil {
		t.Fatal(err)
	}
	session.Values["user"] = "reef-pi"
	if err := session.Save(req, rr); err != nil {
		t.Fatal(err)
	}
	return rr.Header().Get("Set-Cookie")
}

func TestRequireSession(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "auth-require-session-test.db")
	store, authHandler := testAuthStore(t, dbPath, Credentials{User: "reef-pi", Password: "reef-pi"})
	defer store.Close()
	a := authHandler.(*auth)
	created, err := a.tokens.Create("script")
	if err != nil {
		t.Fatal(err)
	}

	handler := a.Authenticate(a.RequireSession(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusAccepted)
	}))

	req := httptest.NewRequest("POST", "/api/tokens", nil)
	req.Header.Set("Authorization", "Bearer "+created.Token)
	rr := httptest.NewRecorder()
	handler(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected a token request to be forbidden, got %d", rr.Code)
	}

	req = httptest.NewRequest("POST", "/api/tokens", nil)
	req.Header.Set("Cookie", signedInCookie(t, a))
	rr = httptest.NewRecorder()
	handler(rr, req)
	if rr.Code != http.StatusAccepted {
		t.Fatalf("expected a session request to pass, got %d", rr.Code)
	}

	// Without Authenticate in front there is no session to trust.
	rr = httptest.NewRecorder()
	a.RequireSession(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusAccepted)
	})(rr, httptest.NewRequest("POST", "/api/tokens", nil))
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected a request that skipped Authenticate to be forbidden, got %d", rr.Code)
	}
}

// waitUntracked waits for the requests a token served to be untracked:
// Authenticate does that just after the handler returns.
func waitUntracked(t *testing.T, m *tokenManager) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for {
		m.mu.Lock()
		n := len(m.inflight)
		m.mu.Unlock()
		if n == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("expected no tracked requests left, got %d", n)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestRevokingATokenEndsItsOpenRequests(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "auth-token-revoke-stream-test.db")
	store, authHandler := testAuthStore(t, dbPath, Credentials{User: "reef-pi", Password: "reef-pi"})
	defer store.Close()
	a := authHandler.(*auth)
	created, err := a.tokens.Create("stream")
	if err != nil {
		t.Fatal(err)
	}

	started := make(chan struct{})
	ended := make(chan struct{})
	// Stands in for a long-lived handler such as the alert stream.
	handler := a.Authenticate(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
		close(ended)
	})
	req := httptest.NewRequest("GET", "/api/alerts", nil)
	req.Header.Set("Authorization", "Bearer "+created.Token)
	go handler(httptest.NewRecorder(), req)
	<-started

	if err := a.tokens.Delete(created.ID); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ended:
	case <-time.After(2 * time.Second):
		t.Fatal("expected revoking the token to end its open request")
	}
	waitUntracked(t, a.tokens)

	// A request that finishes on its own leaves nothing behind either.
	other, err := a.tokens.Create("short")
	if err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest("GET", "/api/me", nil)
	req.Header.Set("Authorization", "Bearer "+other.Token)
	a.Authenticate(func(w http.ResponseWriter, r *http.Request) {})(httptest.NewRecorder(), req)
	waitUntracked(t, a.tokens)

	// A token revoked after Validate but before track is not live, so
	// Authenticate refuses the request instead of running the handler.
	if _, done, live := a.tokens.track(context.Background(), created.ID); live {
		done()
		t.Fatal("expected a revoked token not to be tracked as live")
	}
}

func TestTokenHandlers(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "auth-token-handlers-test.db")
	store, a := testAuthStore(t, dbPath, Credentials{User: "reef-pi", Password: "reef-pi"})
	defer store.Close()

	router := chi.NewRouter()
	router.Get("/api/tokens", a.ListTokens)
	router.Post("/api/tokens", a.CreateToken)
	router.Delete("/api/tokens/{id}", a.DeleteToken)

	do := func(method, path, body string) *httptest.ResponseRecorder {
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, httptest.NewRequest(method, path, strings.NewReader(body)))
		return rr
	}

	if rr := do("POST", "/api/tokens", `{"name":""}`); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected an empty name to be refused, got %d", rr.Code)
	}
	if rr := do("POST", "/api/tokens", `{`); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected bad JSON to be refused, got %d", rr.Code)
	}

	rr := do("POST", "/api/tokens", `{"name":"ha"}`)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected create to succeed, got %d: %s", rr.Code, rr.Body.String())
	}
	var created NewAPIToken
	if err := json.Unmarshal(rr.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Token == "" || created.ID == "" {
		t.Fatalf("expected the create response to carry the token, got %s", rr.Body.String())
	}

	rr = do("GET", "/api/tokens", "")
	if strings.Contains(rr.Body.String(), created.Token) || strings.Contains(rr.Body.String(), "hash") {
		t.Fatalf("the list must not expose tokens or hashes: %s", rr.Body.String())
	}
	var list []APITokenView
	if err := json.Unmarshal(rr.Body.Bytes(), &list); err != nil || len(list) != 1 || list[0].Name != "ha" {
		t.Fatalf("unexpected list %s (%v)", rr.Body.String(), err)
	}

	if rr := do("DELETE", "/api/tokens/"+created.ID, ""); rr.Code != http.StatusOK {
		t.Fatalf("expected delete to succeed, got %d", rr.Code)
	}
	if rr := do("DELETE", "/api/tokens/"+created.ID, ""); rr.Code != http.StatusNotFound {
		t.Fatalf("expected a second delete to be not found, got %d", rr.Code)
	}
	if rr := do("GET", "/api/tokens", ""); strings.TrimSpace(rr.Body.String()) != "[]" {
		t.Fatalf("expected an empty JSON list, got %s", rr.Body.String())
	}
}
