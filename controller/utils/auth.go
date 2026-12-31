package utils

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/sessions"
	"golang.org/x/crypto/bcrypt"

	"github.com/reef-pi/reef-pi/controller/storage"
)

type Auth interface {
	SignIn(http.ResponseWriter, *http.Request)
	SignOut(http.ResponseWriter, *http.Request)
	UpdateCredentials(http.ResponseWriter, *http.Request)
	Me(http.ResponseWriter, *http.Request)
	Authenticate(http.HandlerFunc) http.HandlerFunc
	// RequireSession lets a request through only if Authenticate accepted
	// it with a signed-in session: API tokens, and requests that never went
	// through Authenticate, are refused.
	RequireSession(http.HandlerFunc) http.HandlerFunc
	ListTokens(http.ResponseWriter, *http.Request)
	CreateToken(http.ResponseWriter, *http.Request)
	DeleteToken(http.ResponseWriter, *http.Request)
}

type auth struct {
	credentialsManager *CredentialsManager
	cookiejar          *sessions.CookieStore
	tokens             *tokenManager
}

type authMethod int

const (
	authMethodSession authMethod = iota + 1
	authMethodToken
)

type authMethodKey struct{}

func withAuthMethod(req *http.Request, m authMethod) *http.Request {
	return req.WithContext(context.WithValue(req.Context(), authMethodKey{}, m))
}

// sessionKeysKey is the key, in the reef-pi bucket, that holds the random
// keys used to sign and encrypt session cookies.
const sessionKeysKey = "session_keys"

type sessionKeys struct {
	Hash  []byte `json:"hash"`
	Block []byte `json:"block"`
}

// NewAuth returns an Auth for a plain HTTP server. Use NewAuthWithHTTPS when
// the server is served over HTTPS, so session cookies are marked Secure.
func NewAuth(b string, store storage.Store) (Auth, error) {
	return NewAuthWithHTTPS(b, store, false)
}

func NewAuthWithHTTPS(b string, store storage.Store, https bool) (Auth, error) {
	a := &auth{
		credentialsManager: NewCredentialsManager(store, b),
	}

	creds, err := a.getCredentials()
	if err != nil {
		log.Println("ERROR: Failed to load credentials. Error", err)
		log.Println("WARNING: Setting default credentials")
		if err := a.defaultCredentials(); err != nil {
			log.Println("ERROR: Failed to set default credentials. Error", err)
			return nil, err
		}
	} else if !isBcryptHash(creds.Password) {
		// storage.Open hashes a plaintext password from reef-pi 6.0 and
		// earlier (migration 2). Never compare against plain text: such a
		// password simply does not sign in.
		log.Println("WARNING: Stored password is not a bcrypt hash, so sign in will fail. Set it with: reef-pi reset-password")
	}

	keys, err := loadOrCreateSessionKeys(store, b)
	if err != nil {
		return nil, fmt.Errorf("session keys: %w", err)
	}
	cookieStore := sessions.NewCookieStore(keys.Hash, keys.Block)
	cookieStore.Options.Path = "/"
	cookieStore.Options.HttpOnly = true
	cookieStore.Options.SameSite = http.SameSiteLaxMode
	cookieStore.Options.Secure = https
	a.cookiejar = cookieStore

	tokens, err := newTokenManager(store, TokenBucket)
	if err != nil {
		return nil, fmt.Errorf("api tokens: %w", err)
	}
	a.tokens = tokens

	return a, nil
}

func isBcryptHash(s string) bool {
	_, err := bcrypt.Cost([]byte(s))
	return err == nil
}

// loadOrCreateSessionKeys returns the cookie keys stored in bucket b, creating
// and saving random ones on first use. Every install gets its own keys, so a
// cookie signed by one controller is not valid on another.
func loadOrCreateSessionKeys(store storage.Store, b string) (sessionKeys, error) {
	var keys sessionKeys
	err := store.Get(b, sessionKeysKey, &keys)
	if err == nil && len(keys.Hash) == 32 && len(keys.Block) == 32 {
		return keys, nil
	}
	if err != nil && !errors.Is(err, storage.ErrDoesNotExist) {
		return keys, err
	}
	keys = sessionKeys{Hash: make([]byte, 32), Block: make([]byte, 32)}
	if _, err := rand.Read(keys.Hash); err != nil {
		return keys, err
	}
	if _, err := rand.Read(keys.Block); err != nil {
		return keys, err
	}
	if err := store.Update(b, sessionKeysKey, keys); err != nil {
		return keys, err
	}
	return keys, nil
}

// bearerToken returns the reef-pi API token of an "Authorization: Bearer
// reefpi_..." header. Anything else is not ours: Basic credentials or a
// Bearer JWT that a reverse proxy (such as oauth2-proxy) passes along report
// ok=false, and the session decides.
func bearerToken(req *http.Request) (string, bool) {
	scheme, token, found := strings.Cut(req.Header.Get("Authorization"), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return "", false
	}
	token = strings.TrimSpace(token)
	if !strings.HasPrefix(token, apiTokenPrefix) {
		return "", false
	}
	return token, true
}

