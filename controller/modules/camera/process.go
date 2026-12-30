package camera

import (
	"image"
	"image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"

	"golang.org/x/image/draw"
)

type ImageItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// imageDir is the configured image directory as a clean absolute path. The
// owner chooses it in the camera settings; a relative one is taken from the
// working directory, as before.
func (c *Controller) imageDir() (string, error) {
	d, err := filepath.Abs(c.config.ImageDirectory)
	if err != nil {
		return "", err
	}
	return filepath.Clean("/" + d), nil
}

func (c *Controller) Process(name string) error {
	d, err := c.imageDir()
	if err != nil {
		return err
	}
	path := filepath.Join(d, name)
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	img, _, err := image.Decode(file)
	if err != nil {
		return err
	}
	m := thumbnail(img, 50)
	thumbnailPath := filepath.Join(d, "thumbnail-"+name)
	out, err := os.Create(thumbnailPath)
	if err != nil {
		return err
	}
	defer out.Close()
	if err := jpeg.Encode(out, m, nil); err != nil {
		return err
	}
	i := ImageItem{
		Name: name,
	}
	return c.repo.CreateItem(i)
}

func (c *Controller) List() ([]ImageItem, error) {
	return c.repo.ListItems()
}

// thumbnail scales img to width pixels wide, keeping its aspect ratio.
func thumbnail(img image.Image, width int) image.Image {
	b := img.Bounds()
	if b.Dx() == 0 {
		return img
	}
	height := b.Dy() * width / b.Dx()
	if height < 1 {
		height = 1
	}
	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Over, nil)
	return dst
}
