package daemon

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/reef-pi/reef-pi/controller/settings"
)

// mdnsServiceType is the DNS-SD type reef-pi announces itself under, so
// clients such as Home Assistant can find controllers on the local network.
const mdnsServiceType = "_reef-pi._tcp"

// maxServiceNameBytes is the longest DNS label, and so the longest service
// instance name.
const maxServiceNameBytes = 63

// mdnsAppID keys the instance id derived from the machine id, so the id
// identifies this machine to reef-pi clients without exposing the machine id
// itself (see machine-id(5)).
const mdnsAppID = "6f1d3c2e-reef-pi-mdns-instance-id"

var machineIDFiles = []string{"/etc/machine-id", "/var/lib/dbus/machine-id"}

// mdnsAdvert is what reef-pi announces: one instance name, published under
// every type in types, on one port, with the same TXT records.
type mdnsAdvert struct {
	name  string
	types []string
	port  uint16
	txt   [][]byte
}

// newMDNSAdvert builds the advertisement for the API server described by s.
// It reports false when the server only listens on loopback, where nothing on
// the network could reach it.
func newMDNSAdvert(s settings.Settings, version, id string) (mdnsAdvert, bool, error) {
	host, portStr, err := net.SplitHostPort(s.Address)
	if err != nil {
		return mdnsAdvert{}, false, fmt.Errorf("parse address %q: %w", s.Address, err)
	}
	port, err := strconv.ParseUint(portStr, 10, 16)
	if err != nil || port == 0 {
		return mdnsAdvert{}, false, fmt.Errorf("parse port of address %q", s.Address)
	}
	if isLoopbackHost(host) {
		return mdnsAdvert{}, false, nil
	}

	webType, https := "_http._tcp", "0"
	if s.HTTPS {
		webType, https = "_https._tcp", "1"
	}
	txt := []string{"path=/", "https=" + https}
	if version != "" {
		txt = append(txt, "version="+version)
	}
	if id != "" {
		txt = append(txt, "id="+id)
	}
	records := make([][]byte, len(txt))
	for i, t := range txt {
		records[i] = []byte(t)
	}
	return mdnsAdvert{
		name:  serviceName(s.Name),
		types: []string{mdnsServiceType, webType},
		port:  uint16(port),
		txt:   records,
	}, true, nil
}

func isLoopbackHost(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// serviceName makes a valid instance name from the controller's name: not
// empty, and at most one DNS label long, cut on a character boundary.
func serviceName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return settings.DefaultSettings.Name
	}
	for len(name) > maxServiceNameBytes {
		_, size := utf8.DecodeLastRuneInString(name)
		name = name[:len(name)-size]
	}
	return name
}

// mdnsInstanceID returns an id that stays the same across restarts and
// address changes, so a client can tell controllers apart. It is empty when
// the machine has no machine id.
func mdnsInstanceID(files []string) string {
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			continue
		}
		machineID := strings.TrimSpace(string(b))
		if machineID == "" {
			continue
		}
		mac := hmac.New(sha256.New, []byte(machineID))
		mac.Write([]byte(mdnsAppID))
		return hex.EncodeToString(mac.Sum(nil)[:16])
	}
	return ""
}

// errMDNSCollision reports that another service on the network already uses
// the instance name.
var errMDNSCollision = errors.New("mdns: service name already in use")

// errMDNSUnavailable reports that no mDNS responder runs, as on hosts
// without avahi-daemon. reef-pi works without one, so this is only a warning.
var errMDNSUnavailable = errors.New("mdns: avahi-daemon is not running")

// maxMDNSRenames bounds how many alternative names are tried after
// collisions, so two misbehaving hosts cannot keep reef-pi renaming forever.
const maxMDNSRenames = 32

type mdnsEventKind int

const (
	// mdnsCollision: the published name clashed with another host's.
	mdnsCollision mdnsEventKind = iota
	// mdnsFailure: the responder could not publish the services.
	mdnsFailure
	// mdnsResponderUp: the responder (re)started, and holds none of
	// reef-pi's services.
	mdnsResponderUp
	// mdnsResponderDown: the responder went away with reef-pi's services.
	mdnsResponderDown
	// mdnsHostChanging: the responder's host name is changing or clashes
	// with another host's, so published services point at a stale name.
	mdnsHostChanging
	// mdnsHostReady: the responder registered its host name and accepts
	// services again.
	mdnsHostReady
)

type mdnsEvent struct {
	kind mdnsEventKind
	// group is the entry group a collision or failure is about, so events
	// from a group already replaced are ignored.
	group string
	err   string
}

// mdnsResponder is the part of the mDNS responder (avahi) the publisher uses.
type mdnsResponder interface {
	// NewGroup creates an empty group of services, published together.
	NewGroup() (mdnsGroup, error)
	// AlternativeName returns the name to try after name collided.
	AlternativeName(name string) (string, error)
	// Events delivers what happens to the responder and its groups.
	Events() <-chan mdnsEvent
	Close() error
}

type mdnsGroup interface {
	ID() string
	// AddService adds a service; it returns errMDNSCollision when the name
	// is already taken on this host.
	AddService(name, serviceType string, port uint16, txt [][]byte) error
	Commit() error
	// Free withdraws the group's services from the network.
	Free() error
}

