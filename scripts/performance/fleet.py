"""Bounded loopback benchmark for a disposable Fleet 3452 controller."""
import argparse
import http.cookiejar
import json
import math
import os
from pathlib import Path
import sys
import time
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def summary(samples):
    ordered = sorted(samples)
    n = len(ordered)
    return dict(n=n, p50=ordered[math.ceil(n / 2)-1], p95=ordered[math.ceil(.95*n)-1])


def validate(settings):
    if settings.get("name") != "Fleet 3452" or settings.get("capabilities", {}).get("dev_mode") is not True:
        raise ValueError("Expected disposable development controller")


def usage(pid):
    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    return ((int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK"),
            int(fields[21]) * os.sysconf("SC_PAGE_SIZE") // 1024)


def run(pid, rounds):
    client = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), NoRedirect(),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def request(route, body=None):
        req = urllib.request.Request("http://127.0.0.1:19346" + route, body,
                                     {"Content-Type": "application/json"})
        with client.open(req, timeout=90 if body is not None else 5) as response:
            return response.read()

    login_start = time.perf_counter()
    request("/auth/signin", sys.stdin.buffer.read())
    login_ms = round((time.perf_counter() - login_start) * 1000)
    validate(json.loads(request("/api/settings")))
    samples = {key: [] for key in "dashboard equipment timers macros atos tcs phprobes lights".split()}
    start_cpu, rss = usage(pid)
    start = time.perf_counter()
    for _ in range(rounds):
        for key, values in samples.items():
            before = time.perf_counter()
            result = request("/api/" + key)
            values.append(round(1000 * (time.perf_counter() - before), 2))
            if not json.loads(result):
                raise ValueError("Missing fixture for " + key)
            time.sleep(.075)
        cpu, current = usage(pid)
        rss = max(rss, current)
    elapsed = time.perf_counter() - start
    return dict(login_ms=login_ms, ms={k: summary(v) for k, v in samples.items()},
                pooled=summary(sum(samples.values(), [])), rss_kib=rss,
                cpu_pct=round(100 * (cpu-start_cpu)/elapsed, 2), seconds=round(elapsed, 2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pid", type=int)
    parser.add_argument("rounds", type=int, choices=range(1, 11))
    print(json.dumps(run(**vars(parser.parse_args()))))
