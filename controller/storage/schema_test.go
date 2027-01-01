package storage

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	bolt "go.etcd.io/bbolt"
	"golang.org/x/crypto/bcrypt"
)

func withMigrations(t *testing.T, ms []Migration) {
	t.Helper()
	if err := checkMigrations(ms); err != nil {
		t.Fatal(err)
	}
	saved := migrations
	migrations = ms
	t.Cleanup(func() { migrations = saved })
}

// legacyDB writes a database the way releases before versioning did: data
// buckets, no schema bucket.
func legacyDB(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "reef-pi.db")
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateBucket(ReefPiBucket); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateBucket(EquipmentBucket); err != nil {
		t.Fatal(err)
	}
	if err := s.RawUpdate(EquipmentBucket, "1", []byte(`{"id":"1","name":"Heater","outlet":"1"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func storedVersion(t *testing.T, path string) (int, bool) {
	t.Helper()
	db, err := bolt.Open(path, 0600, &bolt.Options{ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var v int
	var found bool
	if err := db.View(func(tx *bolt.Tx) error {
		b := tx.Bucket([]byte(MetaBucket))
		if b == nil {
			return nil
		}
		raw := b.Get([]byte(schemaVersionKey))
		if raw == nil {
			return nil
		}
		found = true
		var err error
		v, err = strconv.Atoi(string(raw))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return v, found
}

func stamp(t *testing.T, path string, version int) {
	t.Helper()
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.db.Update(func(tx *bolt.Tx) error { return stampSchema(tx, version) }); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
}

func openAndClose(t *testing.T, path string) error {
	t.Helper()
	s, err := Open(path)
	if err != nil {
		return err
	}
	return s.Close()
}

func TestMigrationsAreContiguous(t *testing.T) {
	if err := checkMigrations(migrations); err != nil {
		t.Fatal(err)
	}
	noop := func(*bolt.Tx) error { return nil }
	if err := checkMigrations([]Migration{{Version: 1, Up: noop}, {Version: 3, Up: noop}}); err == nil {
		t.Error("expected a gap in versions to be rejected")
	}
	if err := checkMigrations([]Migration{{Version: 1}}); err == nil {
		t.Error("expected a migration without Up to be rejected")
	}
}

func TestOpenStampsFreshDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "reef-pi.db")
	if err := openAndClose(t, path); err != nil {
		t.Fatal(err)
	}
	if v, ok := storedVersion(t, path); !ok || v != LatestSchema() {
		t.Fatalf("expected fresh database at v%d, got v%d (stored: %v)", LatestSchema(), v, ok)
	}
}

func TestOpenMigratesLegacyDatabase(t *testing.T) {
	ran := 0
	withMigrations(t, []Migration{
		{Version: 1, Name: "one", Up: func(*bolt.Tx) error { ran++; return nil }},
		{Version: 2, Name: "two", Up: func(*bolt.Tx) error { ran++; return nil }},
	})
	path := legacyDB(t)

	if err := openAndClose(t, path); err != nil {
		t.Fatal(err)
	}
	if ran != 2 {
		t.Fatalf("expected both migrations to run once, ran %d", ran)
	}
	if v, _ := storedVersion(t, path); v != 2 {
		t.Fatalf("expected v2, got v%d", v)
	}
	if files, _ := filepath.Glob(path + ".*"); len(files) != 0 {
		t.Fatalf("expected no file besides the database, got %v", files)
	}

	if err := openAndClose(t, path); err != nil {
		t.Fatal(err)
	}
	if ran != 2 {
		t.Fatalf("expected no migration on the second open, ran %d in total", ran)
	}
}

func TestOpenRunsOnlyPendingMigrations(t *testing.T) {
	var ran []int
	up := func(v int) func(*bolt.Tx) error {
		return func(*bolt.Tx) error { ran = append(ran, v); return nil }
	}
	withMigrations(t, []Migration{
		{Version: 1, Name: "one", Up: up(1)},
		{Version: 2, Name: "two", Up: up(2)},
		{Version: 3, Name: "three", Up: up(3)},
	})
	path := legacyDB(t)
	stamp(t, path, 1)

	if err := openAndClose(t, path); err != nil {
		t.Fatal(err)
	}
	if len(ran) != 2 || ran[0] != 2 || ran[1] != 3 {
		t.Fatalf("expected migrations 2 and 3 in order, got %v", ran)
	}
}

func TestOpenLeavesDatabaseUnchangedWhenMigrationFails(t *testing.T) {
	withMigrations(t, []Migration{
		{Version: 1, Name: "rename name", Up: func(tx *bolt.Tx) error {
			return tx.Bucket([]byte(EquipmentBucket)).Put([]byte("1"), []byte(`{"changed":true}`))
		}},
		{Version: 2, Name: "fails", Up: func(*bolt.Tx) error { return errors.New("boom") }},
	})
	path := legacyDB(t)

	err := openAndClose(t, path)
	if err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("expected the migration error, got %v", err)
	}
	if _, ok := storedVersion(t, path); ok {
		t.Fatal("expected no version stamp after a failed migration")
	}
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	raw, err := s.RawGet(EquipmentBucket, "1")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), `"name":"Heater"`) {
		t.Fatalf("expected the first migration to be rolled back, got %s", raw)
	}
}

func TestOpenRefusesNewerSchema(t *testing.T) {
	path := legacyDB(t)
	stamp(t, path, LatestSchema()+1)
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	err = openAndClose(t, path)
	if !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("expected ErrSchemaTooNew, got %v", err)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("expected a newer database to be left untouched")
	}
}

// This is the shape a real migration should take: it reads and writes raw
// JSON, so it keeps working after the module's struct changes again.
func TestMigrationRenamingAStoredField(t *testing.T) {
	withMigrations(t, []Migration{
		{Version: 1, Name: "stamp schema version", Up: func(*bolt.Tx) error { return nil }},
		{Version: 2, Name: "equipment: outlet -> outlet_id", Up: func(tx *bolt.Tx) error {
			b := tx.Bucket([]byte(EquipmentBucket))
			if b == nil {
				return nil
			}
			return b.ForEach(func(k, v []byte) error {
				var item map[string]any
				if err := json.Unmarshal(v, &item); err != nil {
					return err
				}
				if outlet, ok := item["outlet"]; ok {
					item["outlet_id"] = outlet
					delete(item, "outlet")
				}
				out, err := json.Marshal(item)
				if err != nil {
					return err
				}
				return b.Put(k, out)
			})
		}},
	})
	path := legacyDB(t)
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var got map[string]any
	if err := s.Get(EquipmentBucket, "1", &got); err != nil {
		t.Fatal(err)
	}
	if got["outlet_id"] != "1" || got["outlet"] != nil || got["name"] != "Heater" {
		t.Fatalf("unexpected migrated equipment: %v", got)
	}
}

func TestValidateDatabaseFileChecksSchema(t *testing.T) {
	older := legacyDB(t)
	if err := ValidateDatabaseFile(older); err != nil {
		t.Fatalf("expected an older database to be accepted: %v", err)
	}
	stamp(t, older, LatestSchema())
	if err := ValidateDatabaseFile(older); err != nil {
		t.Fatalf("expected a current database to be accepted: %v", err)
	}
	stamp(t, older, LatestSchema()+1)
	if err := ValidateDatabaseFile(older); !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("expected a newer database to be rejected, got %v", err)
	}
}

func TestNegativeSchemaVersionIsRefused(t *testing.T) {
	path := legacyDB(t)
	stamp(t, path, -1)
	if err := openAndClose(t, path); err == nil || !strings.Contains(err.Error(), "invalid schema version") {
		t.Fatalf("expected Open to refuse a negative version, got %v", err)
	}
	if err := ValidateDatabaseFile(path); err == nil || !strings.Contains(err.Error(), "invalid schema version") {
		t.Fatalf("expected a restore upload with a negative version to be refused, got %v", err)
	}
}

func TestValidateDatabaseFileDryRunsMigrations(t *testing.T) {
	ran := 0
	withMigrations(t, []Migration{
		{Version: 1, Name: "changes data", Up: func(tx *bolt.Tx) error {
			ran++
			return tx.Bucket([]byte(EquipmentBucket)).Put([]byte("1"), []byte(`{"changed":true}`))
		}},
	})
	path := legacyDB(t)
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := ValidateDatabaseFile(path); err != nil {
		t.Fatalf("expected a migratable database to be accepted: %v", err)
	}
	if ran != 1 {
		t.Fatalf("expected the pending migration to be tried once, ran %d", ran)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("expected the dry run to leave the upload unchanged")
	}
	if _, ok := storedVersion(t, path); ok {
		t.Fatal("expected no version stamp after a dry run")
	}

	withMigrations(t, []Migration{
		{Version: 1, Name: "fails", Up: func(*bolt.Tx) error { return errors.New("bad record") }},
	})
	if err := ValidateDatabaseFile(path); err == nil || !strings.Contains(err.Error(), "bad record") {
		t.Fatalf("expected a database whose migration fails to be refused, got %v", err)
	}
}

func TestOpenReadOnlyLeavesAnySchema(t *testing.T) {
	for name, version := range map[string]int{"unversioned": -2, "older": 0, "newer": LatestSchema() + 1} {
		t.Run(name, func(t *testing.T) {
			path := legacyDB(t)
			if version >= 0 {
				stamp(t, path, version)
			}
			before, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			s, err := OpenReadOnly(path)
			if err != nil {
				t.Fatal(err)
			}
			raw, err := s.RawGet(EquipmentBucket, "1")
			if err != nil || !strings.Contains(string(raw), "Heater") {
				t.Fatalf("expected to read the equipment, got %s (%v)", raw, err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			after, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(before, after) {
				t.Fatal("expected a read-only open to leave the database unchanged")
			}
		})
	}
}

func TestMigrationHashesPlaintextPassword(t *testing.T) {
	hashed, err := bcrypt.GenerateFromPassword([]byte("secret"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	for name, tc := range map[string]struct {
		stored string // credentials JSON; empty: none stored
		check  func(t *testing.T, after map[string]any)
	}{
		"plaintext from 6.0": {
			stored: `{"user":"reef-pi","password":"reef-pi"}`,
			check: func(t *testing.T, after map[string]any) {
				hash, _ := after["password"].(string)
				if bcrypt.CompareHashAndPassword([]byte(hash), []byte("reef-pi")) != nil {
					t.Fatalf("expected a bcrypt hash of the old password, got %q", hash)
				}
				if cost, _ := bcrypt.Cost([]byte(hash)); cost != 14 {
					t.Fatalf("expected cost 14, got %d", cost)
				}
				if after["user"] != "reef-pi" {
					t.Fatalf("expected the user name kept, got %v", after["user"])
				}
			},
		},
		"already hashed": {
			stored: `{"user":"reef-pi","password":"` + string(hashed) + `"}`,
			check: func(t *testing.T, after map[string]any) {
				if after["password"] != string(hashed) {
					t.Fatalf("expected the hash left alone, got %v", after["password"])
				}
			},
		},
		"empty password from 6.0": {
			stored: `{"user":"reef-pi","password":""}`,
			check: func(t *testing.T, after map[string]any) {
				hash, _ := after["password"].(string)
				if bcrypt.CompareHashAndPassword([]byte(hash), []byte("")) != nil {
					t.Fatalf("expected a bcrypt hash of the empty password, got %q", hash)
				}
			},
		},
		"plaintext that starts like a hash": {
			stored: `{"user":"reef-pi","password":"$2cool4u"}`,
			check: func(t *testing.T, after map[string]any) {
				hash, _ := after["password"].(string)
				if bcrypt.CompareHashAndPassword([]byte(hash), []byte("$2cool4u")) != nil {
					t.Fatalf("expected a bcrypt hash of the old password, got %q", hash)
				}
			},
		},
		"plaintext longer than 72 bytes": {
			stored: `{"user":"reef-pi","password":"` + strings.Repeat("long passphrase ", 5) + `"}`,
			check: func(t *testing.T, after map[string]any) {
				hash, _ := after["password"].(string)
				if bcrypt.CompareHashAndPassword([]byte(hash), []byte(strings.Repeat("long passphrase ", 5))) != nil {
					t.Fatalf("expected the whole old password to sign in, got %q", hash)
				}
			},
		},
		"null credentials": {
			stored: `null`,
			check:  hashOfEmptyPassword,
		},
		"no password field": {
			stored: `{"user":"reef-pi"}`,
			check: func(t *testing.T, after map[string]any) {
				hashOfEmptyPassword(t, after)
				if after["user"] != "reef-pi" {
					t.Fatalf("expected the user name kept, got %v", after["user"])
				}
			},
		},
		"null password": {
			stored: `{"user":"reef-pi","password":null}`,
			check:  hashOfEmptyPassword,
		},
		"no credentials": {},
	} {
		t.Run(name, func(t *testing.T) {
			path := legacyDB(t)
			if tc.stored != "" {
				s, err := NewStore(path)
				if err != nil {
					t.Fatal(err)
				}
				if err := s.RawUpdate(ReefPiBucket, "credentials", []byte(tc.stored)); err != nil {
					t.Fatal(err)
				}
				s.Close()
			}
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			raw, err := s.RawGet(ReefPiBucket, "credentials")
			if tc.stored == "" {
				if err == nil && raw != nil {
					t.Fatalf("expected no credentials to be created, got %s", raw)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			var after map[string]any
			if err := json.Unmarshal(raw, &after); err != nil {
				t.Fatal(err)
			}
			tc.check(t, after)
		})
	}
}

func TestMigrationLeavesUnreadableCredentials(t *testing.T) {
	for _, stored := range []string{`"reef-pi"`, `[1,2]`, `{"user":"reef-pi","pass`} {
		t.Run(stored, func(t *testing.T) {
			path := legacyDB(t)
			s, err := NewStore(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.RawUpdate(ReefPiBucket, "credentials", []byte(stored)); err != nil {
				t.Fatal(err)
			}
			s.Close()
			if err := ValidateDatabaseFile(path); err != nil {
				t.Fatalf("expected the upload to be accepted, got %v", err)
			}
			s, err = Open(path)
			if err != nil {
				t.Fatalf("expected reef-pi to start, got %v", err)
			}
			defer s.Close()
			raw, err := s.RawGet(ReefPiBucket, "credentials")
			if err != nil || string(raw) != stored {
				t.Fatalf("expected the credentials left as %s, got %s (%v)", stored, raw, err)
			}
		})
	}
}

// hashOfEmptyPassword checks that the credentials hold a bcrypt hash of the
// empty password, which is what reef-pi 6.0 compared them with.
func hashOfEmptyPassword(t *testing.T, after map[string]any) {
	t.Helper()
	hash, _ := after["password"].(string)
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte("")) != nil {
		t.Fatalf("expected a bcrypt hash of the empty password, got %q", hash)
	}
}

func TestMigrationFixesLegacyPCA9685Frequency(t *testing.T) {
	stored := map[string]string{
		// As reef-pi 6 saved it through the UI.
		"1": `{"id":"1","name":"lights","type":"pca9685","config":{"Address":64,"Frequency":10},"pinmap":null,"parameters":{"Address":64,"Frequency":10}}`,
		// Through the API, lower-case keys and no parameters.
		"2": `{"id":"2","name":"sump","type":"pca9685","config":{"address":65,"frequency":23},"parameters":null}`,
		"3": `{"id":"3","name":"text","type":"pca9685","config":{"Address":66,"Frequency":"1"},"parameters":{"Address":66,"Frequency":"1"}}`,
		"4": `{"id":"4","name":"valid","type":"pca9685","config":{"Address":67,"Frequency":24},"parameters":{"Address":67,"Frequency":24}}`,
		"5": `{"id":"5","name":"fast","type":"pca9685","config":{"Address":68,"Frequency":1500},"parameters":{"Address":68,"Frequency":1500}}`,
		"6": `{"id":"6","name":"other","type":"rpi","config":{"Frequency":10},"parameters":{"Frequency":10}}`,
		"7": `{"id":"7","name":"broken","type":"pca9685","config":{"Frequency":`,
		"8": `{"id":"8","name":"zero","type":"pca9685","config":{"Address":69,"Frequency":0},"parameters":{"Address":69,"Frequency":0}}`,
	}
	path := legacyDB(t)
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateBucket(DriverBucket); err != nil {
		t.Fatal(err)
	}
	for id, v := range stored {
		if err := s.RawUpdate(DriverBucket, id, []byte(v)); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()

	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	read := func(id string) map[string]any {
		t.Helper()
		raw, err := s.RawGet(DriverBucket, id)
		if err != nil {
			t.Fatal(err)
		}
		var d map[string]any
		if err := json.Unmarshal(raw, &d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	param := func(d map[string]any, field, key string) any {
		params, _ := d[field].(map[string]any)
		return params[key]
	}

	lights := read("1")
	for _, field := range []string{"config", "parameters"} {
		if got := param(lights, field, "Frequency"); got != float64(62) {
			t.Errorf("lights %s: expected the 62 Hz reef-pi 6 ran 10 Hz at, got %v", field, got)
		}
		if got := param(lights, field, "Address"); got != float64(64) {
			t.Errorf("lights %s: expected the address kept, got %v", field, got)
		}
	}
	if lights["name"] != "lights" {
		t.Errorf("expected the name kept, got %v", lights["name"])
	}
	sump := read("2")
	if got := param(sump, "config", "frequency"); got != float64(678) {
		t.Errorf("sump: expected 678 Hz for 23 Hz, got %v", got)
	}
	if sump["parameters"] != nil {
		t.Errorf("sump: expected no parameters created, got %v", sump["parameters"])
	}
	text := read("3")
	if got := param(text, "parameters", "Frequency"); got != "28" {
		t.Errorf("text: expected the string \"28\" for \"1\", got %#v", got)
	}
	for _, id := range []string{"4", "5", "6", "7", "8"} {
		raw, err := s.RawGet(DriverBucket, id)
		if err != nil || string(raw) != stored[id] {
			t.Errorf("driver %s: expected it left as %s, got %s (%v)", id, stored[id], raw, err)
		}
	}
}

// Every frequency reef-pi 6 accepted below 24 Hz becomes one 7.0 accepts, for
// which 7.0 writes the prescale 6 wrote or, when no accepted frequency gives
// that one, the nearest prescale it can write.
func TestPCA9685FrequencyKeepsThePrescale(t *testing.T) {
	// The prescale reef-pi 7.0 writes (drivers/pca9685/pca9685.go).
	prescale7 := func(f int) int { return int(byte(math.Floor(float64(25000000/(4096*f))+0.5) - 1)) }
	gap := func(a, b int) int {
		if a > b {
			return a - b
		}
		return b - a
	}
	for f := 1; f < 24; f++ {
		old := (25000000/(4096*f) - 1) & 0xff
		got := pca9685Frequency(f)
		if got < 24 || got > 1500 {
			t.Errorf("%d Hz: got %d Hz, outside 24 - 1500", f, got)
			continue
		}
		for g := 24; g <= 1500; g++ {
			if gap(prescale7(g), old) < gap(prescale7(got), old) {
				t.Errorf("%d Hz: reef-pi 6 wrote prescale %d; %d Hz gives %d, nearer than %d for %d Hz", f, old, g, prescale7(g), prescale7(got), got)
				break
			}
		}
	}
	// Spot checks: these prescales are reachable, so they are kept exactly.
	for f, want := range map[int]int{10: 62, 20: 124, 22: 290, 23: 678} {
		if got := pca9685Frequency(f); got != want {
			t.Errorf("%d Hz: expected %d Hz, got %d", f, want, got)
		}
	}
}

func TestMigrationFixesTelemetryHistoryLimits(t *testing.T) {
	for _, tc := range []struct{ name, before, after string }{
		{
			// As reef-pi 1.x saved it, before the limits existed.
			name:   "limits missing",
			before: `{"adafruitio":{"enable":false,"token":"","user":"","prefix":""},"notify":true,"throttle":10}`,
			after:  `{"adafruitio":{"enable":false,"token":"","user":"","prefix":""},"notify":true,"throttle":10,"current_limit":1440,"historical_limit":720}`,
		},
		{
			// Saved through the API with an empty or negative limit.
			name:   "limits below 1",
			before: `{"notify":false,"current_limit":0,"historical_limit":-5}`,
			after:  `{"notify":false,"current_limit":1440,"historical_limit":720}`,
		},
		{
			name:   "limits null",
			before: `{"current_limit":null,"historical_limit":null}`,
			after:  `{"current_limit":1440,"historical_limit":720}`,
		},
		{
			name:   "one limit missing",
			before: `{"current_limit":60}`,
			after:  `{"current_limit":60,"historical_limit":720}`,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := legacyDB(t)
			s, err := NewStore(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.RawUpdate(ReefPiBucket, "telemetry", []byte(tc.before)); err != nil {
				t.Fatal(err)
			}
			if err := s.RawUpdate(ReefPiBucket, "settings", []byte(`{"name":"reef-pi"}`)); err != nil {
				t.Fatal(err)
			}
			s.Close()

			s, err = Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			raw, err := s.RawGet(ReefPiBucket, "telemetry")
			if err != nil {
				t.Fatal(err)
			}
			var got, want map[string]any
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal([]byte(tc.after), &want); err != nil {
				t.Fatal(err)
			}
			if g, w := mustJSON(t, got), mustJSON(t, want); g != w {
				t.Errorf("expected %s, got %s", w, g)
			}
			if raw, err := s.RawGet(ReefPiBucket, "settings"); err != nil || string(raw) != `{"name":"reef-pi"}` {
				t.Errorf("expected the settings left alone, got %s (%v)", raw, err)
			}
		})
	}
}

func TestMigrationLeavesTelemetryItCannotFix(t *testing.T) {
	for name, stored := range map[string]string{
		"custom limits": `{"notify":true,"current_limit":60,"historical_limit":48}`,
		"text limits":   `{"current_limit":"60","historical_limit":"48"}`,
		"not an object": `null`,
		"broken":        `{"current_limit":`,
	} {
		t.Run(name, func(t *testing.T) {
			path := legacyDB(t)
			s, err := NewStore(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.RawUpdate(ReefPiBucket, "telemetry", []byte(stored)); err != nil {
				t.Fatal(err)
			}
			s.Close()

			s, err = Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			if raw, err := s.RawGet(ReefPiBucket, "telemetry"); err != nil || string(raw) != stored {
				t.Errorf("expected it left as %s, got %s (%v)", stored, raw, err)
			}
		})
	}
}

func TestTelemetryHistoryLimitsMigrationWithoutTelemetry(t *testing.T) {
	path := legacyDB(t)
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if raw, _ := s.RawGet(ReefPiBucket, "telemetry"); raw != nil {
		t.Errorf("expected no telemetry config created, got %s", raw)
	}

	empty := filepath.Join(t.TempDir(), "other.db")
	s2, err := NewStore(empty)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	if err := s2.db.Update(fixTelemetryHistoryLimits); err != nil {
		t.Errorf("expected a database without the reef-pi bucket to migrate, got %v", err)
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestMigrationWritesTasmotaOutput(t *testing.T) {
	stored := map[string]string{
		// As reef-pi 6.0 saved them (real data from an install).
		"10": `{"id":"10","name":"co2","type":"tasmota-http","config":{"address":"192.168.1.103"},"parameters":{"Address":"192.168.1.103"}}`,
		"3":  `{"id":"3","name":"heater","type":"tasmota-http","config":{"domain or address":"192.168.1.47","address":"192.168.69.125"},"parameters":null}`,
		"6":  `{"id":"6","name":"fan","type":"tasmota-http","config":{"address":"192.168.1.218"},"parameters":null}`,
		// Through the API: a numeric Output, a null one.
		"20": `{"id":"20","name":"pump","type":"tasmota-http","config":{"address":"10.0.0.3","output":2},"parameters":{"Address":"10.0.0.3","Output":2}}`,
		"21": `{"id":"21","name":"null","type":"tasmota-http","config":{"Address":"10.0.0.4","Output":null},"parameters":{"Address":"10.0.0.4","Output":null}}`,
		// Left alone: already a string, a fraction, other types, unreadable.
		"30": `{"id":"30","name":"strip","type":"tasmota-http","config":{"address":"10.0.0.5","output":"1-3"},"parameters":{"Address":"10.0.0.5","Output":"1-3"}}`,
		"31": `{"id":"31","name":"fraction","type":"tasmota-http","config":{"address":"10.0.0.6","output":1.5},"parameters":null}`,
		"32": `{"id":"32","name":"other","type":"hs103","config":{"address":"10.0.0.7"},"parameters":{"Address":"10.0.0.7"}}`,
		"33": `{"id":"33","name":"broken","type":"tasmota-http","config":{"address":`,
		"34": `{"id":"34","name":"no params","type":"tasmota-http","config":null,"parameters":null}`,
	}
	path := legacyDB(t)
	s, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateBucket(DriverBucket); err != nil {
		t.Fatal(err)
	}
	for id, v := range stored {
		if err := s.RawUpdate(DriverBucket, id, []byte(v)); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()

	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for id, want := range map[string]string{
		"10": `{"id":"10","name":"co2","type":"tasmota-http","config":{"address":"192.168.1.103","output":"1"},"parameters":{"Address":"192.168.1.103","Output":"1"}}`,
		"3":  `{"id":"3","name":"heater","type":"tasmota-http","config":{"domain or address":"192.168.1.47","address":"192.168.69.125","output":"1"},"parameters":null}`,
		"6":  `{"id":"6","name":"fan","type":"tasmota-http","config":{"address":"192.168.1.218","output":"1"},"parameters":null}`,
		"20": `{"id":"20","name":"pump","type":"tasmota-http","config":{"address":"10.0.0.3","output":"2"},"parameters":{"Address":"10.0.0.3","Output":"2"}}`,
		"21": `{"id":"21","name":"null","type":"tasmota-http","config":{"Address":"10.0.0.4","Output":"1"},"parameters":{"Address":"10.0.0.4","Output":"1"}}`,
	} {
		raw, err := s.RawGet(DriverBucket, id)
		if err != nil {
			t.Fatal(err)
		}
		var got, w any
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal([]byte(want), &w); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, w) {
			t.Errorf("driver %s:\n got  %s\n want %s", id, raw, want)
		}
	}
	for _, id := range []string{"30", "31", "32", "33", "34"} {
		raw, err := s.RawGet(DriverBucket, id)
		if err != nil || string(raw) != stored[id] {
			t.Errorf("driver %s: expected it left as %s, got %s (%v)", id, stored[id], raw, err)
		}
	}
}
