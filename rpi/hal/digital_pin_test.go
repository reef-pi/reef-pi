//go:build linux

package hal

import (
	"errors"
	"slices"
	"testing"
)

type fakeOutput struct {
	writes []int
	closed int
	fail   error
}

func (o *fakeOutput) SetValue(v int) error {
	if o.fail != nil {
		return o.fail
	}
	o.writes = append(o.writes, v)
	return nil
}
func (o *fakeOutput) Close() error { o.closed++; return nil }

func TestSingleLineOutput(t *testing.T) {
	for _, initial := range []bool{true, false} {
		out := &fakeOutput{}
		var requests int
		d := &digitalPin{request: func(v int) (outputLine, error) {
			requests++
			out.writes = append(out.writes, v)
			return out, nil
		}}
		p := &pin{digitalPin: d}
		for _, v := range []bool{initial, !initial} {
			if err := p.Write(v); err != nil || p.LastState() != v {
				t.Fatal(err, v)
			}
		}
		want := []int{0, 1}
		if initial {
			want = []int{1, 0}
		}
		if requests != 1 || !slices.Equal(out.writes, want) {
			t.Fatal(requests, out.writes)
		}
		out.fail = errors.New("write failed")
		if err := p.Write(initial); err == nil || p.LastState() == initial {
			t.Fatal("failed write changed state")
		}
		if p.Close() != nil || p.Close() != nil || out.closed != 1 {
			t.Fatal("output must be released once")
		}
	}
}

func TestBusyOutput(t *testing.T) {
	busy := errors.New("busy")
	p := &pin{digitalPin: &digitalPin{request: func(int) (outputLine, error) { return nil, busy }}}
	if err := p.Write(true); !errors.Is(err, busy) || p.LastState() {
		t.Fatal(err)
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
}
