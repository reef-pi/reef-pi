package device_manager

import (
	"errors"
	"testing"

	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
)

type noBucketStore struct{ storage.Store }

func (noBucketStore) CreateBucket(string) error { return errors.New("disk full") }

func TestNewReportsDriverStoreFailure(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := settings.DefaultSettings
	s.Capabilities.DevMode = true
	if dm, err := New(s, noBucketStore{store}, telemetry.TestTelemetry(store)); err == nil || dm != nil {
		t.Fatalf("got %v, %v; want an error", dm, err)
	}
}
