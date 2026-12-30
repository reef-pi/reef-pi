package api

import (
	"context"
	"net/http/httptest"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/api/gen"
	cameraModule "github.com/reef-pi/reef-pi/controller/modules/camera"
)

func TestCameraConfigRoundTripsEveryField(t *testing.T) {
	t.Parallel()
	want := cameraModule.Config{
		Enable:         true,
		ImageDirectory: "/tmp/images",
		CaptureFlags:   "-w 640 -h 480",
		TickInterval:   15,
		Upload:         true,
		Motion: cameraModule.MotionConfig{
			Enable: true,
			URL:    "http://camera.local:8081",
			Width:  1024,
			Height: 768,
		},
	}
	got := fromGenCameraConfig(toGenCameraConfig(want))
	if got != want {
		t.Fatalf("camera config did not round-trip:\nwant %#v\ngot  %#v", want, got)
	}
}

func TestCameraConfigResponseCarriesEveryField(t *testing.T) {
	t.Parallel()
	conf := cameraModule.Config{
		ImageDirectory: "/tmp/images",
		CaptureFlags:   "-q 80",
		TickInterval:   30,
		Upload:         true,
		Motion:         cameraModule.MotionConfig{Enable: true, URL: "http://m", Width: 10, Height: 20},
	}
	out := toGenCameraConfig(conf)
	if out.CaptureFlags == nil || *out.CaptureFlags != "-q 80" {
		t.Fatalf("capture_flags missing: %#v", out.CaptureFlags)
	}
	if out.TickInterval == nil || *out.TickInterval != 30 {
		t.Fatalf("tick_interval missing: %#v", out.TickInterval)
	}
	if out.Upload == nil || !*out.Upload {
		t.Fatalf("upload missing: %#v", out.Upload)
	}
	if out.Motion == nil || out.Motion.Enable == nil || !*out.Motion.Enable ||
		out.Motion.Url == nil || *out.Motion.Url != "http://m" ||
		out.Motion.Width == nil || *out.Motion.Width != 10 ||
		out.Motion.Height == nil || *out.Motion.Height != 20 {
		t.Fatalf("motion missing: %#v", out.Motion)
	}
}

func TestCameraConfigMissingFieldsUseDefaults(t *testing.T) {
	t.Parallel()
	enable := true
	got := fromGenCameraConfig(gen.CameraConfig{Enable: &enable})
	want := cameraModule.Default
	want.Enable = true
	if got != want {
		t.Fatalf("expected defaults for missing fields:\nwant %#v\ngot  %#v", want, got)
	}
}

// Before the first capture there is no latest image. That is not an error:
// answering 401 made the page report "Authentication failure" (#3539).
func TestGetCameraLatestWithoutImageIsEmpty(t *testing.T) {
	c, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer c.Store().Close()
	cam, err := cameraModule.New(true, c)
	if err != nil {
		t.Fatal(err)
	}
	if err := cam.Setup(); err != nil {
		t.Fatal(err)
	}
	s := &ReefPiServer{camera: cam}

	r, err := s.GetCameraLatest(context.Background(), gen.GetCameraLatestRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	if err := r.VisitGetCameraLatestResponse(rec); err != nil {
		t.Fatal(err)
	}
	if rec.Code != 200 {
		t.Fatalf("got %d, want 200: %s", rec.Code, rec.Body)
	}
	if got, ok := r.(gen.GetCameraLatest200JSONResponse); !ok || got.Message != "" {
		t.Fatalf("want an empty 200 response, got %#v", r)
	}
}
