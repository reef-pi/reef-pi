package main

import (
	"os"

	"github.com/reef-pi/reef-pi/controller/settings"
	"github.com/reef-pi/reef-pi/controller/storage"
)

func check(e error) {
	if e != nil {
		panic(e)
	}
}
func main() {
	f, e := os.OpenFile("fixture.db", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	check(e)
	check(f.Close())
	db, e := storage.NewStore("fixture.db")
	check(e)
	defer db.Close()
	s := settings.DefaultSettings
	s.Name = "Fleet 3452"
	s.Pprof = os.Getenv("REEF_BENCH_PPROF") == "1"
	s.Address = "127.0.0.1:19346"
	s.Interface = "lo"
	s.Capabilities = settings.Capabilities{
		DevMode: true, Dashboard: true, Configuration: true,
		Equipment: true, Timers: true, Lighting: true, Temperature: true,
		ATO: true, Macro: true, Doser: true, Ph: true, HealthCheck: true,
	}
	check(db.CreateBucket(storage.ReefPiBucket))
	check(db.Update(storage.ReefPiBucket, "settings", s))
}
