package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strconv"
	"time"

	bolt "go.etcd.io/bbolt"
	"golang.org/x/crypto/bcrypt"
)

const (
	// MetaBucket holds data about the database itself, not about the tank.
	MetaBucket       = "schema"
	schemaVersionKey = "version"
)

// ErrSchemaTooNew means the database was written by a newer reef-pi.
var ErrSchemaTooNew = errors.New("database schema is newer than this reef-pi supports")

// Migration changes stored data from schema Version-1 to Version.
type Migration struct {
	Version int
	Name    string
	Up      func(tx *bolt.Tx) error
}

// migrations is append-only. Never edit or remove an entry: databases in the
// field have already run it. An Up works on the raw JSON of the buckets it
// changes (map[string]any), never on the current module structs, which will
// change later. Every migration runs inside the same transaction as the
// version stamp, so a failure or a power cut leaves the database untouched.
var migrations = []Migration{
	{
		Version: 1,
		Name:    "stamp schema version",
		Up:      func(*bolt.Tx) error { return nil },
	},
	{
		Version: 2,
		Name:    "hash plaintext password",
		Up:      hashPlaintextPassword,
	},
}

func init() {
	if err := checkMigrations(migrations); err != nil {
		panic(err)
	}
}

func checkMigrations(ms []Migration) error {
	for i, m := range ms {
		if m.Version != i+1 {
			return fmt.Errorf("storage: migration %q has version %d, expected %d", m.Name, m.Version, i+1)
		}
		if m.Up == nil {
			return fmt.Errorf("storage: migration %d (%q) has no Up", m.Version, m.Name)
		}
	}
	return nil
}

// LatestSchema is the schema version this code writes.
func LatestSchema() int {
	return len(migrations)
}

// schemaVersion reads the stored version. A database with no buckets at all is
// fresh. One with buckets but no version was written before versioning
// existed (7.0-rc1 and earlier): version 0.
func schemaVersion(tx *bolt.Tx) (version int, fresh bool, err error) {
	if b := tx.Bucket([]byte(MetaBucket)); b != nil {
		if raw := b.Get([]byte(schemaVersionKey)); raw != nil {
			v, err := strconv.Atoi(string(raw))
			if err != nil {
				return 0, false, fmt.Errorf("invalid schema version %q: %w", raw, err)
			}
			if v < 0 {
				return 0, false, fmt.Errorf("invalid schema version %d", v)
			}
			return v, false, nil
		}
	}
	empty := true
	if err := tx.ForEach(func([]byte, *bolt.Bucket) error {
		empty = false
		return nil
	}); err != nil {
		return 0, false, err
	}
	return 0, empty, nil
}

func stampSchema(tx *bolt.Tx, version int) error {
	b, err := tx.CreateBucketIfNotExists([]byte(MetaBucket))
	if err != nil {
		return err
	}
	return b.Put([]byte(schemaVersionKey), []byte(strconv.Itoa(version)))
}

func tooNew(found int) error {
	return fmt.Errorf("%w: found v%d, this reef-pi supports up to v%d; upgrade reef-pi", ErrSchemaTooNew, found, LatestSchema())
}

// Open opens the database at path and brings it to LatestSchema. All pending
// migrations and the version stamp run in one transaction, so a failure leaves
// the database as it was. It refuses a database written by a newer reef-pi.
func Open(path string) (*store, error) {
	s, err := NewStore(path)
	if err != nil {
		return nil, err
	}
	if err := s.migrate(migrations); err != nil {
		return nil, errors.Join(err, s.Close())
	}
	return s, nil
}

