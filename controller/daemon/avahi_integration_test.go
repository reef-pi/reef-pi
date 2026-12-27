//go:build avahi_integration

// These tests talk to a real avahi-daemon over the system bus. Run them on a
// Linux host with avahi-daemon and avahi-utils:
//
//	go test -tags avahi_integration -run Avahi ./controller/daemon/
//
// scripts/avahi-integration.sh runs all of them, as CI does, in a throwaway
// container.
package daemon

import (
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"
)

// browse lists the resolved _reef-pi._tcp services avahi-browse sees, as
// "name;port;txt;host" lines. A service whose records point at a host name
// that no longer resolves is listed by avahi-browse but never resolved, so
// it is left out.
func browse(t *testing.T) []string {
	t.Helper()
	out, err := exec.Command("avahi-browse", "--resolve", "--parsable", "--terminate", "--no-db-lookup", mdnsServiceType).Output()
	if err != nil {
		t.Fatalf("avahi-browse: %v", err)
	}
	var found []string
	seen := map[string]bool{}
	for _, line := range strings.Split(string(out), "\n") {
		// =;iface;proto;name;type;domain;host;address;port;txt
		f := strings.Split(line, ";")
		if len(f) < 10 || f[0] != "=" {
			continue
		}
		entry := unescapeBrowse(f[3]) + ";" + f[8] + ";" + f[9] + ";" + f[6]
		if !seen[entry] {
			seen[entry] = true
			found = append(found, entry)
		}
	}
	return found
}

