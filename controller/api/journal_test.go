package api

import (
	"context"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	journalModule "github.com/reef-pi/reef-pi/controller/modules/journal"
)

func newJournalTestServer(t *testing.T) (*ReefPiServer, *journalModule.Subsystem, string) {
	t.Helper()
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { con.Store().Close() })
	journal := journalModule.New(con)
	if err := journal.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := journal.Create(journalModule.Parameter{Name: "Alkalinity", Unit: "dKH"}); err != nil {
		t.Fatal(err)
	}
	params, err := journal.List()
	if err != nil || len(params) != 1 {
		t.Fatalf("expected one journal parameter, got %#v (%v)", params, err)
	}
	return NewReefPiServer(ServerConfig{Journal: journal}), journal, params[0].ID
}

func recordedEntries(t *testing.T, journal *journalModule.Subsystem, id string) []journalModule.Entry {
	t.Helper()
	usage, err := journal.Usage(id)
	if err != nil {
		t.Fatal(err)
	}
	entries := make([]journalModule.Entry, 0, len(usage.Current))
	for _, m := range usage.Current {
		entries = append(entries, m.(journalModule.Entry))
	}
	return entries
}

func TestRecordJournalEntryKeepsRequestTimestamp(t *testing.T) {
	server, journal, id := newJournalTestServer(t)
	measured := time.Date(2026, time.December, 20, 9, 30, 0, 0, time.UTC)
	comment := "test kit"

	response, err := server.RecordJournalEntry(context.Background(), gen.RecordJournalEntryRequestObject{
		Id:   id,
		Body: &gen.JournalEntry{Value: 8.4, Comment: &comment, Timestamp: &measured},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := response.(gen.RecordJournalEntry200JSONResponse); !ok {
		t.Fatalf("expected 200 response, got %#v", response)
	}

	entries := recordedEntries(t, journal, id)
	if len(entries) != 1 {
		t.Fatalf("expected one entry, got %#v", entries)
	}
	got := time.Time(entries[0].Timestamp)
	if !got.Equal(measured) {
		t.Fatalf("expected entry at %v, got %v", measured, got)
	}
	if got.Location() != time.Local {
		t.Fatalf("expected entry in the controller's time zone, got %v", got.Location())
	}
	if entries[0].Value != 8.4 || entries[0].Comment != comment {
		t.Fatalf("unexpected entry: %#v", entries[0])
	}
}

func TestRecordJournalEntryWithoutTimestampUsesNow(t *testing.T) {
	server, journal, id := newJournalTestServer(t)
	before := time.Now()

	response, err := server.RecordJournalEntry(context.Background(), gen.RecordJournalEntryRequestObject{
		Id:   id,
		Body: &gen.JournalEntry{Value: 420},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := response.(gen.RecordJournalEntry200JSONResponse); !ok {
		t.Fatalf("expected 200 response, got %#v", response)
	}

	entries := recordedEntries(t, journal, id)
	if len(entries) != 1 {
		t.Fatalf("expected one entry, got %#v", entries)
	}
	got := time.Time(entries[0].Timestamp)
	if got.Before(before) || got.After(time.Now()) {
		t.Fatalf("expected entry time between %v and now, got %v", before, got)
	}
}
