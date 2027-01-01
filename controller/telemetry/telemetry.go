package telemetry

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/reef-pi/adafruitio"

	"github.com/reef-pi/reef-pi/controller/storage"
)

const DBKey = "telemetry"

var sanitizePrometheusMetricRegex = regexp.MustCompile("[^a-zA-Z0-9_]")

// adafruitIOFeedKeyRegex strips any character that is not a lowercase letter,
// digit, or hyphen — the only characters accepted in Adafruit IO feed keys.
var adafruitIOFeedKeyRegex = regexp.MustCompile("[^a-z0-9-]")

// consecutiveDashRegex collapses multiple adjacent hyphens into one.
var consecutiveDashRegex = regexp.MustCompile("-{2,}")

type ErrorLogger func(string, string) error

type Telemetry interface {
	Alert(string, string) (bool, error)
	Mail(string, string) (bool, error)
	EmitMetric(string, string, float64)
	CreateFeedIfNotExist(string)
	DeleteFeedIfExist(string)
	NewStatsManager(string) StatsManager
	SendTestMessage(http.ResponseWriter, *http.Request)
	GetConfig(http.ResponseWriter, *http.Request)
	UpdateConfig(http.ResponseWriter, *http.Request)
	LogError(string, string) error
}

type AlertStats struct {
	Count        int       `json:"count"`
	FirstTrigger time.Time `json:"first_trigger"`
}

type AdafruitIO struct {
	Enable bool   `json:"enable"`
	Token  string `json:"token"`
	User   string `json:"user"`
	Prefix string `json:"prefix"`
}

//swagger:model telemetryConfig
type TelemetryConfig struct {
	AdafruitIO      AdafruitIO   `json:"adafruitio"`
	MQTT            MQTTConfig   `json:"mqtt"`
	Mailer          MailerConfig `json:"mailer"`
	Notify          bool         `json:"notify"`
	Prometheus      bool         `json:"prometheus"`
	Throttle        int          `json:"throttle"`
	HistoricalLimit int          `json:"historical_limit"`
	CurrentLimit    int          `json:"current_limit"`
}

var DefaultTelemetryConfig = TelemetryConfig{
	Mailer:          GMailMailer,
	Throttle:        10,
	CurrentLimit:    CurrentLimit,
	HistoricalLimit: HistoricalLimit,
	MQTT:            DefaultMQTTConfig,
}

type outputs struct {
	aClient    *adafruitio.Client
	mClient    *MQTTClient
	dispatcher Mailer
	config     TelemetryConfig
}

type telemetry struct {
	name string
	outputs
	aStats     map[string]AlertStats
	mu         *sync.Mutex
	logError   ErrorLogger
	store      storage.Store
	bucket     string
	configRepo *telemetryConfigRepository
	pMs        map[string]prometheus.Gauge
}

// Snapshot the configuration and its clients together. Never hold mu during
// network I/O or callbacks, which may themselves emit metrics.
func (t *telemetry) snapshot() outputs {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.outputs
}

func Initialize(name, bucket string, store storage.Store, logError ErrorLogger, prom bool) Telemetry {
	repo := newTelemetryConfigRepository(store, bucket)
	c, err := repo.get()
	if err != nil {
		log.Println("ERROR: Failed to load telemetry config from saved settings. Initializing")
		c = DefaultTelemetryConfig
		repo.update(c)
	}
	c.Prometheus = prom
	// Storage migration 4 stores the defaults for limits below 1, but the API
	// still accepts any number, and a stats ring needs at least one reading.
	if c.HistoricalLimit < 1 {
		c.HistoricalLimit = HistoricalLimit
	}
	if c.CurrentLimit < 1 {
		c.CurrentLimit = CurrentLimit
	}
	return NewTelemetry(name, bucket, store, c, logError)
}

func NewTelemetry(name, bucket string, store storage.Store, config TelemetryConfig, lr ErrorLogger) *telemetry {
	var mailer Mailer
	mailer = &NoopMailer{}
	if config.Notify {
		mailer = config.Mailer.Mailer()
	}
	t := &telemetry{
		name:       name,
		outputs:    outputs{config: config, dispatcher: mailer},
		aStats:     make(map[string]AlertStats),
		mu:         &sync.Mutex{},
		logError:   lr,
		store:      store,
		bucket:     bucket,
		configRepo: newTelemetryConfigRepository(store, bucket),
		pMs:        make(map[string]prometheus.Gauge),
	}
	if config.AdafruitIO.Enable {
		t.aClient = adafruitio.NewClient(config.AdafruitIO.Token)
	}
	if config.MQTT.Enable {
		mClient, err := NewMQTTClient(config.MQTT)
		if err != nil {
			lr("telemetry-subsystem", "Failed to initialize mqtt client:"+err.Error())
			// Network may not be ready at boot (DHCP/DNS still pending). Retry in background.
			go t.mqttReconnectLoop()
		} else {
			t.mClient = mClient
		}
	}
	return t
}

