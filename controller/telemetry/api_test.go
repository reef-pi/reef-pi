package telemetry

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/reef-pi/reef-pi/controller/storage"
	"github.com/reef-pi/reef-pi/controller/utils"
)

func TestAPI(t *testing.T) {
	tr := utils.NewTestRouter()
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	store.CreateBucket("telemetry")
	store.Update("telemetry", DBKey, DefaultTelemetryConfig)
	tele := TestTelemetry(store)
	tr.Router.Get("/api/telemetry", tele.GetConfig)
	tr.Router.Post("/api/telemetry", tele.UpdateConfig)
	tr.Router.Post("/api/telemetry/test_message", tele.SendTestMessage)
	body := new(bytes.Buffer)
	if err := tr.Do("GET", "/api/telemetry", body, nil); err != nil {
		t.Fatal("Failed to config using api. Error:", err)
	}
	enc := json.NewEncoder(body)
	enc.Encode(&DefaultTelemetryConfig)
	if err := tr.Do("POST", "/api/telemetry", body, nil); err != nil {
		t.Fatal("Failed to config using api. Error:", err)
	}
	body.Reset()
	// The default config has email alerts off, so the test message must not
	// report success.
	if err := tr.Do("POST", "/api/telemetry/test_message", body, nil); err == nil {
		t.Fatal("expected test message to fail with email alerts off")
	}
}

type recordingMailer struct {
	subjects []string
	err      error
}

func (m *recordingMailer) Email(subject, _ string) error {
	m.subjects = append(m.subjects, subject)
	return m.err
}

func sendTestMessage(t *testing.T, tele *telemetry) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/telemetry/test_message", new(bytes.Buffer))
	rr := httptest.NewRecorder()
	tele.SendTestMessage(rr, req)
	return rr
}

func TestSendTestMessageReportsWhatHappened(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	tele := TestTelemetry(store)
	mailer := &recordingMailer{}
	tele.dispatcher = mailer

	// Email alerts off: nothing is sent and the caller is told why.
	rr := sendTestMessage(t, tele)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 with email alerts off, got %d: %s", rr.Code, rr.Body.String())
	}
	if !bytes.Contains(rr.Body.Bytes(), []byte("not enabled")) {
		t.Fatalf("expected a message about email alerts, got %s", rr.Body.String())
	}
	if len(mailer.subjects) != 0 {
		t.Fatalf("expected no email with alerts off, got %v", mailer.subjects)
	}

	// Email alerts on: the message is sent.
	tele.config.Notify = true
	tele.config.Throttle = 1
	if rr := sendTestMessage(t, tele); rr.Code != http.StatusOK {
		t.Fatalf("expected 200 when the email is sent, got %d: %s", rr.Code, rr.Body.String())
	}
	if len(mailer.subjects) != 1 {
		t.Fatalf("expected one email, got %v", mailer.subjects)
	}

	// Throttled: the second message this hour is skipped and reported.
	rr = sendTestMessage(t, tele)
	if rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 when throttled, got %d: %s", rr.Code, rr.Body.String())
	}
	if len(mailer.subjects) != 1 {
		t.Fatalf("expected the throttled message not to be sent, got %v", mailer.subjects)
	}

	// Mailer failure: reported as an error.
	tele.config.Throttle = 0
	mailer.err = errors.New("smtp down")
	rr = sendTestMessage(t, tele)
	if rr.Code != http.StatusInternalServerError || !bytes.Contains(rr.Body.Bytes(), []byte("smtp down")) {
		t.Fatalf("expected 500 with the mailer error, got %d: %s", rr.Code, rr.Body.String())
	}
}

func TestDeleteFeedIfExist(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	tele := TestTelemetry(store)
	// AdafruitIO disabled (default) — should be a no-op
	tele.DeleteFeedIfExist("test-feed")
}

