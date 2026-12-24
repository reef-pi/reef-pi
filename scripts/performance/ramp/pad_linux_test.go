package main

import "testing"

func TestPadLow(t *testing.T) {
	for _, tc := range []struct {
		line         string
		driven, want bool
	}{
		{"17: ip pd | lo // GPIO17 = input", false, true},
		{"17: op -- pd | lo // GPIO17 = output", true, true},
		{"17: op pd | lo // GPIO17 = output", true, true},
		{"17: op -- pd | hi // GPIO17 = output", true, false},
		{"17: no pd | -- // GPIO17 = none", false, false},
		{"17: op -- pd | lo // GPIO17 = output", false, false},
		{"21: ip pd | lo // GPIO21 = input", false, false},
		{"17: ip pd | hi // lo", false, false},
	} {
		if padLow(tc.line, 17, tc.driven) != tc.want {
			t.Error(tc.line)
		}
	}
}
