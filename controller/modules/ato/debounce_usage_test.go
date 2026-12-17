package ato

import (
	"testing"
	"time"
)

func TestUsageStartsOnlyWhenDebounceAllowsPump(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	p := &alertPump{}
	c.c = alertController{Controller: c.c, pump: p}
	a := ATO{ID: "1", Name: "fill", Inlet: "1", Control: true, Pump: "1", Period: 1, Debounce: 60, Enable: true, Notify: Notify{Enable: true, Max: 1}, DisableOnAlert: true}
	if err := c.statsMgr.Initialize(a.ID); err != nil {
		t.Fatal(err)
	}
	if _, disable, err := c.Check(a); err != nil || disable || p.on.Load() != 0 {
		t.Fatalf("before debounce: disable=%v err=%v", disable, err)
	}
	elapsed := time.Now().Add(-61 * time.Second)
	c.lowSince[a.ID] = &elapsed
	if _, disable, err := c.Check(a); err != nil || !disable || p.on.Load() != 1 {
		t.Fatalf("after debounce: disable=%v err=%v", disable, err)
	}
}