// mqttReconnectLoop retries the MQTT connection every 30 seconds until it
// succeeds or MQTT is disabled. It is started as a goroutine when the initial
// connection attempt at startup fails (common on Pi due to network not being
// ready before reef-pi starts).
func (t *telemetry) mqttReconnectLoop() {
	for {
		time.Sleep(30 * time.Second)
		t.mu.Lock()
		cfg := t.config.MQTT
		already := t.mClient != nil
		t.mu.Unlock()
		if !cfg.Enable || already {
			return
		}
		mClient, err := NewMQTTClient(cfg)
		if err != nil {
			log.Println("WARNING: telemetry: mqtt reconnect failed:", err)
			continue
		}
		t.mu.Lock()
		// A reload may have disabled MQTT or changed brokers while connecting.
		if t.mClient != nil || t.config.MQTT != cfg {
			t.mu.Unlock()
			mClient.client.Disconnect(250)
			continue
		}
		t.mClient = mClient
		t.mu.Unlock()
		log.Println("INFO: telemetry: mqtt client reconnected successfully")
		return
	}
}

func (t *telemetry) NewStatsManager(b string) StatsManager {
	cfg := t.snapshot().config
	return &mgr{
		inMemory:        make(map[string]Stats),
		bucket:          b,
		repo:            newStatsRepository(t.store, b),
		HistoricalLimit: cfg.HistoricalLimit,
		CurrentLimit:    cfg.CurrentLimit,
	}
}

func (t *telemetry) updateAlertStats(subject string) AlertStats {
	now := time.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	stat, ok := t.aStats[subject]
	if !ok {
		stat.FirstTrigger = now
		stat.Count = 1
		t.aStats[subject] = stat
		return stat
	}
	if stat.FirstTrigger.Hour() == now.Hour() {
		stat.Count++
		t.aStats[subject] = stat
		return stat
	}
	stat.FirstTrigger = now
	stat.Count = 1
	t.aStats[subject] = stat
	return stat
}

func (t *telemetry) LogError(a, b string) error {
	t.EmitMetric(a, "error", 1)
	return t.logError(a, b)
}

func (t *telemetry) Alert(subject, body string) (bool, error) {
	prefix := "[" + t.name + ":Alert]"
	t.logError("alert:"+subject, subject)
	return t.Mail(prefix+subject, body)
}

func (t *telemetry) Mail(subject, body string) (bool, error) {
	stat := t.updateAlertStats(subject)
	out := t.snapshot()
	if out.config.Throttle > 0 && stat.Count > out.config.Throttle {
		log.Println("WARNING: Alert is above throttle limits. Skipping. Subject:", subject)
		return false, nil
	}
	if err := out.dispatcher.Email(subject, body); err != nil {
		log.Println("ERROR: Failed to dispatch alert:", subject, "Error:", err)
		t.logError("alert-failure", err.Error())
		return false, err
	}
	return true, nil
}

func SanitizeAdafruitIOFeedName(name string) string {
	name = strings.ToLower(name)
	// Replace spaces with dashes first, then strip all remaining characters
	// that Adafruit IO does not allow in feed keys (only a-z, 0-9, hyphen).
	name = strings.ReplaceAll(name, " ", "-")
	name = adafruitIOFeedKeyRegex.ReplaceAllString(name, "")
	// Collapse consecutive hyphens that result from stripping characters such
	// as parentheses, colons, etc.  e.g. "foo-(bar)-baz" → "foo-bar-baz".
	name = consecutiveDashRegex.ReplaceAllString(name, "-")
	// Trim any leading/trailing hyphens.
	return strings.Trim(name, "-")
}
func SanitizePrometheusMetricName(name string) string {
	name = strings.ToLower(name)
	name = sanitizePrometheusMetricRegex.ReplaceAllString(name, "_")
	return name
}

func (t *telemetry) EmitMetric(module, name string, v float64) {
	_ = t.emitMetric(module, name, v)
}

