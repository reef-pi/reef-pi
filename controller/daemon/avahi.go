package daemon

import (
	"errors"
	"fmt"
	"strings"

	"github.com/godbus/dbus/v5"
)

// avahi's D-Bus API, from avahi-daemon's org.freedesktop.Avahi.*.xml.
const (
	avahiBusName        = "org.freedesktop.Avahi"
	avahiServerIface    = "org.freedesktop.Avahi.Server"
	avahiEntryGroupFace = "org.freedesktop.Avahi.EntryGroup"
	avahiCollisionError = "org.freedesktop.Avahi.CollisionError"

	// AVAHI_IF_UNSPEC and AVAHI_PROTO_UNSPEC: every interface, IPv4 and IPv6.
	avahiIfUnspec    int32 = -1
	avahiProtoUnspec int32 = -1

	// AvahiEntryGroupState values reef-pi reacts to.
	avahiGroupCollision int32 = 3
	avahiGroupFailure   int32 = 4

	// AvahiServerState values. The host name is only valid while RUNNING:
	// avahi goes to REGISTERING when the name changes (SetHostName, or its
	// own rename after a conflict) and to COLLISION when another host
	// already uses it.
	avahiServerRegistering int32 = 1
	avahiServerRunning     int32 = 2
	avahiServerCollision   int32 = 3
	avahiServerFailure     int32 = 4
)

// avahiResponder talks to avahi-daemon over the system bus.
type avahiResponder struct {
	conn    *dbus.Conn
	server  dbus.BusObject
	signals chan *dbus.Signal
	events  chan mdnsEvent
	done    chan struct{}
}

func connectAvahi() (mdnsResponder, error) {
	conn, err := dbus.ConnectSystemBus()
	if err != nil {
		return nil, fmt.Errorf("connect to the system bus: %w", err)
	}
	a := &avahiResponder{
		conn:    conn,
		server:  conn.Object(avahiBusName, "/"),
		signals: make(chan *dbus.Signal, 16),
		events:  make(chan mdnsEvent, 16),
		done:    make(chan struct{}),
	}
	// Subscribe before any group exists, so no state change of one is missed.
	matches := [][]dbus.MatchOption{
		{dbus.WithMatchInterface(avahiEntryGroupFace), dbus.WithMatchMember("StateChanged")},
		{
			dbus.WithMatchObjectPath("/"),
			dbus.WithMatchInterface(avahiServerIface),
			dbus.WithMatchMember("StateChanged"),
		},
		{
			dbus.WithMatchSender("org.freedesktop.DBus"),
			dbus.WithMatchInterface("org.freedesktop.DBus"),
			dbus.WithMatchMember("NameOwnerChanged"),
			dbus.WithMatchArg(0, avahiBusName),
		},
	}
	for _, m := range matches {
		if err := conn.AddMatchSignal(m...); err != nil {
			return nil, errors.Join(fmt.Errorf("subscribe to avahi signals: %w", err), conn.Close())
		}
	}
	conn.Signal(a.signals)
	go a.translate()
	return a, nil
}

// translate turns D-Bus signals into publisher events. It ends when the
// connection closes, which closes the signal channel.
func (a *avahiResponder) translate() {
	defer close(a.done)
	defer close(a.events)
	for sig := range a.signals {
		ev, ok := avahiEvent(sig)
		if !ok {
			continue
		}
		a.events <- ev
	}
}

func avahiEvent(sig *dbus.Signal) (mdnsEvent, bool) {
	switch sig.Name {
	case avahiEntryGroupFace + ".StateChanged":
		var state int32
		var msg string
		if err := dbus.Store(sig.Body, &state, &msg); err != nil {
			return mdnsEvent{}, false
		}
		switch state {
		case avahiGroupCollision:
			return mdnsEvent{kind: mdnsCollision, group: string(sig.Path)}, true
		case avahiGroupFailure:
			return mdnsEvent{kind: mdnsFailure, group: string(sig.Path), err: msg}, true
		}
	case avahiServerIface + ".StateChanged":
		var state int32
		var msg string
		if err := dbus.Store(sig.Body, &state, &msg); err != nil {
			return mdnsEvent{}, false
		}
		switch state {
		case avahiServerRegistering, avahiServerCollision, avahiServerFailure:
			return mdnsEvent{kind: mdnsHostChanging}, true
		case avahiServerRunning:
			return mdnsEvent{kind: mdnsHostReady}, true
		}
	case "org.freedesktop.DBus.NameOwnerChanged":
		var name, oldOwner, newOwner string
		if err := dbus.Store(sig.Body, &name, &oldOwner, &newOwner); err != nil || name != avahiBusName {
			return mdnsEvent{}, false
		}
		if newOwner == "" {
			return mdnsEvent{kind: mdnsResponderDown}, true
		}
		return mdnsEvent{kind: mdnsResponderUp}, true
	}
	return mdnsEvent{}, false
}

func (a *avahiResponder) NewGroup() (mdnsGroup, error) {
	var path dbus.ObjectPath
	if err := a.server.Call(avahiServerIface+".EntryGroupNew", 0).Store(&path); err != nil {
		if avahiUnavailable(err) {
			return nil, errMDNSUnavailable
		}
		return nil, fmt.Errorf("create avahi entry group: %w", err)
	}
	return &avahiGroup{obj: a.conn.Object(avahiBusName, path)}, nil
}

// avahiUnavailable tells whether err means that avahi-daemon is not running
// and the bus could not start it: not installed (ServiceUnknown), installed
// but stopped outside systemd (Spawn.*), or its unit disabled (systemd1.*).
func avahiUnavailable(err error) bool {
	var dbusErr dbus.Error
	if !errors.As(err, &dbusErr) {
		return false
	}
	switch {
	case dbusErr.Name == "org.freedesktop.DBus.Error.ServiceUnknown",
		dbusErr.Name == "org.freedesktop.DBus.Error.NameHasNoOwner",
		strings.HasPrefix(dbusErr.Name, "org.freedesktop.DBus.Error.Spawn."),
		strings.HasPrefix(dbusErr.Name, "org.freedesktop.systemd1."):
		return true
	}
	return false
}

func (a *avahiResponder) AlternativeName(name string) (string, error) {
	var next string
	err := a.server.Call(avahiServerIface+".GetAlternativeServiceName", 0, name).Store(&next)
	return next, err
}

func (a *avahiResponder) Events() <-chan mdnsEvent { return a.events }

func (a *avahiResponder) Close() error {
	err := a.conn.Close()
	// Closing the connection closes the signal channel; drain events so
	// translate can finish.
	go func() {
		for range a.events {
		}
	}()
	<-a.done
	return err
}

type avahiGroup struct {
	obj dbus.BusObject
}

func (g *avahiGroup) ID() string { return string(g.obj.Path()) }

func (g *avahiGroup) AddService(name, serviceType string, port uint16, txt [][]byte) error {
	call := g.obj.Call(avahiEntryGroupFace+".AddService", 0,
		avahiIfUnspec, avahiProtoUnspec, uint32(0),
		name, serviceType, "", "", port, txt)
	var dbusErr dbus.Error
	if errors.As(call.Err, &dbusErr) && dbusErr.Name == avahiCollisionError {
		return errMDNSCollision
	}
	if call.Err != nil {
		return fmt.Errorf("add %s service: %w", serviceType, call.Err)
	}
	return nil
}

func (g *avahiGroup) Commit() error {
	return g.obj.Call(avahiEntryGroupFace+".Commit", 0).Err
}

func (g *avahiGroup) Free() error {
	return g.obj.Call(avahiEntryGroupFace+".Free", 0).Err
}
