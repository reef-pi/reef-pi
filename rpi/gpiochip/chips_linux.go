//go:build linux

package gpiochip

import "github.com/warthog618/go-gpiocdev"

func chips() []string { return gpiocdev.Chips() }

func label(name string) (string, error) {
	c, err := gpiocdev.NewChip(name)
	if err != nil {
		return "", err
	}
	defer c.Close()
	return c.Label, nil
}
