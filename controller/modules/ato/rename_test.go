package ato

import "testing"

func TestRenameDuringTransientFill(t *testing.T) {
	c := setupATOController(t)
	defer c.c.Store().Close()
	defer c.Stop()
	a := ATO{Name: "original", Period: 60, OneShot: true, Inlet: "1"}
	if err := c.Create(a); err != nil {
		t.Fatal(err)
	}
	if err := c.On("1", true); err != nil {
		t.Fatal(err)
	}
	owner := c.shutdowns["1"]
	a.Name = "changed"
	if err := c.UpdateSettings("1", a); err != nil {
		t.Fatal(err)
	}
	got, err := c.Get("1")
	if err != nil || !got.Enable || got.Name != a.Name || c.shutdowns["1"] != owner {
		t.Fatal("rename interrupted run", got, err)
	}
	a.Period++
	if err := c.UpdateSettings("1", a); err == nil {
		t.Fatal("accepted disruptive change")
	}
	if c.shutdowns["1"] != owner {
		t.Fatal("worker replaced")
	}
	c.Stop()
	saved, err := c.repo.Get("1")
	if err != nil || saved.Enable || saved.Name != a.Name || saved.Period != 60 {
		t.Fatal(saved, err)
	}
}
