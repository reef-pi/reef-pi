package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"strconv"
	"strings"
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
	{
		Version: 3,
		Name:    "pca9685 frequency below 24 Hz",
		Up:      fixLegacyPCA9685Frequency,
	},
	{
		Version: 4,
		Name:    "telemetry history limits below 1",
		Up:      fixTelemetryHistoryLimits,
	},
	{
		Version: 5,
		Name:    "tasmota-http Output",
		Up:      writeTasmotaOutput,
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

// fixLegacyPCA9685Frequency rewrites the frequency of each PCA9685 driver
// saved below 24 Hz. reef-pi 6 accepted 1 - 23 Hz, but their prescale does not
// fit in the chip's 8-bit register: it wrapped, so the chip ran at some other
// frequency (10 Hz ran at 62 Hz). 7.0 rejects these values, so such a driver no
// longer loaded. The migration stores the frequency that makes 7.0 write the
// prescale the chip ran at (see pca9685Frequency), so the lights keep behaving
// as they did and the driver shows what it runs at.
// The driver keeps its settings in "config" and in "parameters", both fixed.
// Values it cannot read are left alone. The driver math is written out here,
// not taken from the driver, so this migration keeps doing what it does when
// that code changes.
func fixLegacyPCA9685Frequency(tx *bolt.Tx) error {
	b := tx.Bucket([]byte("drivers"))
	if b == nil {
		return nil
	}
	updates := map[string][]byte{}
	if err := b.ForEach(func(k, v []byte) error {
		if v == nil {
			return nil
		}
		var d map[string]any
		if err := json.Unmarshal(v, &d); err != nil || d == nil {
			return nil
		}
		if d["type"] != "pca9685" {
			return nil
		}
		changed := false
		for _, field := range []string{"config", "parameters"} {
			if params, ok := d[field].(map[string]any); ok && fixFrequencyParam(params) {
				changed = true
			}
		}
		if !changed {
			return nil
		}
		updated, err := json.Marshal(d)
		if err != nil {
			return err
		}
		log.Printf("pca9685 driver %q: frequency below 24 Hz replaced by %v Hz, which runs the chip as reef-pi 6 did", d["name"], frequencyOf(d))
		updates[string(k)] = updated
		return nil
	}); err != nil {
		return err
	}
	for k, v := range updates {
		if err := b.Put([]byte(k), v); err != nil {
			return err
		}
	}
	return nil
}

// fixFrequencyParam replaces a frequency of 1 - 23 Hz in params, stored as a
// number or as a numeric string, keeping its kind. It reports whether it did.
func fixFrequencyParam(params map[string]any) bool {
	changed := false
	for _, key := range []string{"Frequency", "frequency"} {
		switch v := params[key].(type) {
		case float64:
			if v == float64(int(v)) && v >= 1 && v < 24 {
				params[key] = float64(pca9685Frequency(int(v)))
				changed = true
			}
		case string:
			if f, err := strconv.Atoi(v); err == nil && f >= 1 && f < 24 {
				params[key] = strconv.Itoa(pca9685Frequency(f))
				changed = true
			}
		}
	}
	return changed
}

// pca9685Frequency returns the frequency to store for a PCA9685 that reef-pi 6
// was set to f Hz, so that 7.0 writes the prescale the chip ran at.
// reef-pi 6 computed the prescale as 25 MHz / (4096 * f) - 1, in integer
// division, and its 8-bit register kept the low 8 bits. 7.0 computes it the
// same way but only accepts 24 - 1500 Hz, and not every prescale comes from
// some frequency in that range. So it picks the frequency whose prescale is
// nearest to the old one and, among those, the one nearest to the frequency
// the chip ran at.
func pca9685Frequency(f int) int {
	prescale := func(f int) int { return 25000000/(4096*f) - 1 }
	old := prescale(f) & 0xff
	ran := 25000000 / (4096 * float64(old+1))
	best, bestGap, bestDrift := 0, math.MaxInt, math.Inf(1)
	for g := 24; g <= 1500; g++ {
		gap := prescale(g) - old
		if gap < 0 {
			gap = -gap
		}
		drift := math.Abs(float64(g) - ran)
		if gap < bestGap || (gap == bestGap && drift < bestDrift) {
			best, bestGap, bestDrift = g, gap, drift
		}
	}
	return best
}

func frequencyOf(d map[string]any) any {
	for _, field := range []string{"parameters", "config"} {
		if params, ok := d[field].(map[string]any); ok {
			for _, key := range []string{"Frequency", "frequency"} {
				if v, ok := params[key]; ok {
					return v
				}
			}
		}
	}
	return nil
}

// fixTelemetryHistoryLimits writes the default history limits into the
// telemetry config where they are missing, null or below 1. reef-pi 1.x saved
// the config without them, and the API accepts any number, so such a config
// loads them as 0 or less: telemetry.Initialize has always replaced those at
// load time, because a stats ring cannot hold fewer than one reading. Storing
// the defaults makes the database say what reef-pi runs with. A limit of 1 or
// more is kept. Values it cannot read (not a number) are left alone, as is a
// config that is not a JSON object. The bucket, key and limits are written out
// here, not taken from the telemetry code, so this migration keeps doing what
// it does when that code changes.
func fixTelemetryHistoryLimits(tx *bolt.Tx) error {
	b := tx.Bucket([]byte("reef-pi"))
	if b == nil {
		return nil
	}
	raw := b.Get([]byte("telemetry"))
	if raw == nil {
		return nil
	}
	var c map[string]any
	if err := json.Unmarshal(raw, &c); err != nil || c == nil {
		return nil
	}
	changed := false
	for _, limit := range []struct {
		key   string
		value float64
	}{
		{"current_limit", 24 * 60},
		{"historical_limit", 24 * 30},
	} {
		switch v := c[limit.key].(type) {
		case nil:
		case float64:
			if v >= 1 {
				continue
			}
		default:
			continue
		}
		log.Printf("telemetry: %s %v replaced by the default %v", limit.key, c[limit.key], limit.value)
		c[limit.key] = limit.value
		changed = true
	}
	if !changed {
		return nil
	}
	updated, err := json.Marshal(c)
	if err != nil {
		return err
	}
	return b.Put([]byte("telemetry"), updated)
}

// writeTasmotaOutput gives each tasmota-http driver saved without an Output
// the Output "1" it has always run with. reef-pi 6 and older saved these
// drivers with only an address; reef-pi used "1" when Output was missing
// until 7.0 made it required, so such a driver would no longer load.
// A numeric Output (saved through the API) is stored as its string, the form
// the UI writes. The driver keeps its settings in "config" and in
// "parameters", both fixed, each keeping the key case it already uses (the
// UI writes lower-case config keys, reef-pi Title-case parameters). Entries
// it cannot read are left alone. The default is written out here, not taken
// from the driver, so this migration keeps doing what it does when that code
// changes.
func writeTasmotaOutput(tx *bolt.Tx) error {
	b := tx.Bucket([]byte("drivers"))
	if b == nil {
		return nil
	}
	updates := map[string][]byte{}
	if err := b.ForEach(func(k, v []byte) error {
		if v == nil {
			return nil
		}
		var d map[string]any
		if err := json.Unmarshal(v, &d); err != nil || d == nil {
			return nil
		}
		if d["type"] != "tasmota-http" {
			return nil
		}
		changed := false
		for field, key := range map[string]string{"config": "output", "parameters": "Output"} {
			if params, ok := d[field].(map[string]any); ok && fixOutputParam(params, key) {
				changed = true
			}
		}
		if !changed {
			return nil
		}
		updated, err := json.Marshal(d)
		if err != nil {
			return err
		}
		log.Printf("tasmota-http driver %q: Output written as reef-pi ran it", d["name"])
		updates[string(k)] = updated
		return nil
	}); err != nil {
		return err
	}
	for k, v := range updates {
		if err := b.Put([]byte(k), v); err != nil {
			return err
		}
	}
	return nil
}

// fixOutputParam writes the Output "1" under key when params has no output
// key in any case, or a null one, and turns a whole number Output into its
// string. It reports whether it changed params.
func fixOutputParam(params map[string]any, key string) bool {
	for k, v := range params {
		if strings.EqualFold(k, "output") {
			key = k
			if v != nil {
				break
			}
		}
	}
	switch v := params[key].(type) {
	case nil:
		params[key] = "1"
		return true
	case float64:
		if v == math.Trunc(v) && !math.IsInf(v, 0) {
			params[key] = strconv.FormatInt(int64(v), 10)
			return true
		}
	}
	return false
}
