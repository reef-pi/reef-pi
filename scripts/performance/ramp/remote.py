"""Installed entry point passed over a pinned SSH channel by run.py."""
import fcntl
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import types


def command(*args):
    return subprocess.check_output(args, text=True, timeout=4).strip()


identity = dict(model=Path("/proc/device-tree/model").read_text().rstrip("\0"),
                arch=command("dpkg", "--print-architecture"),
                version=command("dpkg-query", "-W", "-f=${Version}", "reef-pi"))
print(json.dumps(identity), flush=True)
payload = sys.stdin.readline()
if not payload:
    sys.exit(1)
sources, cookie, profile, stop = json.loads(payload)
for name in ("workload", "observe", "worker"):
    module = sys.modules[name] = types.ModuleType(name)
    exec(compile(sources[name], name+".py", "exec"), module.__dict__)

import worker

pid = int(command("systemctl", "show", "reef-pi", "-p", "MainPID", "--value"))
if pid <= 1 or Path(f"/proc/{pid}/comm").read_text().strip() != "reef-pi":
    raise RuntimeError("installed process mismatch")
if int(Path("/proc/sys/net/ipv4/ip_unprivileged_port_start").read_text()) <= 80:
    raise RuntimeError("unprivileged listener possible")
listener = command("ss", "-Hltn", "sport", "=", ":80")
if len(listener.splitlines()) != 1:
    raise RuntimeError("unverified listener")
base = Path("/var/lib/reef-pi")
if base.resolve() != base or base.stat().st_uid or base.stat().st_mode & 0o022:
    raise RuntimeError("insecure directory")
lock = os.open(base, os.O_RDONLY)
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)


def halt(*args):
    raise InterruptedError("bounded run interrupted")


for sig in (signal.SIGALRM, signal.SIGHUP, signal.SIGTERM):
    signal.signal(sig, halt)
signal.alarm(600)
worker.execute(worker.API(80, cookie), profile, pid, base, stop)
