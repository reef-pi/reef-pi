package daemon

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/godbus/dbus/v5"

	"github.com/reef-pi/reef-pi/controller/settings"
)

func txtStrings(txt [][]byte) []string {
	out := make([]string, len(txt))
	for i, t := range txt {
		out[i] = string(t)
	}
	return out
}

func TestNewMDNSAdvert(t *testing.T) {
	s := settings.DefaultSettings
	s.Name = "Living room reef"
	s.Address = "0.0.0.0:8080"

	ad, ok, err := newMDNSAdvert(s, "7.0.1", "abc")
	if err != nil || !ok {
		t.Fatalf("expected an advert, got ok=%v err=%v", ok, err)
	}
	if ad.name != "Living room reef" || ad.port != 8080 {
		t.Errorf("unexpected name/port: %q %d", ad.name, ad.port)
	}
	if want := []string{"_reef-pi._tcp", "_http._tcp"}; !reflect.DeepEqual(ad.types, want) {
		t.Errorf("types = %v, want %v", ad.types, want)
	}
	if want := []string{"path=/", "https=0", "version=7.0.1", "id=abc"}; !reflect.DeepEqual(txtStrings(ad.txt), want) {
		t.Errorf("txt = %v, want %v", txtStrings(ad.txt), want)
	}

	s.HTTPS = true
	ad, _, _ = newMDNSAdvert(s, "", "")
	if want := []string{"_reef-pi._tcp", "_https._tcp"}; !reflect.DeepEqual(ad.types, want) {
		t.Errorf("https types = %v, want %v", ad.types, want)
	}
	if want := []string{"path=/", "https=1"}; !reflect.DeepEqual(txtStrings(ad.txt), want) {
		t.Errorf("https txt = %v, want %v", txtStrings(ad.txt), want)
	}
}

func TestNewMDNSAdvertSkipsLoopback(t *testing.T) {
	for _, addr := range []string{"127.0.0.1:80", "[::1]:80", "localhost:80"} {
		s := settings.DefaultSettings
		s.Address = addr
		if _, ok, err := newMDNSAdvert(s, "", ""); ok || err != nil {
			t.Errorf("%s: expected no advert and no error, got ok=%v err=%v", addr, ok, err)
		}
	}
	for _, addr := range []string{":80", "192.168.1.10:80", "[::]:443"} {
		s := settings.DefaultSettings
		s.Address = addr
		if _, ok, err := newMDNSAdvert(s, "", ""); !ok || err != nil {
			t.Errorf("%s: expected an advert, got ok=%v err=%v", addr, ok, err)
		}
	}
}

func TestNewMDNSAdvertRejectsBadAddress(t *testing.T) {
	for _, addr := range []string{"nohost", "0.0.0.0:http", "0.0.0.0:0", "0.0.0.0:70000"} {
		s := settings.DefaultSettings
		s.Address = addr
		if _, _, err := newMDNSAdvert(s, "", ""); err == nil {
			t.Errorf("%s: expected an error", addr)
		}
	}
}

func TestServiceName(t *testing.T) {
	if got := serviceName("  "); got != "reef-pi" {
		t.Errorf("empty name: got %q", got)
	}
	long := strings.Repeat("é", 40) // 80 bytes
	got := serviceName(long)
	if len(got) > maxServiceNameBytes || got != strings.Repeat("é", 31) {
		t.Errorf("long name cut to %q (%d bytes)", got, len(got))
	}
}