func (s *store) migrate(ms []Migration) error {
	latest := len(ms)
	var current int
	var fresh bool
	if err := s.db.View(func(tx *bolt.Tx) error {
		var err error
		current, fresh, err = schemaVersion(tx)
		return err
	}); err != nil {
		return err
	}
	switch {
	case current == latest:
		return nil
	case current > latest:
		return tooNew(current)
	case fresh:
		return s.db.Update(func(tx *bolt.Tx) error { return stampSchema(tx, latest) })
	}

	log.Printf("Database schema v%d is older than v%d. Migrating", current, latest)
	if err := s.db.Update(func(tx *bolt.Tx) error { return runMigrations(tx, ms, current, log.Printf) }); err != nil {
		return fmt.Errorf("migrate database from v%d to v%d (left unchanged): %w", current, latest, err)
	}
	log.Printf("Database migrated to schema v%d", latest)
	return nil
}

// runMigrations runs ms[current:] and stamps the last version, all in tx.
func runMigrations(tx *bolt.Tx, ms []Migration, current int, logf func(string, ...any)) error {
	for _, m := range ms[current:] {
		logf("Running database migration %d: %s", m.Version, m.Name)
		if err := m.Up(tx); err != nil {
			return fmt.Errorf("migration %d (%s): %w", m.Version, m.Name, err)
		}
	}
	return stampSchema(tx, len(ms))
}

// errDryRun rolls back the transaction of a migration dry run.
var errDryRun = errors.New("dry run")

// OpenReadOnly opens the database for reading only: it neither migrates nor
// stamps it, and it opens databases of any schema, so that a database written
// by another reef-pi can still be inspected. It logs a warning when the schema
// is not the one this reef-pi writes.
func OpenReadOnly(path string) (*store, error) {
	db, err := bolt.Open(path, 0600, &bolt.Options{ReadOnly: true, Timeout: 3 * time.Second})
	if err != nil {
		return nil, err
	}
	if err := db.View(func(tx *bolt.Tx) error {
		version, _, err := schemaVersion(tx)
		switch {
		case err != nil:
			log.Printf("WARNING: %v", err)
		case version != LatestSchema():
			log.Printf("WARNING: database schema is v%d, this reef-pi writes v%d", version, LatestSchema())
		}
		return nil
	}); err != nil {
		db.Close()
		return nil, err
	}
	return &store{db: db}, nil
}

// hashPlaintextPassword hashes the sign-in password that reef-pi 6.0 and
// earlier stored in plain text. It reads the credentials as reef-pi always
// has: a missing or null password, or null credentials, mean an empty one,
// which 6.0 accepted and which kept signing in, so it is hashed too. A password
// that is already a bcrypt hash is left alone. Credentials it cannot read are
// left as they are: reef-pi replaces them with the default credentials when it
// starts, as it always has. The bucket, key and cost are written out here, not taken from the
// auth code, so this migration keeps doing what it does when that code changes.
func hashPlaintextPassword(tx *bolt.Tx) error {
	b := tx.Bucket([]byte("reef-pi"))
	if b == nil {
		return nil
	}
	raw := b.Get([]byte("credentials"))
	if raw == nil {
		return nil
	}
	var creds map[string]any
	if err := json.Unmarshal(raw, &creds); err != nil {
		log.Printf("WARNING: stored credentials are not readable, left unchanged: %v", err)
		return nil
	}
	if creds == nil {
		creds = map[string]any{}
	}
	var password string
	if v := creds["password"]; v != nil {
		s, ok := v.(string)
		if !ok {
			return nil
		}
		password = s
	}
	// A plaintext password may start with "$2" too: only a string bcrypt can
	// parse is a hash.
	if _, err := bcrypt.Cost([]byte(password)); err == nil {
		return nil
	}
	// bcrypt only compares the first 72 bytes and refuses to hash more, so a
	// longer 6.0 password keeps signing in when only those are hashed.
	key := []byte(password)
	if len(key) > 72 {
		key = key[:72]
	}
	hash, err := bcrypt.GenerateFromPassword(key, 14)
	if err != nil {
		return fmt.Errorf("hash password: %w", err)
	}
	creds["password"] = string(hash)
	updated, err := json.Marshal(creds)
	if err != nil {
		return err
	}
	return b.Put([]byte("credentials"), updated)
}
