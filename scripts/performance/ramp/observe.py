"""Native Linux measurement. Times are seconds since epoch or monotonic deltas."""
import os
from pathlib import Path
import shutil
import stat
import subprocess
import threading
import time


def outputs(directory, count):
    os.umask(0o077)
    if directory == Path("/var/lib/reef-pi"):
        paths = [directory / f"virtual-ramp-3452-{n:02}.state" for n in range(count)]
        for path in paths:
            try:
                info = path.lstat()
            except FileNotFoundError:
                continue
            if (not stat.S_ISREG(info.st_mode) or info.st_uid or info.st_nlink != 1
                    or info.st_mode & 0o022 or info.st_size != 1 or path.read_bytes() not in (b"0", b"1")):
                raise RuntimeError("invalid existing state file")
        return paths
    directory.mkdir(mode=0o700, exist_ok=True)
    def private(path, kind):
        s = path.lstat()
        if s.st_uid != os.geteuid() or s.st_mode & 0o077 or not kind(s.st_mode):
            raise ValueError("not private")
    private(directory, stat.S_ISDIR)
    paths = []
    for n in range(count):
        path = directory / f"out-{n:02}"
        try:
            with path.open("xb") as f:
                f.write(b"0")
        except FileExistsError:
            pass
        private(path, stat.S_ISREG)
        if path.stat().st_nlink != 1 or path.read_bytes() not in (b"0", b"1"):
            raise ValueError("unsafe output")
        paths.append(path)
    return paths


def sample(pid, directory):
    proc = Path("/proc") / str(pid)
    fields = (proc/"stat").read_text().rsplit(")", 1)[1].split()
    mem = int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])
    disk = shutil.disk_usage(directory).free
    sensor = Path("/sys/class/thermal/thermal_zone0/temp")
    temp = float(sensor.read_text())/1000 if sensor.exists() else None
    if mem < 32000 or disk < 24000000 or (temp is not None and temp >= 78):
        raise RuntimeError("resource threshold")
    flags = None
    if shutil.which("vcgencmd"):
        r = subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, timeout=2)
        if r.stdout.startswith(b"throttled="):
            flags = int(r.stdout.split(b"=")[1], 16)
    alarms = list(Path("/sys/class/hwmon").glob("*/in0_lcrit_alarm"))
    if (flags is not None and flags & 15) or any(int(f.read_text()) for f in alarms):
        raise RuntimeError("power threshold")
    if flags is None and not alarms and Path("/proc/device-tree/model").exists():
        raise RuntimeError("no power signal")
    try:
        io = int((proc/"io").read_text().split("\nwrite_bytes:")[1].split()[0])
    except PermissionError:
        io = None
    return dict(ts=time.time(), cpu=(int(fields[11])+int(fields[12]))/os.sysconf("SC_CLK_TCK"),
                rss=int(fields[21])*os.sysconf("SC_PAGE_SIZE")//1024, start=fields[19],
                free_kib=mem, disk=disk, temp=temp, flags=flags, alarm=bool(alarms),
                written=io, amps=None)


class Observer:
    def __init__(self, paths, pid):
        self.paths, self.pid = paths, pid
        self.edges = [[] for _ in paths]
        self.samples = []
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.watch)
        self.error = None

    def watch(self):
        last = [b"0"] * len(self.paths)
        try:
            while not self.stop.is_set():
                for i, path in enumerate(self.paths):
                    value = path.read_bytes()
                    if value and value != last[i]:
                        self.edges[i].append((time.time(), int(value)))
                        last[i] = value
                if not self.samples or time.time() - self.samples[-1]["ts"] >= 1:
                    self.samples.append(sample(self.pid, self.paths[0].parent))
                    if self.samples[0]["start"] != self.samples[-1]["start"]:
                        raise RuntimeError("process changed")
                self.stop.wait(.08)
        except Exception as e:
            self.error = e
            self.stop.set()
