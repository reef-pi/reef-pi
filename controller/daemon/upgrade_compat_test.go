package daemon

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/reef-pi/reef-pi/controller/storage"
)

// upgradeFixtures are databases written by released versions of reef-pi.
// Each one was made by running that release in dev mode and creating one
// entity of every kind through its API (see testdata/upgrade/README.md).
// The current code must start on a copy of each and read every entity back.
var upgradeFixtures = []string{
	"testdata/upgrade/reef-pi-6.0.db",
}

// upgradeEntities lists, per API collection, the names stored in every
// fixture. Add to it when a fixture gains entities; never remove from it.
var upgradeEntities = map[string][]string{
	"/api/drivers":       {"ADC", "Raspberry Pi"},
	"/api/outlets":       {"Heater outlet", "ATO pump outlet"},
	"/api/jacks":         {"Light jack", "Doser jack"},
	"/api/inlets":        {"Float switch"},
	"/api/analog_inputs": {"pH ADC"},
	"/api/equipment":     {"Heater", "ATO pump"},
	"/api/lights":        {"Main light"},
	"/api/tcs":           {"Tank temp"},
	"/api/atos":          {"Top off"},
	"/api/phprobes":      {"pH probe"},
	"/api/doser/pumps":   {"Alk doser"},
	"/api/macros":        {"Feed mode"},
	"/api/timers":        {"Heater check", "Water change"},
	"/api/journal":       {"Alkalinity"},
}

func TestUpgradeFromReleasedDatabases(t *testing.T) {
	for _, fixture := range upgradeFixtures {
		t.Run(filepath.Base(fixture), func(t *testing.T) {
			db := copyFixture(t, fixture)
			r, err := New("upgrade-test", db)
			if err != nil {
				t.Fatalf("open %s: %v", fixture, err)
			}
			if err := r.Start(); err != nil {
				t.Fatalf("start on %s: %v", fixture, err)
			}
			t.Cleanup(func() {
				if err := r.Stop(); err != nil {
					t.Error(err)
				}
			})
			if !r.settings.Capabilities.DevMode {
				t.Fatalf("%s must be recorded in dev mode", fixture)
			}
			if backups, _ := filepath.Glob(db + ".pre-v*"); len(backups) != 1 {
				t.Errorf("expected one backup before migrating %s, got %v", fixture, backups)
			}
			if err := storage.ValidateDatabaseFile(db + fmt.Sprintf(".pre-v%d", storage.LatestSchema())); err != nil {
				t.Errorf("backup of %s is not a valid database: %v", fixture, err)
			}
			if raw, err := r.store.RawGet(storage.MetaBucket, "version"); err != nil || string(raw) != fmt.Sprint(storage.LatestSchema()) {
				t.Errorf("expected %s migrated to schema v%d, got %q (%v)", fixture, storage.LatestSchema(), raw, err)
			}

			handler := r.serverHandler()
			cookies := signInForUpgradeTest(t, handler)
			for path, names := range upgradeEntities {
				items := listForUpgradeTest(t, handler, cookies, path)
				for _, name := range names {
					item, ok := items[name]
					if !ok {
						t.Errorf("GET %s: %q from %s is missing", path, name, fixture)
						continue
					}
					// The built-in rpi driver is not stored, so it has no
					// entity to fetch by ID.
					if id, ok := item["id"].(string); ok && id != "" && id != "rpi" {
						getForUpgradeTest(t, handler, cookies, path+"/"+id)
					}
				}
			}
		})
	}
}

func copyFixture(t *testing.T, fixture string) string {
	t.Helper()
	in, err := os.ReadFile(fixture)
	if err != nil {
		t.Fatal(err)
	}
	db := filepath.Join(t.TempDir(), "reef-pi.db")
	if err := os.WriteFile(db, in, 0600); err != nil {
		t.Fatal(err)
	}
	return db
}

func signInForUpgradeTest(t *testing.T, handler http.Handler) []*http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	body := strings.NewReader(`{"user":"reef-pi","password":"reef-pi"}`)
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/auth/signin", body))
	if rec.Code != http.StatusOK {
		t.Fatalf("sign in with the fixture's credentials: %d %s", rec.Code, rec.Body)
	}
	return rec.Result().Cookies()
}

func getForUpgradeTest(t *testing.T, handler http.Handler, cookies []*http.Cookie, path string) []byte {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	body, _ := io.ReadAll(rec.Body)
	if rec.Code != http.StatusOK {
		t.Errorf("GET %s: %d %s", path, rec.Code, body)
		return nil
	}
	return body
}

func listForUpgradeTest(t *testing.T, handler http.Handler, cookies []*http.Cookie, path string) map[string]map[string]any {
	t.Helper()
	body := getForUpgradeTest(t, handler, cookies, path)
	if body == nil {
		return nil
	}
	var items []map[string]any
	if err := json.Unmarshal(body, &items); err != nil {
		t.Errorf("GET %s: not a list: %v: %s", path, err, body)
		return nil
	}
	byName := make(map[string]map[string]any, len(items))
	for _, item := range items {
		if name, ok := item["name"].(string); ok {
			byName[name] = item
		}
	}
	return byName
}
