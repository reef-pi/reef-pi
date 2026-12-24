//go:build linux

package main

import (
	"testing"
	"time"
)

func TestIntervals(t *testing.T) {
	var r receipt
	for i, v := range []string{"lo", "hi", "hi", "lo", "lo", "hi", "lo"} {
		if err := r.add(time.Duration(i)*time.Millisecond, "17: op -- pd | "+v+" // GPIO17 = output"); err != nil {
			t.Fatal(err)
		}
	}
	if !r.complete(2) || r.complete(1) || r.HighMS[0] != 2 || r.HighMS[1] != 1 || r.MaxGapMS != 1 {
		t.Fatal(r)
	}
}
func TestReject(t *testing.T) {
	for _, s := range []string{"17: op -- pd | hi", "17: op -- pd | --", "17: ip pd | lo", "18: op pd | lo"} {
		var r receipt
		if r.add(0, s) == nil {
			t.Fatal(s)
		}
	}
	var r receipt
	r.add(0, "17: op pd | lo")
	r.add(time.Second, "17: op pd | hi")
	if r.complete(1) || r.complete(0) {
		t.Fatal("unfinished")
	}
}
