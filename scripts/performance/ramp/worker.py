"""Execute only inside the verified lab host."""
import concurrent.futures as futures
from http.client import HTTPConnection
import json
import math
from pathlib import Path
import time

from observe import Observer, outputs, sample
from workload import TAG, plan, recover, disarm, provision, quantiles, schedule, transitions, validate


def emit(**data):
    print(json.dumps(data), flush=True)


class API:
    def __init__(self, port, cookie):
        self.port, self.cookie = port, cookie

    def __call__(self, route, method="GET", body=None):
        c = HTTPConnection("127.0.0.1", self.port, timeout=6)
        try:
            c.request(method, "/api/"+route, json.dumps(body) if body else None,
                      {"Cookie": self.cookie, "Content-Type": "application/json"})
            r = c.getresponse()
            raw = r.read()
            if r.status != 200:
                raise RuntimeError(f"{method} {route.split('/')[0]} HTTP {r.status}")
            if method == "GET":
                return json.loads(raw)
        finally:
            c.close()


def cycle(api, profile, pid, paths, graph):
    equipment, timers, macros = graph
    obs = Observer(paths, pid)
    due = math.ceil(time.time()) + 4 + len(timers)//10
    spread = 2 if profile.get("pattern") == "spread" else 0
    def times(i):
        return [due + i % (spread+1) + k*3 for k in range(2)]
    start = time.monotonic()
    until = due+6+spread
    obs.thread.start()
    errors, reads, writes = [], [], []

    def read(index):
        routes = ["dashboard", "macros", "equipment", "timers", "atos", "tcs"]
        while not obs.stop.is_set() and time.time() < until:
            before = time.monotonic()
            try:
                route = routes[index % len(routes)]
                api(route)
                reads.append((route, round((time.monotonic()-before)*1000, 3)))
            except Exception as exc:
                errors.append(type(exc).__name__)
                obs.stop.set()
            index += 1
            obs.stop.wait(profile.get("pause_ms", 70) / 1000)

    def run_macro(key):
        before = time.monotonic()
        api("macros/"+key+"/run", "POST", {})
        writes.append(round(1000*(time.monotonic()-before), 2))

    try:
        for i, (key, job) in enumerate(timers):
            if obs.stop.is_set() or time.time() >= due-.4:
                raise RuntimeError("arming deadline or telemetry")
            api("timers/"+key, "POST", schedule(job["name"], job["target"]["id"], times(i//2)[i%2]))
        if time.time() >= due:
            raise RuntimeError("late schedule")
        read_start = time.time()
        until = max(until, time.time()+profile["seconds"])
        with futures.ThreadPoolExecutor(profile["readers"]+len(macros)) as pool:
            tasks = [pool.submit(read, i) for i in range(profile["readers"])]
            while time.time() < due + 5 + spread and not obs.stop.wait(.1):
                pass
            if not obs.stop.is_set():
                tasks.extend(pool.submit(run_macro, key) for key in macros)
            for task in tasks:
                task.result()
            obs.stop.wait(.35)  # allow final macro OFF to be sampled
        if obs.error:
            raise obs.error
    finally:
        obs.stop.set()
        obs.thread.join(4)
        disarm(api, equipment, timers)
        if any(p.read_bytes() != b"0" for p in paths):
            raise RuntimeError("independent OFF check failed")
    missed = extra = 0
    drift = []
    for i, edges in enumerate(obs.edges):
        rises = [ts for ts, v in edges if v and ts < due+5+spread]
        m, x = transitions(rises, times(i))
        missed += m
        extra += x
        drift.extend(round(1000*(a-b), 1) for a, b in zip(rises, times(i)) if -.15 <= a-b < 1)
    samples = obs.samples
    a, b = samples[0], samples[-1]
    elapsed = b["ts"]-a["ts"]
    macro_ok = all([v for ts, v in edges if ts >= due+5+spread] ==
                   ([1, 0] if i % 2 == 0 else []) for i, edges in enumerate(obs.edges))
    ms = quantiles([v for _, v in reads])
    emit(stage=len(paths), timers=len(timers), macros=len(macros), edges=obs.edges,
         samples=samples, requests=reads, errors=errors, macro_ms=writes,
         summary=dict(n=len(reads), elapsed=round(time.monotonic()-start, 2),
                      rps=round(len(reads)/(until-read_start), 2) if reads else 0,
                      ms=ms, cpu=round(100*(b["cpu"]-a["cpu"])/elapsed, 2) if elapsed else None,
                      rss=max(s["rss"] for s in samples), missed=missed, extra=extra,
                      drift_ms=quantiles(drift), off=True, macro_edges_ok=macro_ok))
    if not macro_ok or missed or extra or errors or not reads or ms[1] > profile.get("limit_ms", 500):
        raise RuntimeError("stage threshold")


def execute(api, profile, pid, directory, stop_only=False):
    validate(profile)
    api("me")
    if directory == Path("/var/lib/reef-pi"):
        existing, jobs = recover(api)
        if existing:
            disarm(api, existing, jobs)
        if stop_only:
            for row in api("drivers"):
                if row["name"].startswith(TAG):
                    index = int(row["name"][len(TAG):].split()[0])-1
                    path = directory / f"virtual-ramp-3452-{index:02}.state"
                    if path.is_symlink() or path.read_bytes() != b"0":
                        raise RuntimeError("OFF verification failed")
            emit(stopped=len(existing), disabled=len(jobs))
            return
        expected = plan(32, profile["seed"])
        if any(x["name"].startswith(TAG) and x["name"] not in expected for x in api("drivers")):
            raise ValueError("use original seed or a fresh lab")
    elif stop_only:
        raise ValueError("stop mode requires installed graph")
    for n in profile["stages"]:
        sample(pid, directory.parent)
        paths = outputs(directory, n)
        graph = provision(api, paths, profile["seed"])
        disarm(api, *graph[:2])
        emit(ready=n, seed=profile["seed"])
        for _ in range(profile["cycles"]):
            cycle(api, profile, pid, paths, graph)
