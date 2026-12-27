package daemon

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// signInFrom posts to /auth/signin from remoteAddr. The body is not valid
// JSON, so SignIn answers 400 without running bcrypt; the limits still
// count the attempt.
func signInFrom(h http.Handler, remoteAddr, xff string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/auth/signin", bytes.NewBufferString("{"))
	req.RemoteAddr = remoteAddr
	if xff != "" {
		req.Header.Set("X-Forwarded-For", xff)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func newSignInTestReefPi(t *testing.T) *ReefPi {
	t.Helper()
	r := newHTTPCompositionTestReefPi(t)
	// Other tests turn on dev mode in settings.DefaultSettings, which the
	// fixture copies; dev mode skips the per client limit.
	r.settings.Capabilities.DevMode = false
	if err := r.setUpErrorBucket(); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestSignInLimitPerClient(t *testing.T) {
	r := newSignInTestReefPi(t)
	h := r.serverHandler()

	for i := 0; i < signInAttempts; i++ {
		if rr := signInFrom(h, "192.0.2.1:1000", ""); rr.Code != http.StatusBadRequest {
			t.Fatalf("attempt %d: expected the sign-in handler to answer, got %d", i+1, rr.Code)
		}
	}
	rr := signInFrom(h, "192.0.2.1:1001", "")
	if rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected attempt %d to be limited, got %d", signInAttempts+1, rr.Code)
	}
	if got, want := rr.Header().Get("Retry-After"), fmt.Sprint(int(signInWindow.Seconds())); got != want {
		t.Errorf("Retry-After = %q, want %q", got, want)
	}

	// Another client is not affected.
	if rr := signInFrom(h, "192.0.2.2:1000", ""); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected another client to reach sign in, got %d", rr.Code)
	}

	// The owner sees the attack under Configuration > Errors.
	errs, err := r.ListErrors()
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range errs {
		if e.ID == "auth-signin-limit" && strings.Contains(e.Message, "192.0.2.1") {
			found = true
		}
	}
	if !found {
		t.Errorf("expected the limit to be recorded as an error, got %+v", errs)
	}
}

func TestSignInLimitSkippedInDevMode(t *testing.T) {
	r := newSignInTestReefPi(t)
	r.settings.Capabilities.DevMode = true
	h := r.serverHandler()
	for i := 0; i < signInAttempts+5; i++ {
		if rr := signInFrom(h, "127.0.0.1:1000", ""); rr.Code != http.StatusBadRequest {
			t.Fatalf("attempt %d: expected no per client limit in dev mode, got %d", i+1, rr.Code)
		}
	}
}

func TestSignInLimitGroupsIPv6By64(t *testing.T) {
	h := newSignInTestReefPi(t).serverHandler()
	// One client controls its whole /64: changing the address within it
	// must not reset the count.
	for i := 0; i < signInAttempts; i++ {
		signInFrom(h, fmt.Sprintf("[2001:db8:1:2::%x]:1000", i+1), "")
	}
	if rr := signInFrom(h, "[2001:db8:1:2::ffff]:1000", ""); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected the same /64 to be limited, got %d", rr.Code)
	}
	if rr := signInFrom(h, "[2001:db8:1:3::1]:1000", ""); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected another /64 to reach sign in, got %d", rr.Code)
	}
}

func TestSignInLimitIgnoresForwardedForWithoutTrustedProxies(t *testing.T) {
	h := newSignInTestReefPi(t).serverHandler()
	// A client cannot get a fresh count by making up X-Forwarded-For.
	for i := 0; i < signInAttempts; i++ {
		signInFrom(h, "192.0.2.1:1000", fmt.Sprintf("198.51.100.%d", i+1))
	}
	if rr := signInFrom(h, "192.0.2.1:1000", "198.51.100.200"); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected X-Forwarded-For to be ignored, got %d", rr.Code)
	}
}

func TestSignInLimitBehindTrustedProxy(t *testing.T) {
	r := newSignInTestReefPi(t)
	r.trustedProxies = []string{"127.0.0.1/32"}
	h := r.serverHandler()

	// Behind the proxy every request comes from 127.0.0.1, but each client
	// gets its own count.
	for i := 0; i < signInAttempts; i++ {
		signInFrom(h, "127.0.0.1:5000", "192.0.2.1")
	}
	if rr := signInFrom(h, "127.0.0.1:5000", "192.0.2.1"); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected the client behind the proxy to be limited, got %d", rr.Code)
	}
	if rr := signInFrom(h, "127.0.0.1:5000", "192.0.2.2"); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected another client behind the proxy to reach sign in, got %d", rr.Code)
	}
	// A client that is not the proxy cannot claim another address.
	for i := 0; i < signInAttempts; i++ {
		signInFrom(h, "203.0.113.7:1000", fmt.Sprintf("198.51.100.%d", i+1))
	}
	if rr := signInFrom(h, "203.0.113.7:1000", "198.51.100.200"); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected X-Forwarded-For from an untrusted peer to be ignored, got %d", rr.Code)
	}
}

func TestSignInLimitBoundsConcurrentChecks(t *testing.T) {
	r := newSignInTestReefPi(t)
	release := make(chan struct{})
	var mu sync.Mutex
	running, peak := 0, 0
	slow := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		running++
		if running > peak {
			peak = running
		}
		mu.Unlock()
		<-release
		mu.Lock()
		running--
		mu.Unlock()
	})
	var h http.Handler = slow
	limits := r.signInLimits()
	for i := len(limits) - 1; i >= 0; i-- {
		h = limits[i](h)
	}

	// Fill the running slots and the backlog, each from its own client so
	// the per client limit stays out of the way.
	var wg sync.WaitGroup
	for i := 0; i < signInConcurrent+signInBacklog; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			signInFrom(h, fmt.Sprintf("192.0.2.%d:1000", i+1), "")
		}(i)
	}
	waitFor(t, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return running == signInConcurrent
	})
	// Give the backlog requests time to queue.
	time.Sleep(50 * time.Millisecond)

	rr := signInFrom(h, "198.51.100.1:1000", "")
	if rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected a full backlog to be refused, got %d", rr.Code)
	}
	if got, want := rr.Header().Get("Retry-After"), fmt.Sprint(int(signInBusyRetry.Seconds())); got != want {
		t.Errorf("Retry-After = %q, want %q", got, want)
	}

	close(release)
	wg.Wait()
	if peak != signInConcurrent {
		t.Errorf("expected at most %d checks at once, saw %d", signInConcurrent, peak)
	}
}

func TestParseConfigTrustedProxies(t *testing.T) {
	dir := t.TempDir()
	write := func(content string) string {
		p := filepath.Join(dir, "config.yaml")
		if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		return p
	}

	c, err := ParseConfig(write("database: x.db\ntrusted_proxies:\n  - 127.0.0.1/32\n  - ::1/128\n"))
	if err != nil {
		t.Fatal(err)
	}
	if len(c.TrustedProxies) != 2 || c.TrustedProxies[0] != "127.0.0.1/32" || c.TrustedProxies[1] != "::1/128" {
		t.Errorf("unexpected trusted proxies %v", c.TrustedProxies)
	}

	// chi panics on an invalid prefix, so it must be refused at startup.
	if _, err := ParseConfig(write("trusted_proxies:\n  - 127.0.0.1\n")); err == nil {
		t.Error("expected a prefix without a length to be refused")
	}
}
