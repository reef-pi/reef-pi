package utils

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/reef-pi/reef-pi/controller/storage"
)

// TokenBucket holds the API tokens. They live in their own bucket, apart
// from the credentials and session keys, so they can be listed.
const TokenBucket = "api_tokens"

const (
	apiTokenPrefix  = "reefpi_"
	maxTokenNameLen = 64
	// lastUsedPersistInterval limits how often a token's last use is
	// written to the database, to spare the Pi's SD card.
	lastUsedPersistInterval = time.Hour
)

var ErrInvalidTokenName = fmt.Errorf("token name must be 1 to %d characters, with no control characters", maxTokenNameLen)

// APIToken is a stored API token. Only the SHA-256 of the token is kept:
// the token itself is shown once, when it is created.
type APIToken struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Hash       string     `json:"hash"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
}

// APITokenView is what the API returns about a token: never its hash.
type APITokenView struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
}

// NewAPIToken is returned once, when a token is created.
type NewAPIToken struct {
	APITokenView
	Token string `json:"token"`
}

func (t *APIToken) view() APITokenView {
	v := APITokenView{ID: t.ID, Name: t.Name, CreatedAt: t.CreatedAt}
	if t.LastUsedAt != nil {
		last := *t.LastUsedAt
		v.LastUsedAt = &last
	}
	return v
}

type tokenManager struct {
	store  storage.Store
	bucket string
	now    func() time.Time

	// mu guards the maps and every database write, so a late last-used
	// write can never bring back a token that was just deleted.
	mu        sync.Mutex
	byHash    map[string]*APIToken
	persisted map[string]time.Time
	// inflight holds a cancel func for every request a token is serving,
	// so revoking it also ends long-lived ones such as the alert stream.
	inflight map[string]map[uint64]context.CancelFunc
	nextReq  uint64
}

func newTokenManager(store storage.Store, bucket string) (*tokenManager, error) {
	if err := store.CreateBucket(bucket); err != nil {
		return nil, err
	}
	m := &tokenManager{
		store:     store,
		bucket:    bucket,
		now:       time.Now,
		byHash:    make(map[string]*APIToken),
		persisted: make(map[string]time.Time),
		inflight:  make(map[string]map[uint64]context.CancelFunc),
	}
	err := store.List(bucket, func(_ string, data []byte) error {
		var t APIToken
		if err := json.Unmarshal(data, &t); err != nil {
			return err
		}
		m.byHash[t.Hash] = &t
		if t.LastUsedAt != nil {
			m.persisted[t.ID] = *t.LastUsedAt
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("load api tokens: %w", err)
	}
	return m, nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func generateToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return apiTokenPrefix + base64.RawURLEncoding.EncodeToString(buf), nil
}

// Create stores a new token with the given name and returns it. The
// returned token is the only copy: the database keeps only its hash.
func (m *tokenManager) Create(name string) (NewAPIToken, error) {
	name = strings.TrimSpace(name)
	if name == "" || len([]rune(name)) > maxTokenNameLen || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		// Names are written to the log, so a newline could forge lines.
		return NewAPIToken{}, ErrInvalidTokenName
	}
	plaintext, err := generateToken()
	if err != nil {
		return NewAPIToken{}, err
	}
	t := &APIToken{
		Name:      name,
		Hash:      hashToken(plaintext),
		CreatedAt: m.now().UTC(),
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	err = m.store.Create(m.bucket, func(id string) interface{} {
		t.ID = id
		return t
	})
	if err != nil {
		return NewAPIToken{}, err
	}
	m.byHash[t.Hash] = t
	return NewAPIToken{APITokenView: t.view(), Token: plaintext}, nil
}

// List returns every token, oldest first.
func (m *tokenManager) List() []APITokenView {
	m.mu.Lock()
	defer m.mu.Unlock()
	views := make([]APITokenView, 0, len(m.byHash))
	for _, t := range m.byHash {
		views = append(views, t.view())
	}
	sort.Slice(views, func(i, j int) bool {
		if views[i].CreatedAt.Equal(views[j].CreatedAt) {
			return views[i].ID < views[j].ID
		}
		return views[i].CreatedAt.Before(views[j].CreatedAt)
	})
	return views
}

// Delete revokes a token. Requests that carry it fail from then on.
func (m *tokenManager) Delete(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for hash, t := range m.byHash {
		if t.ID != id {
			continue
		}
		if err := m.store.Delete(m.bucket, id); err != nil {
			return err
		}
		delete(m.byHash, hash)
		delete(m.persisted, id)
		for _, cancel := range m.inflight[id] {
			cancel()
		}
		delete(m.inflight, id)
		return nil
	}
	return fmt.Errorf("api token '%s': %w", id, storage.ErrDoesNotExist)
}

// Validate reports whether token is a live API token, and records its use.
func (m *tokenManager) Validate(token string) (APITokenView, bool) {
	if !strings.HasPrefix(token, apiTokenPrefix) {
		return APITokenView{}, false
	}
	hash := hashToken(token)

	m.mu.Lock()
	defer m.mu.Unlock()
	t, ok := m.byHash[hash]
	if !ok {
		return APITokenView{}, false
	}
	now := m.now().UTC()
	t.LastUsedAt = &now
	if now.Sub(m.persisted[t.ID]) >= lastUsedPersistInterval {
		if err := m.store.Update(m.bucket, t.ID, t); err != nil {
			log.Println("WARNING: failed to record api token use. Error:", err)
		} else {
			m.persisted[t.ID] = now
		}
	}
	return t.view(), true
}

// track returns a context for a request served by token id, which is
// cancelled when the token is revoked, and a func to call when the request
// ends. live is false if the token was revoked after Validate: the request
// must then be refused.
func (m *tokenManager) track(parent context.Context, id string) (ctx context.Context, done func(), live bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, t := range m.byHash {
		if t.ID == id {
			live = true
			break
		}
	}
	if !live {
		return nil, func() {}, false
	}
	ctx, cancel := context.WithCancel(parent)
	if _, ok := m.inflight[id]; !ok {
		m.inflight[id] = make(map[uint64]context.CancelFunc)
	}
	m.nextReq++
	req := m.nextReq
	m.inflight[id][req] = cancel
	return ctx, func() {
		cancel()
		m.mu.Lock()
		defer m.mu.Unlock()
		delete(m.inflight[id], req)
		if len(m.inflight[id]) == 0 {
			delete(m.inflight, id)
		}
	}, true
}

func isNotFound(err error) bool {
	return errors.Is(err, storage.ErrDoesNotExist)
}
