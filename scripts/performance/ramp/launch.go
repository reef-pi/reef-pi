package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type host struct {
	UnwiredBCM int
	identity
	Address, Alias, Key, Pins, User, Target string
	Disposable                              bool
	Count                                   int
}

func (h host) ssh() (args []string, err error) {
	ip, e := netip.ParseAddr(h.Address)
	if e != nil || !ip.IsPrivate() || !ip.Is4() || !h.Disposable || h.Model == "" || h.Version == "" || h.Key == "" || h.Pins == "" {
		return nil, errors.New("invalid allowlist")
	}
	if h.Alias == "" {
		h.Alias = h.Address
	}
	if !regexp.MustCompile(`^[a-z_][a-z0-9_-]*$`).MatchString(h.User) || !regexp.MustCompile(`^[A-Za-z0-9.-]+$`).MatchString(h.Alias) {
		return nil, errors.New("invalid SSH identity")
	}
	if !(h.Arch == "arm64" && h.Target == "arm64" || h.Arch == "armhf" && (h.Target == "armv6" || h.Target == "armv7")) {
		return nil, errors.New("invalid architecture")
	}
	return []string{"-F", "/dev/null", "-i", h.Key, "-oBatchMode=yes", "-oPreferredAuthentications=publickey", "-oStrictHostKeyChecking=yes", "-oIdentitiesOnly=yes", "-oIdentityAgent=none", "-oControlPath=none", "-oUpdateHostKeys=no", "-oGlobalKnownHostsFile=/dev/null", "-oConnectTimeout=6", "-oHostKeyAlias=" + h.Alias, "-oUserKnownHostsFile=" + h.Pins, h.User + "@" + h.Address}, nil
}
func load(path string, v any) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()
	if e = dec.Decode(v); e != nil {
		return e
	}
	if dec.Decode(new(any)) != io.EOF {
		return errors.New("trailing JSON")
	}
	return nil
}
func launch(ctx context.Context, inventory, profile, bins, action string, count int) error {
	var hosts []host
	if err := load(inventory, &hosts); err != nil {
		return err
	}
	if len(hosts) == 0 {
		return errors.New("empty inventory")
	}
	j := job{Action: action, Count: count}
	switch action {
	case "native-check", "native-install":
		for _, h := range hosts {
			if !candidate(h.UnwiredBCM) {
				return errors.New("missing approved unwired BCM")
			}
		}
	case "measure":
		if err := load(profile, &j.Profile); err != nil || !j.Profile.valid() {
			return errors.New("invalid profile")
		}
	case "composite", "plan", "provision", "stop", "exercise":
	default:
		return errors.New("unsupported action")
	}
	seen := map[string]bool{}
	for _, h := range hosts {
		if _, err := h.ssh(); err != nil {
			return err
		}
		if seen[h.Address] || h.Count < 0 || h.Count > 32 || count < 1 || count > 32 {
			return errors.New("duplicate target or invalid count")
		}
		seen[h.Address] = true
	}
	var failures []error
	for i, h := range hosts {
		j.UnwiredBCM = h.UnwiredBCM
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if h.Count > 0 {
			j.Count = h.Count
		} else {
			j.Count = count
		}
		emit(map[string]any{"board": i, "model": h.Model, "target": h.Target, "action": action, "count": j.Count})
		if action == "plan" {
			continue
		}
		if err := visit(ctx, h, bins, j); err != nil {
			failures = append(failures, fmt.Errorf("board %d: %w", i, err))
		}
	}
	return errors.Join(failures...)
}
func visit(ctx context.Context, h host, bins string, j job) error {
	args, e := h.ssh()
	if e != nil {
		return e
	}
	ssh := func(c context.Context, line string) *exec.Cmd {
		return exec.CommandContext(c, "ssh", append(args, line)...)
	}
	check := ssh(ctx, `set -e; tr -d '\000' </proc/device-tree/model; echo; dpkg --print-architecture; dpkg-query -W -f='${Version}' reef-pi`)
	got, e := check.Output()
	if e != nil || strings.TrimSpace(string(got)) != h.Model+"\n"+h.Arch+"\n"+h.Version {
		return errors.New("pinned preflight failed")
	}
	data, e := os.ReadFile(filepath.Join(bins, "ramp-"+h.Target))
	if e != nil {
		return e
	}
	tmp, e := ssh(ctx, "umask 077; mktemp -d /tmp/reef-ramp.XXXXXXXX").Output()
	dir := strings.TrimSpace(string(tmp))
	if e != nil || !regexp.MustCompile(`^/tmp/reef-ramp\.[a-zA-Z0-9]{8}$`).MatchString(dir) {
		return errors.New("scratch allocation failed")
	}
	defer func() {
		clean, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if ssh(clean, "rm -f -- "+dir+"/run && rmdir "+dir).Run() != nil {
			fmt.Fprintln(os.Stderr, "agent cleanup unconfirmed")
		}
	}()
	put := ssh(ctx, fmt.Sprintf("set -e; cd %s; umask 077; cat >run; echo '%x  run' | sha256sum -c -; chmod 700 run", dir, sha256.Sum256(data)))
	put.Stdin = bytes.NewReader(data)
	if e = put.Run(); e != nil {
		return errors.New("agent staging failed")
	}
	proc := ssh(ctx, dir+"/run -agent")
	proc.Stderr = os.Stderr
	in, e := proc.StdinPipe()
	if e != nil {
		return e
	}
	out, e := proc.StdoutPipe()
	if e != nil {
		return e
	}
	if e = proc.Start(); e != nil {
		return e
	}
	defer func() {
		in.Close()
		if proc.ProcessState == nil {
			proc.Wait()
		}
	}()
	reader := bufio.NewReader(out)
	line, e := reader.ReadBytes('\n')
	var target identity
	if e != nil || json.Unmarshal(line, &target) != nil || target != h.identity {
		return errors.New("agent identity mismatch")
	}
	tty, e := os.Open("/dev/tty")
	if e != nil {
		return errors.New("interactive terminal required")
	}
	defer tty.Close()
	prompt := exec.CommandContext(ctx, "systemd-ask-password", "--echo=yes", "--timeout=600", h.Model+" reef-pi username")
	prompt.Stdin = tty
	prompt.Stderr = os.Stderr
	answer, e := prompt.Output()
	name := string(answer)
	if e != nil || strings.TrimSpace(name) == "" {
		return errors.New("missing app user")
	}
	j.User = strings.TrimSpace(name)
	ask := exec.CommandContext(ctx, "systemd-ask-password", "--timeout=90", "reef-pi password")
	ask.Stdin = tty
	ask.Stderr = os.Stderr
	password, e := ask.Output()
	if e != nil {
		return errors.New("password prompt failed")
	}
	j.Password = strings.TrimSuffix(string(password), "\n")
	if e = json.NewEncoder(in).Encode(j); e != nil {
		return errors.New("agent input failed")
	}
	in.Close()
	if _, e = io.Copy(os.Stdout, reader); e != nil {
		return e
	}
	return proc.Wait()
}
