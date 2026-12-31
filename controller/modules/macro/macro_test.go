package macro

import (
	"errors"
	"testing"
	"time"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/storage"
)

type listErrorRepository struct {
	repository
	err error
}

func (r listErrorRepository) List() ([]Macro, error) {
	return nil, r.err
}

func TestMacro(t *testing.T) {
	c, err := controller.TestController()
	defer c.Store().Close()

	if err != nil {
		t.Fatal(err)
	}
	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}
	// On with b=false is always a no-op (water-full signal, nothing to run)
	if err := s.On("", false); err != nil {
		t.Error("On(false) should be a no-op for macro subsystem, got error:", err)
	}
	// On with b=true and a missing ID should return an error
	if err := s.On("", true); err == nil {
		t.Error("On(true) with invalid macro ID should return an error")
	}
	s.Start()

	steps := []Step{
		{Type: "equipment", Config: []byte("{}")},
	}
	m := Macro{Name: "Foo", Steps: steps}
	if err := s.Create(m); err != nil {
		t.Fatal("Create failed:", err)
	}

	macros, err := s.List()
	if err != nil {
		t.Fatal("List failed:", err)
	}
	if len(macros) != 1 {
		t.Fatalf("Expected 1 macro, got %d", len(macros))
	}
	id := macros[0].ID

	got, err := s.Get(id)
	if err != nil {
		t.Fatal("Get failed:", err)
	}
	got.Name = "Bar"
	if err := s.Update(id, got); err != nil {
		t.Fatal("Update failed:", err)
	}

	if err := s.Run(got, false); err != nil {
		t.Error("Run failed:", err)
	}

	if err := s.Delete(id); err != nil {
		t.Fatal("Delete failed:", err)
	}
	s.Stop()
}

func TestMacroInUseAndGetEntity(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()

	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}
	s.Start()

	// Create a macro with an equipment step
	steps := []Step{
		{Type: "equipment", Config: []byte(`{"id":"42","on":true}`)},
	}
	m := Macro{Name: "TestMacro", Steps: steps}
	if err := s.Create(m); err != nil {
		t.Fatal("Failed to create macro:", err)
	}

	// InUse for equipment type — should find macro
	deps, err := s.InUse("equipment", "42")
	if err != nil {
		t.Error("InUse(equipment) should not error:", err)
	}
	if len(deps) == 0 {
		t.Error("Expected at least one dep for equipment '42'")
	}

	// InUse for macro type — should also work (macro steps can reference other macros)
	_, err = s.InUse("macro", "99")
	if err != nil {
		t.Error("InUse(macro) should not error:", err)
	}

	// InUse for unknown dep type — should error
	if _, err := s.InUse("unknown", "1"); err == nil {
		t.Error("Expected error for unknown dep type")
	}

	// GetEntity — not supported
	if _, err := s.GetEntity("1"); err == nil {
		t.Error("GetEntity should return error (not supported)")
	}
}

func TestMacroInUsePropagatesListError(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()

	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	wantErr := errors.New("list failed")
	s.repo = listErrorRepository{repository: s.repo, err: wantErr}

	_, err = s.InUse("equipment", "42")
	if !errors.Is(err, wantErr) {
		t.Fatalf("InUse error = %v, want %v", err, wantErr)
	}
}

func TestMacroRevertAPI(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()

	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}

	steps := []Step{
		{Type: "equipment", Config: []byte(`{"id":"1","on":true}`)},
	}
	m := Macro{Name: "RevMacro", Steps: steps, Reversible: true}
	if err := s.Create(m); err != nil {
		t.Fatal("Failed to create macro:", err)
	}

	macros, err := s.List()
	if err != nil {
		t.Fatal("List failed:", err)
	}
	if len(macros) == 0 {
		t.Fatal("Expected at least one macro")
	}
	if err := s.Run(macros[0], true); err != nil {
		t.Error("revert failed:", err)
	}
}

func TestMacroReversible(t *testing.T) {
	c, err := controller.TestController()
	defer c.Store().Close()

	if err != nil {
		t.Fatal(err)
	}
	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}

	steps := []Step{
		{Type: "equipment", Config: []byte(`{"id":"1","on":true}`)},
	}
	rev := Macro{Name: "Reversible", Steps: steps, Reversible: true}
	if err := s.Create(rev); err != nil {
		t.Fatal("Failed to create reversible macro:", err)
	}
	rev.ID = "1"
	if err := s.Run(rev, true); err != nil {
		t.Error("Reversible macro with reverse=true should not error:", err)
	}

	// Non-reversible macro run with reverse=true should error
	nonRev := Macro{Name: "NonReversible", Steps: steps, Reversible: false}
	if err := s.Create(nonRev); err != nil {
		t.Fatal("Failed to create non-reversible macro:", err)
	}
	nonRev.ID = "2"
	if err := s.Run(nonRev, true); err == nil {
		t.Error("Expected error running non-reversible macro in reverse")
	}
}

