package camera

import (
	"image"
	"testing"
)

func TestThumbnailKeepsAspectRatio(t *testing.T) {
	src := image.NewRGBA(image.Rect(0, 0, 400, 300))
	got := thumbnail(src, 50).Bounds()
	if got.Dx() != 50 || got.Dy() != 37 {
		t.Fatalf("expected a 50x37 thumbnail, got %dx%d", got.Dx(), got.Dy())
	}
}