func TestMDNSInstanceID(t *testing.T) {
	dir := t.TempDir()
	empty := filepath.Join(dir, "empty")
	id := filepath.Join(dir, "machine-id")
	if err := os.WriteFile(empty, []byte("\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(id, []byte("0123456789abcdef0123456789abcdef\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	got := mdnsInstanceID([]string{filepath.Join(dir, "missing"), empty, id})
	if len(got) != 32 {
		t.Fatalf("expected a 32 hex digit id, got %q", got)
	}
	if strings.Contains(got, "0123456789abcdef") {
		t.Errorf("id must not reveal the machine id: %q", got)
	}
	if again := mdnsInstanceID([]string{id}); again != got {
		t.Errorf("id not stable: %q then %q", got, again)
	}
	if none := mdnsInstanceID([]string{empty}); none != "" {
		t.Errorf("expected no id without a machine id, got %q", none)
	}
}

type fakeService struct {
	name, serviceType string
	port              uint16
}

type fakeGroup struct {
	id       string
	r        *fakeResponder
	services []fakeService
	freed    bool
}

func (g *fakeGroup) ID() string { return g.id }

func (g *fakeGroup) AddService(name, serviceType string, port uint16, _ [][]byte) error {
	g.r.mu.Lock()
	defer g.r.mu.Unlock()
	if g.r.taken[name] {
		return errMDNSCollision
	}
	g.services = append(g.services, fakeService{name, serviceType, port})
	return nil
}

func (g *fakeGroup) Commit() error {
	g.r.mu.Lock()
	defer g.r.mu.Unlock()
	return g.r.commitErr
}

func (g *fakeGroup) Free() error {
	g.r.mu.Lock()
	defer g.r.mu.Unlock()
	g.freed = true
	return nil
}

type fakeResponder struct {
	mu        sync.Mutex
	groups    []*fakeGroup
	taken     map[string]bool
	commitErr error
	groupErr  error
	events    chan mdnsEvent
	closed    bool
}

func newFakeResponder() *fakeResponder {
	return &fakeResponder{taken: map[string]bool{}, events: make(chan mdnsEvent)}
}

func (r *fakeResponder) NewGroup() (mdnsGroup, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.groupErr != nil {
		return nil, r.groupErr
	}
	g := &fakeGroup{id: fmt.Sprintf("/group/%d", len(r.groups)), r: r}
	r.groups = append(r.groups, g)
	return g, nil
}

func (r *fakeResponder) AlternativeName(name string) (string, error) {
	return name + " #2", nil
}

func (r *fakeResponder) Events() <-chan mdnsEvent { return r.events }

func (r *fakeResponder) Close() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.closed = true
	return nil
}

// live returns the services of the groups not freed.
func (r *fakeResponder) live() []fakeService {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []fakeService
	for _, g := range r.groups {
		if !g.freed {
			out = append(out, g.services...)
		}
	}
	return out
}

func testAdvert() mdnsAdvert {
	return mdnsAdvert{name: "reef-pi", types: []string{"_reef-pi._tcp", "_http._tcp"}, port: 80}
}

func TestMDNSPublisherPublishesAndWithdraws(t *testing.T) {
	r := newFakeResponder()
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	want := []fakeService{{"reef-pi", "_reef-pi._tcp", 80}, {"reef-pi", "_http._tcp", 80}}
	if got := r.live(); !reflect.DeepEqual(got, want) {
		t.Fatalf("published %v, want %v", got, want)
	}
	if err := p.stop(); err != nil {
		t.Fatal(err)
	}
	if got := r.live(); len(got) != 0 {
		t.Errorf("services left after stop: %v", got)
	}
	if !r.closed {
		t.Error("responder not closed")
	}
}

func TestMDNSPublisherRenamesOnLocalCollision(t *testing.T) {
	r := newFakeResponder()
	r.taken["reef-pi"] = true
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()
	for _, s := range r.live() {
		if s.name != "reef-pi #2" {
			t.Fatalf("expected the alternative name, got %v", r.live())
		}
	}
	if len(r.live()) != 2 {
		t.Fatalf("expected both services, got %v", r.live())
	}
}

func TestMDNSPublisherRenamesOnNetworkCollision(t *testing.T) {
	r := newFakeResponder()
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()

	// A collision from a group already replaced is ignored.
	r.events <- mdnsEvent{kind: mdnsCollision, group: "/stale"}
	r.events <- mdnsEvent{kind: mdnsCollision, group: "/group/0"}
	waitFor(t, func() bool {
		live := r.live()
		return len(live) == 2 && live[0].name == "reef-pi #2"
	})
}

func TestMDNSPublisherRepublishesWhenResponderRestarts(t *testing.T) {
	r := newFakeResponder()
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()

	r.events <- mdnsEvent{kind: mdnsResponderDown}
	r.events <- mdnsEvent{kind: mdnsResponderUp}
	waitFor(t, func() bool {
		r.mu.Lock()
		defer r.mu.Unlock()
		return len(r.groups) == 2
	})
	if got := r.live(); len(got) != 4 {
		// The first group went down with the responder and was never
		// freed by reef-pi, so the fake still counts it.
		t.Fatalf("expected the services published again, got %v", got)
	}
	r.mu.Lock()
	second := r.groups[1].services
	r.mu.Unlock()
	if len(second) != 2 {
		t.Errorf("new group holds %v", second)
	}
}

func TestMDNSPublisherRepublishesAfterHostRename(t *testing.T) {
	r := newFakeResponder()
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()

	// The services' records name the old host: they go until the new name
	// is registered, then come back in a new group under the same name.
	r.events <- mdnsEvent{kind: mdnsHostChanging}
	waitFor(t, func() bool { return len(r.live()) == 0 })
	// avahi reports REGISTERING and COLLISION in turn; a second one is a no-op.
	r.events <- mdnsEvent{kind: mdnsHostChanging}
	r.events <- mdnsEvent{kind: mdnsHostReady}
	want := []fakeService{{"reef-pi", "_reef-pi._tcp", 80}, {"reef-pi", "_http._tcp", 80}}
	waitFor(t, func() bool { return reflect.DeepEqual(r.live(), want) })

	// RUNNING with the services already published changes nothing.
	r.events <- mdnsEvent{kind: mdnsHostReady}
	r.events <- mdnsEvent{kind: mdnsHostReady}
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.groups) != 2 {
		t.Errorf("expected one new group after the rename, got %d groups", len(r.groups))
	}
}

