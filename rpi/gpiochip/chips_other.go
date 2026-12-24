//go:build !linux

package gpiochip

func chips() []string { return nil }

func label(string) (string, error) { return "", nil }
