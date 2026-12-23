"""Recompute the published tables from the archived samples, without hardware."""

import json
import math
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPORT = (ROOT / "README.md").read_text()


def check(condition, context):
    if not condition:
        raise ValueError(context)


def stats(samples, count):
    check(len(samples) == count, f"Expected {count} samples")
    check(all(type(x) in (float, int) and math.isfinite(x) and x > 0 for x in samples),
          "Expected positive finite measurements")
    return statistics.median(samples), sorted(samples)[math.ceil(0.95 * count) - 1]


def row(label, *values):
    matches = [line for line in REPORT.splitlines() if line.startswith("| " + label)]
    suffix = " | " + " | ".join(map(str, values)) + " |"
    check(len(matches) == 1 and matches[0].endswith(suffix), f"{label} expected{suffix}")


def pi4():
    for name in ("buster", "bullseye", "bookworm", "trixie", "buster-ram", "trixie-ram"):
        path = f"pi4/{name}-baseline.json"
        data = json.loads((ROOT / path).read_text())
        check(data["binary_sha256"] in REPORT and data["userspace"] == "armhf", path)
        times = []
        for key, count in (("startup_http_ready_ms", 8), ("authenticated_dashboard_api_ms", 100)):
            metric = data[key]
            median, p95 = stats(metric["samples"], count)
            check(metric["n"] == count and p95 == metric["p95_nearest_rank"], path)
            # Stored samples and the original median were rounded independently.
            check(abs(median - metric["median"]) <= 0.000500001, path)
            times.append(f"{metric['median']:.3f} / {p95:.3f}")
        rss = " → ".join(map(str, data["rss_kib_before_after"]))
        label = name.split("-")[0].title() + (" RAM" if name.endswith("-ram") else "")
        row(f"[{label}]({path})", data["kernel"], *times, rss, f"{data['warm_cpu_ms']:g}")


def pi5():
    data = json.loads((ROOT / "pi5/bench.json").read_text())
    for label, key, precision in (
        ("Launch through GET /", "start_ms", 6),
        ("Daemon CPU", "cpu_ready_ms", 2),
        ("Ready RSS", "rss_ready_kib", 0),
        ("Authenticated RSS", "rss_auth_kib", 0),
    ):
        pair = stats([run[key] for run in data["runs"]], 8)
        row(label, 8, *(f"{x:.{precision}f}" for x in pair))
    row("Warm GET", 100, *(f"{x:.6f}" for x in stats(data["read_ms"], 100)))


def pi3b():
    data = json.loads((ROOT / "pi3b/bench.json").read_text())
    smoke = json.loads((ROOT / "pi3b/smoke.json").read_text())
    for record in (data, smoke):
        check(record["before"][0] == record["after"][0] == "throttled=0x0",
              "Pi 3B power flags not clear")
    check(len(smoke["runs"]) == 1 and len(smoke["assets"]) == 6
          and "/assets/js/home.QQJhOeib.js" in smoke["assets"],
          "Pi 3B asset smoke missing")
    for label, key, precision in (
        ("Pi 3B launch through GET /", "start_ms", 6),
        ("Pi 3B daemon CPU", "cpu_ready_ms", 2),
        ("Pi 3B ready RSS", "rss_ready_kib", 0),
        ("Pi 3B authenticated RSS", "rss_auth_kib", 0),
    ):
        pair = stats([run[key] for run in data["runs"]], 8)
        row(label, 8, *(f"{x:.{precision}f}" for x in pair))
    row("Pi 3B warm GET", 100, *(f"{x:.6f}" for x in stats(data["read_ms"], 100)))


def pi3():
    for label, folder in (("Buster,", "linux-pi3a"), ("Trixie,", "linux-pi3a-trixie")):
        directory = ROOT.parent / "3319" / folder / "rounds"
        values = []
        for metric in ("coldLoad", "aggregate"):
            for variant in ("baseline", "candidate"):
                samples = []
                for i in range(1, 6):
                    record = json.loads((directory / f"{variant}-{i}.json").read_text())
                    check(record["valid"] and record["variant"] == variant and
                          record["round"] == i, f"{folder} {variant} {i}")
                    samples.append(record[metric]["durationMs"])
                values.append(" / ".join(f"{x:.2f}" for x in stats(samples, 5)))
        row("[" + label, *values)


if __name__ == "__main__":
    pi3()
    pi4()
    pi5()
    pi3b()
    print("Verified 20 browser rounds, 64 launches and 800 dashboard reads.")
