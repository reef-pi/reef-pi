//go:build !windows
// +build !windows

package storage

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestBackupWritesValidDatabase(t *testing.T) {
	dir := t.TempDir()
	s, err := NewStore(filepath.Join(dir, "live.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.CreateBucket(ReefPiBucket); err != nil {
		t.Fatal(err)
	}
	if err := s.Update(ReefPiBucket, "k", map[string]string{"v": "1"}); err != nil {
		t.Fatal(err)
	}

	var buf bytes.Buffer
	n, err := s.Backup(&buf)
	if err != nil {
		t.Fatal(err)
	}
	if n == 0 || int64(buf.Len()) != n {
		t.Fatalf("expected %d backup bytes, got %d", n, buf.Len())
	}
	backup := filepath.Join(dir, "backup.db")
	if err := os.WriteFile(backup, buf.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	if err := ValidateDatabaseFile(backup); err != nil {
		t.Fatalf("expected the backup to be a valid reef-pi database: %v", err)
	}
}

func TestValidateDatabaseFileRejectsBadFiles(t *testing.T) {
	dir := t.TempDir()

	notDB := filepath.Join(dir, "not.db")
	if err := os.WriteFile(notDB, []byte("not a database"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := ValidateDatabaseFile(notDB); err == nil {
		t.Error("expected a text file to be rejected")
	}

	emptyDB := filepath.Join(dir, "empty.db")
	s, err := NewStore(emptyDB)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if err := ValidateDatabaseFile(emptyDB); err == nil {
		t.Error("expected a database without the reef-pi bucket to be rejected")
	}
}
