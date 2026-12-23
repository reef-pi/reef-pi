"""Convert a single board's stage receipts to CSV. Optionally join a synchronized meter."""
import argparse
import csv
import json
import math
from pathlib import Path
import sys


def peak_current(samples, start, end):
    data = [s["amps"] for s in samples if start <= s["ts"] <= end]
    if any(not math.isfinite(v) or v < 0 for v in data):
        raise ValueError("invalid meter sample")
    return max(data, default=None)


def summarize(stage, meter):
    samples = stage["samples"]
    first, last = samples[0], samples[-1]
    measured = peak_current(meter, first["ts"], last["ts"])
    summary = stage["summary"]
    ms = summary["ms"] or [None]*3
    written = None if first["written"] is None else last["written"]-first["written"]
    return [stage["stage"], stage["timers"], stage["macros"], summary["n"], summary["rps"],
            *ms, len(stage["errors"]), summary["missed"], summary["extra"],
            summary["cpu"], summary["rss"], max((s["temp"] for s in samples
                                                 if s["temp"] is not None), default=None),
            written, measured, summary["off"], summary.get("macro_edges_ok")]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("--meter", type=Path)
    args = parser.parse_args()
    meter = [json.loads(line) for line in args.meter.read_text().splitlines()] if args.meter else []
    writer = csv.writer(sys.stdout)
    writer.writerow("board equipment timers macros reads rps p50_ms p95_ms p99_ms errors missed "
                    "extra cpu_pct rss_kib peak_c write_bytes peak_amps off macro_edges_ok".split())
    board = 0
    failed = False
    with args.receipt.open() as source:
        for line in source:
            row = json.loads(line)
            if "board" in row:
                board = row["board"]
                if board and args.meter:
                    raise ValueError("supply one board per meter trace")
            if "failed" in row:
                failed = True
            if "summary" in row:
                writer.writerow([board] + summarize(row, meter))
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