func TestMDNSPublisherFailureWithdraws(t *testing.T) {
	r := newFakeResponder()
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()
	r.events <- mdnsEvent{kind: mdnsFailure, group: "/group/0", err: "boom"}
	waitFor(t, func() bool { return len(r.live()) == 0 })
}

func TestMDNSPublisherCommitError(t *testing.T) {
	r := newFakeResponder()
	r.commitErr = errors.New("commit failed")
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()
	if got := r.live(); len(got) != 0 {
		t.Errorf("a group that failed to commit must be freed, live: %v", got)
	}
}

func TestStartMDNSHonoursSetting(t *testing.T) {
	r := newFakeResponder()
	connects := 0
	rp := &ReefPi{
		settings: settings.DefaultSettings,
		mdnsConnect: func() (mdnsResponder, error) {
			connects++
			return r, nil
		},
	}
	rp.settings.MDNS = false
	rp.startMDNS()
	if connects != 0 || rp.mdns != nil {
		t.Fatal("mdns setting off: expected no announcement")
	}

	rp.settings.MDNS = true
	rp.settings.Address = "127.0.0.1:80"
	rp.startMDNS()
	if connects != 0 {
		t.Fatal("loopback address: expected no announcement")
	}

	rp.settings.Address = "0.0.0.0:80"
	rp.startMDNS()
	if connects != 1 || len(r.live()) != 2 {
		t.Fatalf("expected an announcement, connects=%d live=%v", connects, r.live())
	}
	if err := rp.stopMDNS(); err != nil {
		t.Fatal(err)
	}
	if len(r.live()) != 0 || rp.mdns != nil {
		t.Error("stopMDNS left services published")
	}
}

func TestStartMDNSWithoutAvahi(t *testing.T) {
	rp := &ReefPi{
		settings:    settings.DefaultSettings,
		mdnsConnect: func() (mdnsResponder, error) { return nil, errors.New("no system bus") },
	}
	rp.startMDNS()
	if rp.mdns != nil {
		t.Fatal("expected no publisher without a responder")
	}
	if err := rp.stopMDNS(); err != nil {
		t.Fatal(err)
	}
}

