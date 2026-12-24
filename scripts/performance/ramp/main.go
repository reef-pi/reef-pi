package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type job struct {
	UnwiredBCM     int
	Action         string
	Count          int
	Profile        Profile
	User, Password string
}
type identity struct{ Model, Arch, Version string }

func agent(ctx context.Context, fixture int) error {
	pid, dir, port, owner := fixture, "/var/lib/reef-pi", 80, uint32(0)
	if fixture == 0 {
		pid, _ = strconv.Atoi(cmd("systemctl", "show", "reef-pi", "-p", "MainPID", "--value"))
		emit(identity{read("/proc/device-tree/model"), cmd("dpkg", "--print-architecture"), cmd("dpkg-query", "-W", "-f=${Version}", "reef-pi")})
	} else {
		dir, _ = os.Getwd()
		owner = uint32(os.Geteuid())
		port = 19346
	}
	listener := cmd("ss", "-Hltnp", "sport", "=", ":"+strconv.Itoa(port))
	if pid <= 1 || !strings.HasPrefix(listener, "LISTEN") || strings.Contains(listener, "\n") {
		return errors.New("listener mismatch")
	}
	if fixture > 0 && (!strings.Contains(listener, "127.0.0.1:19346") || !strings.Contains(listener, fmt.Sprintf("pid=%d,", pid))) {
		return errors.New("disposable listener mismatch")
	}
	if fixture == 0 && number(read("/proc/sys/net/ipv4/ip_unprivileged_port_start")) <= 80 {
		return errors.New("unprivileged port")
	}
	resolved, e := filepath.EvalSymlinks(dir)
	if e != nil || resolved != dir {
		return unsafeGraph
	}
	f, e := os.Open(dir)
	if e != nil {
		return e
	}
	defer f.Close()
	info, e := f.Stat()
	if e != nil {
		return e
	}
	st := info.Sys().(*syscall.Stat_t)
	if st.Uid != owner || info.Mode()&0002 != 0 || (info.Mode()&0020 != 0 && st.Gid != 0) {
		return unsafeGraph
	}
	if e = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		return e
	}
	var j job
	a := client("http://127.0.0.1:"+strconv.Itoa(port), "")
	return runAgent(ctx, func() error {
		if e = json.NewDecoder(os.Stdin).Decode(&j); e != nil {
			return errors.New("invalid job")
		}
		if _, e = inspect(pid, dir); e != nil {
			return e
		}
		return a.login(j.User, j.Password)
	}, func(ctx context.Context) error {
		return a.runJob(ctx, j, pid, dir, owner, fixture > 0)
	})
}

func (a *api) runJob(ctx context.Context, j job, pid int, dir string, owner uint32, fixture bool) error {
	var e error
	if fixture {
		var s struct {
			Name         string
			Capabilities map[string]bool
		}
		if a.call("GET", "settings", nil, &s) != nil || s.Name != "Fleet 3452" || !s.Capabilities["dev_mode"] {
			return unsafeGraph
		}
	}
	if j.Action == "native-check" || j.Action == "native-install" {
		if fixture {
			return unsafeGraph
		}
		return a.nativeJob(ctx, pid, j)
	}
	if j.Action == "profile" {
		if !fixture || j.Count < 1 || j.Count > 32 {
			return unsafeGraph
		}
		if err := a.setup(dir, owner, j.Count, true); err != nil {
			return err
		}
		return a.profileFixture(ctx, pid, dir, owner, j.Profile)
	}
	if j.Action == "stop" {
		if e = a.stop(dir, owner); e != nil {
			return e
		}
	}
	if j.Action == "provision" || fixture && (j.Action == "composite" || j.Action == "measure" || j.Action == "exercise") {
		if j.Count < 1 || j.Count > 32 {
			return errors.New("count outside 1-32")
		}
		if e = a.setup(dir, owner, j.Count, true); e != nil {
			return e
		}
	}
	off, e := a.idle(dir, owner)
	if e != nil {
		return e
	}
	emit(map[string]any{"action": j.Action, "off": off})
	if j.Action == "composite" {
		return a.composite(ctx, pid, dir, owner, j.Count)
	}
	if j.Action == "exercise" {
		return a.exercise(ctx, pid, dir, owner, j.Count)
	}
	if j.Action == "measure" {
		return measure(ctx, a, j.Profile, pid, dir, owner)
	}
	return nil
}

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
	defer cancel()
	ctx, expire := context.WithTimeout(ctx, 30*time.Minute)
	defer expire()
	remote := flag.Bool("agent", false, "run native worker")
	pid := flag.Int("fixture-pid", 0, "loopback fixture PID")
	inventory := flag.String("inventory", "", "private JSON inventory")
	profile := flag.String("profile", "fixed.json", "rate profile")
	action := flag.String("action", "plan", "plan, composite, provision, exercise, measure, stop, native-check, native-install")
	count := flag.Int("count", 16, "virtual equipment count")
	bins := flag.String("bins", ".", "directory containing cross-built agents")
	csvOut := flag.Bool("csv", false, "convert stdin JSONL to CSV")
	meter := flag.String("meter", "", "optional single-board synchronized meter JSONL")
	flag.Parse()
	var e error
	if *csvOut {
		e = report(os.Stdin, os.Stdout, *meter)
	} else if *remote {
		e = agent(ctx, *pid)
	} else {
		e = launch(ctx, *inventory, *profile, *bins, *action, *count)
	}
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
}

func runAgent(ctx context.Context, prepare func() error, run func(context.Context) error) error {
	if err := prepare(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	ctx, stop := context.WithTimeout(ctx, 6*time.Minute)
	defer stop()
	return run(ctx)
}
