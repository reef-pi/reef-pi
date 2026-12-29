//go:build linux

package hal

import (
	"errors"
	"slices"
	"testing"

	reefhal "github.com/reef-pi/reef-pi/hal"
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
			if err := p.Write(v); err != nil || written(t, p) != v {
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
		if err := p.Write(initial); err == nil || written(t, p) == initial {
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
	if err := p.Write(true); !errors.Is(err, busy) || written(t, p) {
		t.Fatal(err)
	}
	if err := p.Close(); err != nil {
		t.Fatal(err)
	}
}

type fakeInput struct {
	values []int
	reads  int
	closed int
	fail   error
}

func (i *fakeInput) Value() (int, error) {
	if i.fail != nil {
		return 0, i.fail
	}
	v := i.values[i.reads%len(i.values)]
	i.reads++
	return v, nil
}
func (i *fakeInput) Close() error { i.closed++; return nil }

func TestInputLineIsHeldAcrossReads(t *testing.T) {
	in := &fakeInput{values: []int{1, 0, 1}}
	var requests int
	d := &digitalPin{requestInput: func() (inputLine, error) {
		requests++
		return in, nil
	}}
	p := &pin{digitalPin: d}
	for _, want := range []bool{true, false, true} {
		got, err := p.Read()
		if err != nil || got != want {
			t.Fatal(got, err)
		}
	}
	if requests != 1 || in.closed != 0 {
		t.Fatalf("input should be requested once and held, requests=%d closed=%d", requests, in.closed)
	}
	if err := p.Close(); err != nil || in.closed != 1 {
		t.Fatal("close must release the held input", err, in.closed)
	}
}

func TestDirectionSwitchReleasesTheOtherLine(t *testing.T) {
	in := &fakeInput{values: []int{1}}
	out := &fakeOutput{}
	d := &digitalPin{
		request:      func(v int) (outputLine, error) { out.writes = append(out.writes, v); return out, nil },
		requestInput: func() (inputLine, error) { return in, nil },
	}
	if _, err := d.Read(); err != nil {
		t.Fatal(err)
	}
	if err := d.Write(1); err != nil {
		t.Fatal(err)
	}
	if in.closed != 1 {
		t.Fatalf("writing must release the input line first, closed=%d", in.closed)
	}
	if _, err := d.Read(); err != nil {
		t.Fatal(err)
	}
	if out.closed != 1 {
		t.Fatalf("reading must release the output line first, closed=%d", out.closed)
	}
}

func TestFailedReadDropsInputLine(t *testing.T) {
	in := &fakeInput{fail: errors.New("read failed")}
	var requests int
	d := &digitalPin{requestInput: func() (inputLine, error) { requests++; return in, nil }}
	if _, err := d.Read(); err == nil {
		t.Fatal("expected read error")
	}
	if in.closed != 1 {
		t.Fatal("a failed line should be released")
	}
	in.fail = nil
	in.values = []int{0}
	if _, err := d.Read(); err != nil || requests != 2 {
		t.Fatal("next read should request the line again", err, requests)
	}
}

// written returns the state a latch-only output last wrote. Such a driver
// cannot ask the device, so LastState must say so.
func written(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if !errors.Is(err, reefhal.ErrStateNotReported) {
		t.Fatalf("LastState error = %v, want ErrStateNotReported", err)
	}
	return on
}
