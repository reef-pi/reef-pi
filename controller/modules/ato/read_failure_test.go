package ato

import "testing"

func TestReadFailureTurnsPumpOffOncePerFailureRun(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	p := &alertPump{}
	c.c = alertController{Controller: c.c, pump: p}

	a := ATO{ID: "read-fail", Name: "ReadFail", Enable: true, Control: true, Pump: "1", Inlet: "missing-inlet", Period: 1}
	for i := 0; i < 3; i++ {
		if _, _, err := c.Check(a); err == nil {
			t.Fatal("expected the missing inlet to fail the read")
		}
	}
	if got := p.off.Load(); got != 1 {
		t.Fatalf("expected one OFF for the run of failed reads, got %d", got)
	}
	if got := p.on.Load(); got != 0 {
		t.Fatalf("expected no ON after failed reads, got %d", got)
	}

	macroPump := ATO{ID: "macro-pump", Name: "MacroPump", Enable: true, Control: true, Pump: "1", IsMacro: true, Inlet: "missing-inlet", Period: 1}
	if _, _, err := c.Check(macroPump); err == nil {
		t.Fatal("expected the missing inlet to fail the read")
	}
	if got := p.off.Load(); got != 1 {
		t.Fatalf("expected macro pumps to be left alone, got %d OFF commands", got)
	}
}