func TestAvahiEvent(t *testing.T) {
	group := func(state int32, msg string) *dbus.Signal {
		return &dbus.Signal{Path: "/Client1/EntryGroup1", Name: avahiEntryGroupFace + ".StateChanged", Body: []interface{}{state, msg}}
	}
	server := func(state int32) *dbus.Signal {
		return &dbus.Signal{Path: "/", Name: avahiServerIface + ".StateChanged", Body: []interface{}{state, ""}}
	}
	owner := func(newOwner string) *dbus.Signal {
		return &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []interface{}{avahiBusName, ":1.1", newOwner}}
	}
	cases := []struct {
		sig  *dbus.Signal
		want mdnsEvent
		ok   bool
	}{
		{group(avahiGroupCollision, ""), mdnsEvent{kind: mdnsCollision, group: "/Client1/EntryGroup1"}, true},
		{group(avahiGroupFailure, "no"), mdnsEvent{kind: mdnsFailure, group: "/Client1/EntryGroup1", err: "no"}, true},
		{group(2, ""), mdnsEvent{}, false}, // established
		{server(avahiServerRegistering), mdnsEvent{kind: mdnsHostChanging}, true},
		{server(avahiServerCollision), mdnsEvent{kind: mdnsHostChanging}, true},
		{server(avahiServerFailure), mdnsEvent{kind: mdnsHostChanging}, true},
		{server(avahiServerRunning), mdnsEvent{kind: mdnsHostReady}, true},
		{server(0), mdnsEvent{}, false}, // invalid
		{&dbus.Signal{Path: "/", Name: avahiServerIface + ".StateChanged", Body: []interface{}{"bad"}}, mdnsEvent{}, false},
		{owner(":1.9"), mdnsEvent{kind: mdnsResponderUp}, true},
		{owner(""), mdnsEvent{kind: mdnsResponderDown}, true},
		{&dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []interface{}{"org.other", "", ":1.2"}}, mdnsEvent{}, false},
		{&dbus.Signal{Name: "x.Y", Body: nil}, mdnsEvent{}, false},
	}
	for i, c := range cases {
		got, ok := avahiEvent(c.sig)
		if ok != c.ok || got != c.want {
			t.Errorf("case %d: got %+v %v, want %+v %v", i, got, ok, c.want, c.ok)
		}
	}
}

func TestMDNSPublisherWaitsForAvahiToStart(t *testing.T) {
	r := newFakeResponder()
	r.groupErr = errMDNSUnavailable
	p := newMDNSPublisher(r, testAdvert())
	p.start()
	defer p.stop()
	if got := r.live(); len(got) != 0 {
		t.Fatalf("nothing can be published without avahi, got %v", got)
	}

	r.mu.Lock()
	r.groupErr = nil
	r.mu.Unlock()
	r.events <- mdnsEvent{kind: mdnsResponderUp}
	waitFor(t, func() bool { return len(r.live()) == 2 })
}

func TestAvahiUnavailable(t *testing.T) {
	for name, want := range map[string]bool{
		"org.freedesktop.DBus.Error.ServiceUnknown":    true,
		"org.freedesktop.DBus.Error.NameHasNoOwner":    true,
		"org.freedesktop.DBus.Error.Spawn.FileInvalid": true,
		"org.freedesktop.systemd1.UnitMasked":          true,
		"org.freedesktop.DBus.Error.AccessDenied":      false,
		"org.freedesktop.Avahi.CollisionError":         false,
	} {
		if got := avahiUnavailable(dbus.Error{Name: name}); got != want {
			t.Errorf("%s: got %v, want %v", name, got, want)
		}
	}
	if avahiUnavailable(errors.New("plain")) {
		t.Error("a non D-Bus error is not unavailability")
	}
}