func TestConfigAPIRedactsAndPreservesSecrets(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	store.CreateBucket("telemetry")

	original := DefaultTelemetryConfig
	original.AdafruitIO.Token = "aio-token"
	original.Mailer.Password = "mail-password"
	original.MQTT.Password = "mqtt-password"
	if err := store.Update("telemetry", DBKey, original); err != nil {
		t.Fatal(err)
	}

	tele := TestTelemetry(store)

	req := httptest.NewRequest(http.MethodGet, "/api/telemetry", nil)
	w := httptest.NewRecorder()
	tele.GetConfig(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected get config status 200, got %d: %s", w.Code, w.Body.String())
	}
	var redacted TelemetryConfig
	if err := json.NewDecoder(w.Body).Decode(&redacted); err != nil {
		t.Fatal(err)
	}
	if redacted.AdafruitIO.Token != AdafruitIOTokenStoredPlaceholder {
		t.Fatalf("expected redacted AIO token, got %q", redacted.AdafruitIO.Token)
	}
	if redacted.Mailer.Password != PasswordStoredPlaceholder {
		t.Fatalf("expected redacted mail password, got %q", redacted.Mailer.Password)
	}
	if redacted.MQTT.Password != PasswordStoredPlaceholder {
		t.Fatalf("expected redacted MQTT password, got %q", redacted.MQTT.Password)
	}

	body := new(bytes.Buffer)
	body.Reset()
	redacted.Notify = false
	if err := json.NewEncoder(body).Encode(redacted); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest(http.MethodPost, "/api/telemetry", body)
	w = httptest.NewRecorder()
	tele.UpdateConfig(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected update config status 200, got %d: %s", w.Code, w.Body.String())
	}

	var saved TelemetryConfig
	if err := store.Get("telemetry", DBKey, &saved); err != nil {
		t.Fatal(err)
	}
	if saved.AdafruitIO.Token != original.AdafruitIO.Token {
		t.Fatalf("expected stored AIO token to be preserved, got %q", saved.AdafruitIO.Token)
	}
	if saved.Mailer.Password != original.Mailer.Password {
		t.Fatalf("expected stored mail password to be preserved, got %q", saved.Mailer.Password)
	}
	if saved.MQTT.Password != original.MQTT.Password {
		t.Fatalf("expected stored MQTT password to be preserved, got %q", saved.MQTT.Password)
	}
}

func TestUpdateConfigRejectsHistoryLimitsBelowOne(t *testing.T) {
	store, err := storage.TestDB()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	store.CreateBucket("telemetry")
	if err := store.Update("telemetry", DBKey, DefaultTelemetryConfig); err != nil {
		t.Fatal(err)
	}
	tele := TestTelemetry(store)

	cases := map[string]func(*TelemetryConfig){
		"current zero":        func(c *TelemetryConfig) { c.CurrentLimit = 0 },
		"current negative":    func(c *TelemetryConfig) { c.CurrentLimit = -5 },
		"historical zero":     func(c *TelemetryConfig) { c.HistoricalLimit = 0 },
		"historical negative": func(c *TelemetryConfig) { c.HistoricalLimit = -1 },
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			c := DefaultTelemetryConfig
			change(&c)
			body := new(bytes.Buffer)
			if err := json.NewEncoder(body).Encode(c); err != nil {
				t.Fatal(err)
			}
			w := httptest.NewRecorder()
			tele.UpdateConfig(w, httptest.NewRequest(http.MethodPost, "/api/telemetry", body))
			if w.Code != http.StatusBadRequest {
				t.Fatalf("expected status 400, got %d: %s", w.Code, w.Body.String())
			}
			var saved TelemetryConfig
			if err := store.Get("telemetry", DBKey, &saved); err != nil {
				t.Fatal(err)
			}
			if saved.CurrentLimit != DefaultTelemetryConfig.CurrentLimit || saved.HistoricalLimit != DefaultTelemetryConfig.HistoricalLimit {
				t.Fatalf("expected stored limits unchanged, got %d/%d", saved.CurrentLimit, saved.HistoricalLimit)
			}
		})
	}

	t.Run("a limit missing from the request", func(t *testing.T) {
		w := httptest.NewRecorder()
		tele.UpdateConfig(w, httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewBufferString(`{"historical_limit":720}`)))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("a malformed body", func(t *testing.T) {
		w := httptest.NewRecorder()
		tele.UpdateConfig(w, httptest.NewRequest(http.MethodPost, "/api/telemetry", bytes.NewBufferString(`{`)))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected status 400, got %d: %s", w.Code, w.Body.String())
		}
	})
}
