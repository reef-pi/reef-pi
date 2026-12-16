package utils

import (
	"os"
	"strings"
)

// RaspberryPiModel identifies the board independently of the kernel's
// architecture name (armv6l, armv7l or aarch64). Device-tree strings end in NUL.
func RaspberryPiModel() string {
	data, err := os.ReadFile("/proc/device-tree/model")
	if err != nil {
		return ""
	}
	return raspberryPiModel(string(data))
}

func raspberryPiModel(raw string) string {
	model := strings.Trim(raw, " \t\r\n\x00")
	if !strings.HasPrefix(model, "Raspberry Pi ") {
		return ""
	}
	return model
}