// EmitMetricWithStatus emits a metric and returns an MQTT publish error, if
// any. EmitMetric retains its historical fire-and-forget behavior for callers
// that do not need delivery status.
func (t *telemetry) EmitMetricWithStatus(module, name string, v float64) error {
	return t.emitMetric(module, name, v)
}

func (t *telemetry) emitMetric(module, name string, v float64) error {
	out := t.snapshot()
	aio := out.config.AdafruitIO
	pName := SanitizePrometheusMetricName(module + "_" + name)

	if out.config.Prometheus {
		t.mu.Lock()
		g, ok := t.pMs[pName]
		if !ok {
			g = promauto.NewGauge(prometheus.GaugeOpts{
				Name: pName,
				Help: "Module:" + module + " Item:" + name,
			})
			t.pMs[pName] = g
		}
		t.mu.Unlock()
		g.Set(v)
	}
	if aio.Enable {
		aFeed := SanitizeAdafruitIOFeedName(aio.Prefix + module + "-" + name)
		if err := out.emitAIO(aio.User, aFeed, v); err != nil {
			log.Println("ERROR: Failed to submit data to adafruit.io. User: ", aio.User, "Feed:", aFeed, "Error:", err)
			t.logError("telemetry-"+aFeed, err.Error())
		}
	}
	var mqttErr error
	if out.config.MQTT.Enable {
		if err := out.emitMQTT(pName, v); err != nil {
			mqttErr = err
			log.Println("ERROR: Failed to publish data via mqtt. Error:", err)
			t.logError("telemetry-mqtt", err.Error())
		}
	}
	return mqttErr
}

func (t *telemetry) EmitMQTT(topic string, v float64) error {
	return t.snapshot().emitMQTT(topic, v)
}

func (out outputs) emitMQTT(topic string, v float64) error {
	client := out.mClient
	if client == nil {
		return errors.New("mqtt client is not initialized")
	}
	return client.Publish(topic, fmt.Sprintf("%f", v))
}

func (t *telemetry) EmitAIO(user, feed string, v float64) error {
	return t.snapshot().emitAIO(user, feed, v)
}

func (out outputs) emitAIO(user, feed string, v float64) error {
	if out.aClient == nil {
		return errors.New("adafruit client is not initialized")
	}
	return out.aClient.SubmitData(user, feed,
		adafruitio.Data{
			Value: v,
		})
}

func (t *telemetry) CreateFeedIfNotExist(f string) {
	out := t.snapshot()
	aio := out.config.AdafruitIO
	if !aio.Enable {
		//log.Println("Telemetry disabled. Skipping creating feed:", f)
		return
	}
	f = SanitizeAdafruitIOFeedName(aio.Prefix + f)
	feed := adafruitio.Feed{
		Name:    f,
		Key:     f,
		Enabled: true,
	}
	if _, err := out.aClient.GetFeed(aio.User, f); err != nil {
		log.Println("Telemetry subsystem: Creating missing feed:", f)
		if e := out.aClient.CreateFeed(aio.User, feed); e != nil {
			log.Println("ERROR: Telemetry subsystem: Failed to create feed:", f, "Error:", e)
		}
	}
}

func (t *telemetry) applyConfig(c TelemetryConfig) {
	var newDispatcher Mailer
	if c.Notify {
		newDispatcher = c.Mailer.Mailer()
	} else {
		newDispatcher = &NoopMailer{}
	}
	var newAClient *adafruitio.Client
	if c.AdafruitIO.Enable {
		newAClient = adafruitio.NewClient(c.AdafruitIO.Token)
	}
	var newMClient *MQTTClient
	if c.MQTT.Enable {
		mc, err := NewMQTTClient(c.MQTT)
		if err != nil {
			log.Println("ERROR: Failed to reinitialize MQTT client after config update:", err)
		} else {
			newMClient = mc
		}
	}
	t.mu.Lock()
	oldMClient := t.mClient
	t.outputs = outputs{config: c, dispatcher: newDispatcher, aClient: newAClient, mClient: newMClient}
	t.mu.Unlock()
	if oldMClient != nil {
		oldMClient.client.Disconnect(250)
	}
}

func (t *telemetry) DeleteFeedIfExist(f string) {
	out := t.snapshot()
	aio := out.config.AdafruitIO
	f = strings.ToLower(aio.Prefix + f)
	if !aio.Enable {
		return
	}
	log.Println("Telemetry subsystem: Deleting feed:", f)
	if err := out.aClient.DeleteFeed(aio.User, f); err != nil {
		log.Println("ERROR: Telemetry subsystem: Failed to delete feed:", f, "Error:", err)
	}
}
