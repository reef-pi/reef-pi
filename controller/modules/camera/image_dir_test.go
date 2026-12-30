package camera

import (
	"os"
	"path/filepath"
	"testing"
)

func TestImageDirIsCleanAbsolute(t *testing.T) {
	wd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	cases := map[string]string{
		"/var/lib/reef-pi/images":    "/var/lib/reef-pi/images",
		"/var/lib/reef-pi/../images": "/var/lib/images",
		"//var/lib/reef-pi/images/":  "/var/lib/reef-pi/images",
		"images":                     filepath.Join(wd, "images"),
	}
	for in, want := range cases {
		c := &Controller{}
		c.config.ImageDirectory = in
		got, err := c.imageDir()
		if err != nil {
			t.Fatalf("imageDir(%q): %v", in, err)
		}
		if got != want {
			t.Errorf("imageDir(%q) = %q, want %q", in, got, want)
		}
	}
}
