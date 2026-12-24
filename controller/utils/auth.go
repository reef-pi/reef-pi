package utils

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/gorilla/sessions"

	"github.com/reef-pi/reef-pi/controller/storage"
)

type Auth interface {
	SignIn(http.ResponseWriter, *http.Request)
	SignOut(http.ResponseWriter, *http.Request)
	UpdateCredentials(http.ResponseWriter, *http.Request)
	Me(http.ResponseWriter, *http.Request)
	Authenticate(http.HandlerFunc) http.HandlerFunc
}

type auth struct {
	credentialsManager *CredentialsManager
	cookiejar          *sessions.CookieStore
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
		// Older databases may hold a plaintext password. Hash it once here
		// instead of accepting plaintext comparisons at sign in.
		log.Println("WARNING: Stored password is not hashed. Hashing it now.")
		if err := a.credentialsManager.Update(creds); err != nil {
			return nil, fmt.Errorf("hash stored password: %w", err)
		}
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

	return a, nil
}

func isBcryptHash(s string) bool {
	return strings.HasPrefix(s, "$2")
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

func (a *auth) Authenticate(fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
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
		fn(w, req)
	}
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