// unescapeBrowse decodes the \DDD (decimal) escapes avahi-browse --parsable
// writes for characters such as space and '#'.
func unescapeBrowse(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+4 <= len(s) {
			if n, err := strconv.Atoi(s[i+1 : i+4]); err == nil {
				b.WriteByte(byte(n))
				i += 3
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

func waitBrowse(t *testing.T, cond func([]string) bool) []string {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		got := browse(t)
		if cond(got) {
			return got
		}
		if time.Now().After(deadline) {
			t.Fatalf("avahi-browse never showed the expected services, last saw %v", got)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func hasName(entries []string, name string) bool {
	for _, e := range entries {
		if strings.HasPrefix(e, name+";") {
			return true
		}
	}
	return false
}

func TestAvahiPublishesRenamesAndWithdraws(t *testing.T) {
	ad := mdnsAdvert{
		name:  "reef-pi integration",
		types: []string{mdnsServiceType, "_http._tcp"},
		port:  8080,
		txt:   [][]byte{[]byte("path=/"), []byte("https=0"), []byte("id=abc")},
	}

	r1, err := connectAvahi()
	if err != nil {
		t.Fatal(err)
	}
	p1 := newMDNSPublisher(r1, ad)
	p1.start()
	got := waitBrowse(t, func(e []string) bool { return hasName(e, "reef-pi integration") })
	for _, e := range got {
		if strings.HasPrefix(e, "reef-pi integration;") {
			if !strings.HasPrefix(e, "reef-pi integration;8080;") || !strings.Contains(e, `"id=abc"`) {
				t.Errorf("unexpected service record %q", e)
			}
		}
	}

	// A second controller with the same name must pick another one. avahi
	// reports the collision through the group's StateChanged signal.
	r2, err := connectAvahi()
	if err != nil {
		t.Fatal(err)
	}
	// Identical records do not conflict in mDNS, so it listens elsewhere.
	ad2 := ad
	ad2.port = 8081
	p2 := newMDNSPublisher(r2, ad2)
	p2.start()
	waitBrowse(t, func(e []string) bool {
		return hasName(e, "reef-pi integration") && hasName(e, "reef-pi integration #2")
	})

	if err := p1.stop(); err != nil {
		t.Fatal(err)
	}
	if err := p2.stop(); err != nil {
		t.Fatal(err)
	}
	waitBrowse(t, func(e []string) bool { return len(e) == 0 })
}

// TestAvahiRepublishesAfterRestart restarts avahi-daemon, so it only runs
// where that is fine, such as a throwaway container: set
// REEF_PI_AVAHI_RESTART=1.
func TestAvahiRepublishesAfterRestart(t *testing.T) {
	if os.Getenv("REEF_PI_AVAHI_RESTART") != "1" {
		t.Skip("set REEF_PI_AVAHI_RESTART=1 to let this test restart avahi-daemon")
	}
	ad := mdnsAdvert{name: "reef-pi restart", types: []string{mdnsServiceType}, port: 8080}
	r, err := connectAvahi()
	if err != nil {
		t.Fatal(err)
	}
	p := newMDNSPublisher(r, ad)
	p.start()
	defer p.stop()
	waitBrowse(t, func(e []string) bool { return hasName(e, "reef-pi restart") })

	if out, err := exec.Command("avahi-daemon", "--kill").CombinedOutput(); err != nil {
		t.Fatalf("stop avahi: %v %s", err, out)
	}
	time.Sleep(time.Second)
	if out, err := exec.Command("avahi-daemon", "--no-drop-root", "--no-rlimits", "-D").CombinedOutput(); err != nil {
		t.Fatalf("start avahi: %v %s", err, out)
	}
	waitBrowse(t, func(e []string) bool { return hasName(e, "reef-pi restart") })
}

// TestAvahiRepublishesAfterHostRename renames avahi's host with
// SetHostName, as avahi does on its own after a host name conflict, and
// checks the service resolves to the new name. Like the restart test, it
// changes avahi's state, so it needs REEF_PI_AVAHI_RESTART=1.
func TestAvahiRepublishesAfterHostRename(t *testing.T) {
	if os.Getenv("REEF_PI_AVAHI_RESTART") != "1" {
		t.Skip("set REEF_PI_AVAHI_RESTART=1 to let this test rename avahi's host")
	}
	r, err := connectAvahi()
	if err != nil {
		t.Fatal(err)
	}
	server := r.(*avahiResponder).server
	var oldHost string
	if err := server.Call(avahiServerIface+".GetHostName", 0).Store(&oldHost); err != nil {
		t.Fatal(err)
	}
	setHost := func(name string) {
		t.Helper()
		if err := server.Call(avahiServerIface+".SetHostName", 0, name).Err; err != nil {
			t.Fatalf("SetHostName %q: %v", name, err)
		}
	}

	p := newMDNSPublisher(r, mdnsAdvert{name: "reef-pi rename", types: []string{mdnsServiceType}, port: 8080})
	p.start()
	// A cleanup, not a defer: cleanups run last-in first-out, after the
	// test, so the host name below is restored before this closes the
	// connection it uses.
	t.Cleanup(func() { p.stop() })
	resolvesTo := func(host string) func([]string) bool {
		return func(e []string) bool {
			for _, s := range e {
				if strings.HasPrefix(s, "reef-pi rename;") && strings.HasSuffix(s, ";"+host+".local") {
					return true
				}
			}
			return false
		}
	}
	waitBrowse(t, resolvesTo(oldHost))

	newHost := oldHost + "-renamed"
	setHost(newHost)
	t.Cleanup(func() { setHost(oldHost) })
	waitBrowse(t, resolvesTo(newHost))
}

// TestAvahiPublishesOnceAvahiStarts starts reef-pi's publisher while
// avahi-daemon is stopped, then starts avahi-daemon. Like the restart test,
// it needs REEF_PI_AVAHI_RESTART=1.
func TestAvahiPublishesOnceAvahiStarts(t *testing.T) {
	if os.Getenv("REEF_PI_AVAHI_RESTART") != "1" {
		t.Skip("set REEF_PI_AVAHI_RESTART=1 to let this test restart avahi-daemon")
	}
	if out, err := exec.Command("avahi-daemon", "--kill").CombinedOutput(); err != nil {
		t.Fatalf("stop avahi: %v %s", err, out)
	}
	time.Sleep(time.Second)

	r, err := connectAvahi()
	if err != nil {
		t.Fatal(err)
	}
	p := newMDNSPublisher(r, mdnsAdvert{name: "reef-pi late", types: []string{mdnsServiceType}, port: 8080})
	p.start()
	defer p.stop()

	if out, err := exec.Command("avahi-daemon", "--no-drop-root", "--no-rlimits", "-D").CombinedOutput(); err != nil {
		t.Fatalf("start avahi: %v %s", err, out)
	}
	waitBrowse(t, func(e []string) bool { return hasName(e, "reef-pi late") })
}
