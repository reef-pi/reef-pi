package storage

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	bolt "go.etcd.io/bbolt"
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

func TestOpenStampsFreshDatabaseWithoutBackup(t *testing.T) {
	path := filepath.Join(t.TempDir(), "reef-pi.db")
	if err := openAndClose(t, path); err != nil {
		t.Fatal(err)
	}
	if v, ok := storedVersion(t, path); !ok || v != LatestSchema() {
		t.Fatalf("expected fresh database at v%d, got v%d (stored: %v)", LatestSchema(), v, ok)
	}
	if backups, _ := filepath.Glob(path + ".pre-v*"); len(backups) != 0 {
		t.Fatalf("expected no backup for a fresh database, got %v", backups)
	}
}

func TestOpenMigratesLegacyDatabaseAfterBackup(t *testing.T) {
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
	// The backup is the database as it was: unversioned, with its data.
	if _, ok := storedVersion(t, path+".pre-v2"); ok {
		t.Fatal("expected the backup to be taken before the version stamp")
	}
	backup, err := NewStore(path + ".pre-v2")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := backup.RawGet(EquipmentBucket, "1")
	backup.Close()
	if err != nil || !strings.Contains(string(raw), `"name":"Heater"`) {
		t.Fatalf("expected the backup to hold the equipment, got %s (%v)", raw, err)
	}
	if _, err := os.Stat(path + ".pre-v2.tmp"); !os.IsNotExist(err) {
		t.Fatal("expected no temporary backup file to be left")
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
	if err := os.WriteFile(path+".pre-v"+strconv.Itoa(LatestSchema()+1), []byte("backup"), 0600); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	err = openAndClose(t, path)
	if !errors.Is(err, ErrSchemaTooNew) {
		t.Fatalf("expected ErrSchemaTooNew, got %v", err)
	}
	if !strings.Contains(err.Error(), path+".pre-v") {
		t.Fatalf("expected the error to name the backup to restore, got %v", err)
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
