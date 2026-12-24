package daemon

import (
	"testing"
	"time"
)

type recordedWrite struct {
	id, msg string
	count   int
}

func TestErrorLogLimiterCoalescesRepeats(t *testing.T) {
	var writes []recordedWrite
	l := newErrorLogLimiter(time.Minute, func(id, msg string, n int) error {
		writes = append(writes, recordedWrite{id, msg, n})
		return nil
	})
	now := time.Date(2026, 12, 24, 8, 0, 0, 0, time.UTC)
	l.now = func() time.Time { return now }
	var flushes []func()
	l.afterFunc = func(_ time.Duration, f func()) { flushes = append(flushes, f) }

	for i := 0; i < 5; i++ {
		if err := l.Log("tc-1", "read failed"); err != nil {
			t.Fatal(err)
		}
	}
	if err := l.Log("ato-1", "other error"); err != nil {
		t.Fatal(err)
	}
	if len(writes) != 2 || writes[0].count != 1 || writes[1].id != "ato-1" {
		t.Fatalf("expected one immediate write per id, got %+v", writes)
	}
	if len(flushes) != 1 {
		t.Fatalf("expected one scheduled flush for the repeats, got %d", len(flushes))
	}

	now = now.Add(time.Minute)
	flushes[0]()
	if len(writes) != 3 || writes[2] != (recordedWrite{"tc-1", "read failed", 4}) {
		t.Fatalf("expected the four repeats to be written once, got %+v", writes)
	}

	// Nothing pending: a second flush writes nothing.
	flushes[0]()
	if len(writes) != 3 {
		t.Fatalf("expected no extra write, got %+v", writes)
	}

	now = now.Add(2 * time.Minute)
	if err := l.Log("tc-1", "read failed again"); err != nil {
		t.Fatal(err)
	}
	if len(writes) != 4 || writes[3].count != 1 {
		t.Fatalf("expected an immediate write after the interval, got %+v", writes)
	}
}
