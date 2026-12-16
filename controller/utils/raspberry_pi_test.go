package utils

import "testing"

func TestRaspberryPiModel(t *testing.T) {
	for raw, want := range map[string]string{
		"Raspberry Pi 3 Model A Plus Rev 1.0\x00": "Raspberry Pi 3 Model A Plus Rev 1.0",
		"Raspberry Pi Zero W Rev 1.1\n":           "Raspberry Pi Zero W Rev 1.1",
		"Other ARM board\x00":                     "",
		"":                                        "",
	} {
		if got := raspberryPiModel(raw); got != want {
			t.Errorf("%q: got %q, want %q", raw, got, want)
		}
	}
}