func (a *auth) Authenticate(fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		if token, ok := bearerToken(req); ok {
			t, valid := a.tokens.Validate(token)
			if !valid {
				// A bad token is never retried as a session, so a client
				// learns at once that its token was revoked.
				log.Println("unauthorized request. invalid api token.", req.RemoteAddr)
				http.Error(w, "Unauthorized.", 401)
				return
			}
			log.Printf("API Request:'%6s %s' from: %s auth=token:%q\n", req.Method, req.URL.String(), req.RemoteAddr, t.Name)
			// Revoking the token cancels this request's context, which
			// also ends streams such as /api/alerts that are still open.
			ctx, done, live := a.tokens.track(req.Context(), t.ID)
			if !live {
				log.Println("unauthorized request. api token revoked.", req.RemoteAddr)
				http.Error(w, "Unauthorized.", 401)
				return
			}
			defer done()
			fn(w, withAuthMethod(req.WithContext(ctx), authMethodToken))
			return
		}
		log.Printf("API Request:'%6s %s' from: %s\n", req.Method, req.URL.String(), req.RemoteAddr)
		authSession, err := a.cookiejar.Get(req, "auth")
		if err != nil {
			log.Println("unauthorized request.", req.RemoteAddr, "error:", err)
			http.Error(w, "Unauthorized.", 401)
			return
		}
		if user := authSession.Values["user"]; user == nil {
			log.Println("unauthorized request. user is not set.", req.RemoteAddr)
			http.Error(w, "Unauthorized.", 401)
			return
		}
		authSession.Save(req, w)
		fn(w, withAuthMethod(req, authMethodSession))
	}
}

func (a *auth) RequireSession(fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		if m, _ := req.Context().Value(authMethodKey{}).(authMethod); m != authMethodSession {
			ErrorResponse(http.StatusForbidden, "This action needs a signed-in session, not an API token.", w)
			return
		}
		fn(w, req)
	}
}

func (a *auth) ListTokens(w http.ResponseWriter, req *http.Request) {
	JSONResponse(a.tokens.List(), w, req)
}

func (a *auth) CreateToken(w http.ResponseWriter, req *http.Request) {
	var body struct {
		Name string `json:"name"`
	}
	if req.Body == nil {
		ErrorResponse(http.StatusBadRequest, "No body request", w)
		return
	}
	defer req.Body.Close()
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		ErrorResponse(http.StatusBadRequest, err.Error(), w)
		return
	}
	created, err := a.tokens.Create(body.Name)
	if errors.Is(err, ErrInvalidTokenName) {
		ErrorResponse(http.StatusBadRequest, err.Error(), w)
		return
	}
	if err != nil {
		ErrorResponse(http.StatusInternalServerError, "Failed to create api token. Error: "+err.Error(), w)
		return
	}
	log.Printf("API token created: %q by %s\n", created.Name, req.RemoteAddr)
	JSONResponse(created, w, req)
}

func (a *auth) DeleteToken(w http.ResponseWriter, req *http.Request) {
	id := chi.URLParam(req, "id")
	err := a.tokens.Delete(id)
	if isNotFound(err) {
		ErrorResponse(http.StatusNotFound, err.Error(), w)
		return
	}
	if err != nil {
		ErrorResponse(http.StatusInternalServerError, "Failed to delete api token. Error: "+err.Error(), w)
		return
	}
	log.Println("API token revoked:", id, "by", req.RemoteAddr)
}

func (a *auth) Me(w http.ResponseWriter, req *http.Request) {
	JSONResponse("you?", w, req)
}

func (a *auth) SignIn(w http.ResponseWriter, req *http.Request) {
	var reqCredentials Credentials
	if req.Body == nil {
		http.Error(w, "No body request", 400)
		return
	}
	if err := json.NewDecoder(req.Body).Decode(&reqCredentials); err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	session, _ := a.cookiejar.Get(req, "auth")
	if session.Values["user"] == reqCredentials.User {
		log.Println("Already logged in.", req.RemoteAddr)
		JSONResponse(nil, w, req)
		return
	}

	validCredentials, err := a.credentialsManager.Validate(reqCredentials)
	if err != nil {
		log.Println("ERROR: Not able to fetch authentication creds. Error:", err)
		w.WriteHeader(500)
		JSONResponse(nil, w, req)
		return
	}
	if validCredentials {
		log.Println("Access granted for:", req.RemoteAddr)
		session.Values["user"] = reqCredentials.User
		session.Save(req, w)
		JSONResponse(nil, w, req)
		return
	}
	log.Println("DEBUG:", "Access Denied for", req.RemoteAddr)
	w.WriteHeader(401)
	JSONResponse(nil, w, req)
}

func (a *auth) SignOut(w http.ResponseWriter, req *http.Request) {
	session, _ := a.cookiejar.Get(req, "auth")
	defer session.Save(req, w)
	session.Options.MaxAge = -1
	log.Println("Sign out:", req.RemoteAddr)
}

func (a *auth) getCredentials() (Credentials, error) {
	return a.credentialsManager.Get()
}

func (a *auth) UpdateCredentials(w http.ResponseWriter, req *http.Request) {
	var credentials Credentials
	fn := func(_ string) error {
		if strings.TrimSpace(credentials.User) == "" || credentials.Password == "" {
			return errors.New("user and password must not be empty")
		}
		return a.credentialsManager.Update(credentials)
	}
	JSONUpdateResponse(&credentials, fn, w, req)
}

func (a *auth) defaultCredentials() error {
	return a.credentialsManager.Update(Credentials{
		User:     "reef-pi",
		Password: "reef-pi",
	})
}