type stepRecorder struct {
	controller.Controller
	calls int
}

func (r *stepRecorder) Subsystem(name string) (controller.Subsystem, error) {
	r.calls++
	return nil, errors.New("missing target")
}

func TestFailedStepStopsMacro(t *testing.T) {
	for _, reverse := range []bool{false, true} {
		recorder := &stepRecorder{}
		s := &Subsystem{controller: recorder}
		step := Step{Type: "ato", Config: []byte(`{"id":"missing","on":true}`)}
		err := s.Run(Macro{Steps: []Step{step, step}, Reversible: true}, reverse)
		if err == nil || recorder.calls != 1 {
			t.Fatalf("reverse=%v calls=%d error=%v", reverse, recorder.calls, err)
		}
	}
}

func TestRuntimeSnapshotFollowsReverseExecutionAndFailure(t *testing.T) {
	recorder := &runtimeStepRecorder{entered: make(chan struct{}), release: make(chan struct{})}
	s := &Subsystem{controller: recorder}
	if got := s.Runtime("1"); got.State != "idle" {
		t.Fatalf("initial runtime: %+v", got)
	}
	m := Macro{ID: "1", Reversible: true, Steps: []Step{
		{Type: "wait", Config: []byte(`{"duration":0}`)},
		{Type: "ato", Config: []byte(`{"id":"missing","on":true}`)},
	}}
	result := make(chan error, 1)
	go func() { result <- s.Run(m, true) }()
	select {
	case <-recorder.entered:
	case <-time.After(5 * time.Second):
		t.Fatal("reverse run never entered its first step")
	}
	got := s.Runtime("1")
	close(recorder.release)
	if got.State != "running" || got.Step != 1 || got.Total != 2 || got.StepType != "ato" || !got.Reverse {
		t.Fatalf("running snapshot: %+v", got)
	}
	if err := <-result; err == nil {
		t.Fatal("expected the first step to fail")
	}
	if got := s.Runtime("1"); got != (Runtime{State: "failed"}) {
		t.Fatalf("failed snapshot: %+v", got)
	}
	if err := s.Run(Macro{ID: "1"}, false); err != nil {
		t.Fatal(err)
	}
	if got := s.Runtime("1"); got != (Runtime{State: "idle"}) {
		t.Fatalf("completed snapshot: %+v", got)
	}
}

type runtimeStepRecorder struct {
	controller.Controller
	entered chan struct{}
	release chan struct{}
}

func (r *runtimeStepRecorder) Subsystem(string) (controller.Subsystem, error) {
	close(r.entered)
	<-r.release
	return nil, errors.New("missing target")
}

// A macro's wait step must not hold shutdown: Stop ends the wait early and the
// macro still runs its remaining steps, so its end state is reached.
func TestStopEndsWaitStepsAndFinishesTheMacro(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}
	m := Macro{Name: "Feed", Steps: []Step{
		{Type: "wait", Config: []byte(`{"duration":600}`)},
		{Type: "alert", Config: []byte(`{"title":"done","message":"feed over"}`)},
	}}
	if err := s.Create(m); err != nil {
		t.Fatal(err)
	}
	if err := s.On("1", true); err != nil {
		t.Fatal(err)
	}
	if err := s.On("1", true); err != nil {
		t.Fatal(err)
	}
	m.ID = "1"
	if err := s.Run(m, false); err == nil {
		t.Error("expected running a macro that is already running to fail")
	}
	stopped := make(chan struct{})
	go func() { s.Stop(); close(stopped) }()
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("Stop waited for the 600 s wait step")
	}
}

func TestSubsystemStepCannotStopMacros(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	step := Step{Type: "subsystem", Config: []byte(`{"id":"macro","on":false}`)}
	if err := step.Run(c, false); err == nil {
		t.Fatal("expected an error: stopping the macro subsystem from a macro never returns")
	}
}

// A pwm step sets a jack directly, so the jack is in use.
func TestMacroPWMStepUsesItsJack(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	s, err := New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Setup(); err != nil {
		t.Fatal(err)
	}
	m := Macro{Name: "Feed", Steps: []Step{
		{Type: "equipment", Config: []byte(`{"id":"2","on":false}`)},
		{Type: "pwm", Config: []byte(`{"id":"2","value":30}`)},
	}}
	if err := s.Create(m); err != nil {
		t.Fatal(err)
	}
	deps, err := s.InUse(storage.JackBucket, "2")
	if err != nil {
		t.Fatal(err)
	}
	if len(deps) != 1 || deps[0] != "Feed(step: 2)" {
		t.Errorf("jack 2: got %v, want [Feed(step: 2)]", deps)
	}
	if deps, err := s.InUse(storage.JackBucket, "3"); err != nil || len(deps) != 0 {
		t.Errorf("jack 3: got %v %v, want none", deps, err)
	}
}