// mdnsPublisher keeps reef-pi's services published while it runs: it picks
// a new name on collisions and publishes again when the responder restarts.
type mdnsPublisher struct {
	responder mdnsResponder
	advert    mdnsAdvert
	name      string
	group     mdnsGroup
	renames   int
	quit      chan struct{}
	done      chan struct{}
}

func newMDNSPublisher(r mdnsResponder, ad mdnsAdvert) *mdnsPublisher {
	return &mdnsPublisher{
		responder: r,
		advert:    ad,
		name:      ad.name,
		quit:      make(chan struct{}),
		done:      make(chan struct{}),
	}
}

func (p *mdnsPublisher) start() {
	p.publish()
	go p.run()
}

func (p *mdnsPublisher) run() {
	defer close(p.done)
	events := p.responder.Events()
	for {
		select {
		case <-p.quit:
			return
		case ev, ok := <-events:
			if !ok {
				return
			}
			p.handle(ev)
		}
	}
}

func (p *mdnsPublisher) handle(ev mdnsEvent) {
	switch ev.kind {
	case mdnsResponderUp:
		// A new responder holds none of the old one's groups.
		p.group = nil
		p.publish()
	case mdnsResponderDown:
		// The responder took the group with it.
		p.group = nil
	case mdnsHostChanging:
		// The services' records name the old host: withdraw them until the
		// new name is registered, as avahi's client examples do.
		if p.group != nil {
			log.Println("mdns: host name is changing, withdrawing", p.name)
		}
		p.withdraw()
	case mdnsHostReady:
		if p.group == nil {
			p.publish()
		}
	case mdnsCollision:
		if p.group == nil || ev.group != p.group.ID() {
			return
		}
		p.withdraw()
		if p.rename() {
			p.publish()
		}
	case mdnsFailure:
		if p.group == nil || ev.group != p.group.ID() {
			return
		}
		log.Println("ERROR: mdns: failed to publish", p.name+":", ev.err)
		p.withdraw()
	}
}

// publish announces every service of the advertisement in a new group,
// renaming on collisions with services of this host.
func (p *mdnsPublisher) publish() {
	for {
		err := p.tryPublish()
		if err == nil {
			log.Println("mdns: announcing", p.name, "on port", p.advert.port)
			return
		}
		if errors.Is(err, errMDNSUnavailable) {
			log.Println("WARN: mdns: avahi-daemon is not running, reef-pi will be announced once it starts")
			return
		}
		if !errors.Is(err, errMDNSCollision) {
			log.Println("ERROR: mdns: failed to publish", p.name+":", err)
			return
		}
		if !p.rename() {
			return
		}
	}
}

func (p *mdnsPublisher) tryPublish() error {
	g, err := p.responder.NewGroup()
	if err != nil {
		return err
	}
	for _, t := range p.advert.types {
		if err := g.AddService(p.name, t, p.advert.port, p.advert.txt); err != nil {
			return errors.Join(err, g.Free())
		}
	}
	if err := g.Commit(); err != nil {
		return errors.Join(err, g.Free())
	}
	p.group = g
	return nil
}

func (p *mdnsPublisher) rename() bool {
	if p.renames >= maxMDNSRenames {
		log.Println("ERROR: mdns: giving up after", p.renames, "name collisions")
		return false
	}
	next, err := p.responder.AlternativeName(p.name)
	if err != nil {
		log.Println("ERROR: mdns: failed to pick a new name after a collision:", err)
		return false
	}
	log.Println("mdns: name", p.name, "is in use, trying", next)
	p.name = next
	p.renames++
	return true
}

func (p *mdnsPublisher) withdraw() {
	if p.group == nil {
		return
	}
	if err := p.group.Free(); err != nil {
		log.Println("ERROR: mdns: failed to withdraw", p.name+":", err)
	}
	p.group = nil
}

// stop withdraws the services and closes the responder connection.
func (p *mdnsPublisher) stop() error {
	close(p.quit)
	<-p.done
	p.withdraw()
	return p.responder.Close()
}

// startMDNS announces the API server on the local network when the mdns
// setting is on. Without a responder reef-pi runs as before: it logs why
// and carries on.
func (r *ReefPi) startMDNS() {
	if !r.settings.MDNS {
		return
	}
	ad, ok, err := newMDNSAdvert(r.settings, r.version, mdnsInstanceID(machineIDFiles))
	if err != nil {
		log.Println("ERROR: mdns:", err)
		return
	}
	if !ok {
		log.Println("mdns: not announcing, the API server listens on loopback only:", r.settings.Address)
		return
	}
	connect := r.mdnsConnect
	if connect == nil {
		connect = connectAvahi
	}
	responder, err := connect()
	if err != nil {
		log.Println("WARN: mdns: no system bus, reef-pi will not be announced on the network:", err)
		return
	}
	r.mdns = newMDNSPublisher(responder, ad)
	r.mdns.start()
}

func (r *ReefPi) stopMDNS() error {
	if r.mdns == nil {
		return nil
	}
	err := r.mdns.stop()
	r.mdns = nil
	return err
}
