package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller/api/gen"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/telemetry"
	"github.com/reef-pi/reef-pi/controller/utils"
	"github.com/reef-pi/reef-pi/rpi/i2c"
)

type shutdownFaultBus struct {
	i2c.Bus
	fail bool
}

func (b *shutdownFaultBus) WriteToReg(addr, reg byte, data []byte) error {
	if b.fail && reg == 0x09 { // PCA9685 channel 0 full-off register
		return errors.New("private I2C fault")
	}
	return b.Bus.WriteToReg(addr, reg, data)
}

func TestDeleteDriverShutdownFailure(t *testing.T) {
	store, err := storage.NewStore(filepath.Join(t.TempDir(), "drivers.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.CreateBucket(storage.ReefPiBucket); err != nil {
		t.Fatal(err)
	}
	auth, err := utils.NewAuth(storage.ReefPiBucket, store)
	if err != nil {
		t.Fatal(err)
	}
	s := settings.DefaultSettings
	s.Capabilities.DevMode = true
	bus := &shutdownFaultBus{Bus: i2c.MockBus()}
	d, err := drivers.NewDrivers(s, bus, store, telemetry.TestTelemetry(store))
	if err != nil {
		t.Fatal(err)
	}
	if err := d.Create(drivers.Driver{Type: "pca9685", Name: "fixture", Config: []byte(`{"address":64,"frequency":200}`)}); err != nil {
		t.Fatal(err)
	}

	server := NewReefPiServer(ServerConfig{Drivers: d})
	handler := auth.Authenticate(gen.Handler(gen.NewStrictHandler(server, nil)).ServeHTTP)
	remove := func(cookies ...*http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodDelete, "/api/drivers/1", nil)
		for _, cookie := range cookies {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w
	}
	if w := remove(); w.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous delete: %d", w.Code)
	}
	login := httptest.NewRecorder()
	auth.SignIn(login, httptest.NewRequest(http.MethodPost, "/auth/signin", strings.NewReader(`{"user":"reef-pi","password":"reef-pi"}`)))
	cookies := login.Result().Cookies()
	if login.Code != http.StatusOK || len(cookies) == 0 {
		t.Fatal("fixture sign-in failed")
	}

	bus.fail = true
	w := remove(cookies...)
	if w.Code != http.StatusInternalServerError {
		t.Errorf("failed shutdown: %d %s", w.Code, w.Body.String())
	}
	var response gen.ErrorResponse
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || !strings.Contains(response.Message, "shutdown") || strings.Contains(w.Body.String(), "private I2C fault") {
		t.Errorf("unexpected shutdown response: %s", w.Body.String())
	}
	if _, err := d.Get("1"); err != nil {
		t.Fatalf("driver not retained: %v", err)
	}

	bus.fail = false
	if w := remove(cookies...); w.Code != http.StatusOK {
		t.Fatalf("retry: %d %s", w.Code, w.Body.String())
	}
	if _, err := d.Get("1"); !errors.Is(err, storage.ErrDoesNotExist) {
		t.Fatalf("driver after retry: %v", err)
	}

	// The built-in rpi driver cannot be deleted: a conflict, not an auth failure (#3558).
	req := httptest.NewRequest(http.MethodDelete, "/api/drivers/rpi", nil)
	for _, cookie := range cookies {
		req.AddCookie(cookie)
	}
	w = httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusConflict {
		t.Errorf("delete rpi driver: %d %s", w.Code, w.Body.String())
	}
}
