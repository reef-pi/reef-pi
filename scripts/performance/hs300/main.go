// Command hs300 exports one explicitly mapped strip on workstation loopback.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/drivers/tplink"
)

type mapping struct{ Board, ID, Alias string }
type config struct {
	Address string
	Outlets []mapping
}

func (c config) valid() bool {
	addr, err := netip.ParseAddrPort(c.Address)
	if err != nil || !addr.Addr().IsPrivate() || addr.Port() != 9999 || len(c.Outlets) < 1 || len(c.Outlets) > 6 {
		return false
	}
	name := regexp.MustCompile("^[a-z0-9_-]{1,32}$")
	ids, boards := map[string]bool{}, map[string]bool{}
	for _, m := range c.Outlets {
		if !name.MatchString(m.Board) || m.ID == "" || m.Alias == "" || ids[m.ID] || boards[m.Board] {
			return false
		}
		ids[m.ID], boards[m.Board] = true, true
	}
	return true
}

type meter interface {
	Read(map[string]string) (map[string]tplink.HS300Realtime, error)
}
type collector struct {
	reader meter
	boards []mapping
	mu     sync.RWMutex
	at     time.Time
	values map[string]tplink.HS300Realtime
}

const interval = 15 * time.Second

// A single polling loop owns the reader. Scrapes never initiate device I/O.
func (c *collector) poll() {
	aliases := map[string]string{}
	for _, m := range c.boards {
		aliases[m.ID] = m.Alias
	}
	start := time.Now()
	values, err := c.reader.Read(aliases)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.values = nil
	if err != nil {
		return
	}
	for _, m := range c.boards {
		v, ok := values[m.ID]
		if !ok || math.IsInf(v.Total*3600, 0) {
			return
		}
	}
	c.at, c.values = start, values
}

func (c *collector) serve(w http.ResponseWriter, _ *http.Request) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	age := time.Since(c.at)
	success := 0
	if c.values != nil && age >= 0 && age < 2*interval {
		success = 1
	}
	fmt.Fprintf(w, "# HELP reef_hs300_success Latest poll complete and fresh.\n# TYPE reef_hs300_success gauge\nreef_hs300_success %d\n", success)
	if !c.at.IsZero() {
		fmt.Fprintf(w, "# HELP reef_hs300_age_seconds Time since last complete poll started.\n# TYPE reef_hs300_age_seconds gauge\nreef_hs300_age_seconds %g\n", age.Seconds())
	}
	if success == 0 {
		return
	}
	for _, metric := range []struct {
		name, help string
		value      func(tplink.HS300Realtime) float64
	}{
		{"current_amperes", "AC current in amperes.", func(v tplink.HS300Realtime) float64 { return v.Current / 1000 }},
		{"voltage_volts", "AC voltage in volts.", func(v tplink.HS300Realtime) float64 { return v.Voltage / 1000 }},
		{"power_watts", "AC power in watts.", func(v tplink.HS300Realtime) float64 { return v.Power / 1000 }},
		{"energy_joules", "Device energy register in joules. May reset.", func(v tplink.HS300Realtime) float64 { return v.Total * 3600 }},
	} {
		key := "reef_hs300_" + metric.name
		fmt.Fprintf(w, "# HELP %s %s\n# TYPE %s gauge\n", key, metric.help, key)
		for _, m := range c.boards {
			fmt.Fprintf(w, "%s{board=%q} %g\n", key, m.Board, metric.value(c.values[m.ID]))
		}
	}
}
func handler(c *collector) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /metrics", c.serve)
	return mux
}

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: hs300 private.json")
	}
	b, err := os.ReadFile(os.Args[1])
	var cfg config
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if err != nil || !json.Valid(b) || d.Decode(&cfg) != nil || !cfg.valid() {
		log.Fatal("invalid private mapping")
	}
	c := &collector{reader: tplink.NewHS300Meter(cfg.Address), boards: cfg.Outlets}
	srv := http.Server{Addr: "127.0.0.1:9817", Handler: handler(c), ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	listener, err := net.Listen("tcp", srv.Addr)
	if err != nil {
		log.Fatal(err)
	}
	go func() {
		for {
			start := time.Now()
			c.poll()
			time.Sleep(max(time.Second, interval-time.Since(start)))
		}
	}()
	log.Fatal(srv.Serve(listener))
}
