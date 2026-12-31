package equipment

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/reef-pi/reef-pi/controller"
	"github.com/reef-pi/reef-pi/controller/device_manager/connectors"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers"
)

// plugServer records the Tasmota commands it receives.
type plugServer struct {
	*httptest.Server
	mu   sync.Mutex
	cmds []string
}

func newPlugServer(t *testing.T) *plugServer {
	p := &plugServer{}
	p.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p.mu.Lock()
		p.cmds = append(p.cmds, r.URL.Query().Get("cmnd"))
		p.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"POWER":"ON"}`))
	}))
	t.Cleanup(p.Close)
	return p
}

func (p *plugServer) commands() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string{}, p.cmds...)
}

func (p *plugServer) config() []byte {
	return []byte(`{"address":"` + strings.TrimPrefix(p.URL, "http://") + `","output":"1"}`)
}

// Updating a driver rebuilds it with every output off. Equipment on its
// outlets must get its saved state again, not stay off until a restart.
func TestDriverReloadRestoresEquipment(t *testing.T) {
	con, err := controller.TestController()
	if err != nil {
		t.Fatal(err)
	}
	defer con.Store().Close()
	oldPlug, newPlug := newPlugServer(t), newPlugServer(t)
	drvrs := con.DM().Drivers()
	if err := drvrs.Create(drivers.Driver{Name: "plug", Type: "tasmota-http", Config: oldPlug.config()}); err != nil {
		t.Fatal(err)
	}
	if err := con.DM().Outlets().Setup(); err != nil {
		t.Fatal(err)
	}
	c := New(con)
	if err := c.Setup(); err != nil {
		t.Fatal(err)
	}
	if err := c.outlets.Create(connectors.Outlet{Name: "return", Pin: 0, Driver: "1"}); err != nil {
		t.Fatal(err)
	}
	if err := c.outlets.Create(connectors.Outlet{Name: "light", Pin: 23, Driver: "rpi"}); err != nil {
		t.Fatal(err)
	}
	if err := c.Create(Equipment{Name: "Return Pump", Outlet: "1", On: true}); err != nil {
		t.Fatal(err)
	}
	if err := c.Create(Equipment{Name: "Light", Outlet: "2", On: true}); err != nil {
		t.Fatal(err)
	}

	if err := drvrs.Update("1", drivers.Driver{Name: "plug", Type: "tasmota-http", Config: newPlug.config()}); err != nil {
		t.Fatal(err)
	}
	got := newPlug.commands()
	if len(got) != 1 || got[0] != "Power1 true" {
		t.Errorf("new plug commands = %q, want [\"Power1 true\"]", got)
	}

	// A name change keeps the driver running: nothing to send.
	if err := drvrs.Update("1", drivers.Driver{Name: "return plug", Type: "tasmota-http", Config: newPlug.config()}); err != nil {
		t.Fatal(err)
	}
	if n := len(newPlug.commands()); n != 1 {
		t.Errorf("a name change sent %d more commands, want 0", n-1)
	}
}
