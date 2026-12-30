package daemon

import (
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
)

// Sign-in attempts are limited in two ways, so guessing the password is
// slow and a flood of attempts cannot starve the controller of CPU:
//
//   - per client: signInAttempts per signInWindow from one IP, or one IPv6
//     /64. Every attempt counts, successful or not. Over the limit the
//     request gets a 429 before the password is checked.
//   - overall: at most signInConcurrent password checks run at once.
//     bcrypt at cost 14 takes about a second on a Pi 3 and more on a Pi
//     Zero. Up to signInBacklog more requests wait for a slot, for at most
//     signInBacklogTimeout; the rest get a 429.
//
// Neither limit locks the account: a signed-in session and API tokens keep
// working, and attempts from other clients are not affected by the per
// client limit.
//
// Dev mode (DEV_MODE=1), which runs without hardware for development and the
// e2e suites, skips the per client limit: those suites sign in from
// 127.0.0.1 far more often than signInAttempts per signInWindow.
const (
	signInAttempts       = 10
	signInWindow         = 15 * time.Minute
	signInConcurrent     = 2
	signInBacklog        = 8
	signInBacklogTimeout = 10 * time.Second
	signInBusyRetry      = 5 * time.Second
)

// signInLimits returns the middleware that guards /auth/signin, outermost
// first. Behind a reverse proxy, every client arrives from the proxy's
// address: list the proxy in trusted_proxies (config.yaml) so the client
// address is read from its X-Forwarded-For header instead.
func (r *ReefPi) signInLimits() []func(http.Handler) http.Handler {
	clientIP := middleware.ClientIPFromRemoteAddr
	if len(r.trustedProxies) > 0 {
		clientIP = middleware.ClientIPFromXFF(r.trustedProxies...)
	}
	perClient := httprate.LimitBy(signInAttempts, signInWindow,
		func(req *http.Request) (string, error) {
			return httprate.CanonicalizeIP(middleware.GetClientIP(req.Context())), nil
		},
		httprate.WithLimitHandler(r.signInLimited),
	)
	overall := middleware.ThrottleWithOpts(middleware.ThrottleOpts{
		Limit:          signInConcurrent,
		BacklogLimit:   signInBacklog,
		BacklogTimeout: signInBacklogTimeout,
		RetryAfterFn:   func(bool) time.Duration { return signInBusyRetry },
	})
	if r.settings.Capabilities.DevMode {
		return []func(http.Handler) http.Handler{clientIP, overall}
	}
	return []func(http.Handler) http.Handler{clientIP, perClient, overall}
}

// signInLimited answers a client over the per client limit. httprate has
// already set Retry-After to the window length.
func (r *ReefPi) signInLimited(w http.ResponseWriter, req *http.Request) {
	ip := middleware.GetClientIP(req.Context())
	log.Println("WARNING: too many sign-in attempts from", ip)
	msg := "Too many sign-in attempts from " + ip + ": more than " +
		strconv.Itoa(signInAttempts) + " in " + signInWindow.String() + "."
	if err := r.LogError("auth-signin-limit", msg); err != nil {
		log.Println("ERROR: failed to record sign-in limit:", err)
	}
	http.Error(w, "Too many sign-in attempts. Try again later.", http.StatusTooManyRequests)
}
