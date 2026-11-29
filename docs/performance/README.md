# Native Raspberry Pi frontend benchmark

This harness compares the `6.0` UI with one immutable candidate commit on a representative Raspberry Pi and a physical Android phone. Desktop or emulated runs are useful only for local validation and must never be committed or described as issue evidence.

## Prerequisites

- A Pi Zero 2 W or Pi 3-class target on a stable wired or Wi-Fi LAN, running the candidate reef-pi daemon from a disposable benchmark workspace.
- A physical Android phone with current Chrome, USB debugging, and Chrome remote debugging enabled.
- A development host with this repository, Node 22 or newer, `adb`, SSH access to the Pi, and the locked JavaScript dependencies installed.
- A fully charged or externally powered phone, stable room/device temperature, and no unrelated workloads on the phone, Pi, or LAN.

Never use `/var/lib/reef-pi`, a production database, production credentials, or live aquarium hardware. The target command rejects production database paths, but the operator remains responsible for using a disconnected disposable controller.

## Prepare and deploy

Resolve the candidate to a full 40-character SHA. Build both immutable refs outside the checkout:

```sh
npm run perf:prepare -- --candidate <full-sha> --work-root /absolute/temporary/perf-artifacts
```

Create an absolute benchmark workspace on the Pi, copy `baseline/` and `candidate/` beneath its `artifacts/` directory, and copy `scripts/performance/` into the same workspace. Install the candidate daemon as `<workspace>/reef-pi`; all variants use that same daemon and `<workspace>/data/benchmark.db`.

Validate each deployed artifact before starting Chrome:

```sh
ssh <pi> -- <workspace>/scripts/performance/target-control.sh validate --workspace <workspace> --variant baseline --binary <workspace>/reef-pi --database <workspace>/data/benchmark.db
ssh <pi> -- <workspace>/scripts/performance/target-control.sh validate --workspace <workspace> --variant candidate --binary <workspace>/reef-pi --database <workspace>/data/benchmark.db
```

## Connect the phone

Connect USB, approve the debugging prompt, confirm the device with `adb devices`, open Chrome on the phone, and forward its remote-debugging endpoint:

```sh
adb forward tcp:9222 localabstract:chrome_devtools_remote
```

The phone itself must load `http://<pi-lan-address>:8080`. Do not proxy page traffic through localhost; the runner rejects an origin mismatch. SSH and the forwarded CDP port are control-plane connections only.

## Collect alternating rounds

Keep the phone powered and thermally stable. Run exactly this order: `baseline 1`, `candidate 1`, `baseline 2`, `candidate 2`, through round 5. Each command performs one discarded warm-up sequence before measured routes and samples the Pi only during the fixed polling dwell.

```sh
npm run perf:phone -- --cdp-url http://127.0.0.1:9222 --base-url http://<pi>:8080 --variant baseline --round 1 --output <results>/rounds/baseline-1.json --target <ssh-alias> --target-workspace <absolute-pi-workspace>
```

Change `--variant`, `--round`, and `--output` for each slot. Preserve an invalid JSON round for diagnosis, correct the environmental problem, then replace that numbered slot only after moving the invalid file outside the final results tree. Never relabel an invalid, desktop, or non-alternating run.

Record `environment.json` with `native: true`, Pi model/architecture/kernel/memory, phone model, Android/Chrome versions, LAN path, candidate daemon SHA, and the fixed seed ID. Copy the two artifact manifests to `artifacts/baseline.json` and `artifacts/candidate.json`. Optional material-result decisions belong in `dispositions.json`; each entry needs `status` (`fixed`, `accepted`, or `split`), `reason`, and `evidence`.

## Generate the report

```sh
npm run perf:report -- --results <absolute-results-directory>
```

The report command validates immutable SHAs, five alternating valid rounds per variant, consistent device/browser/daemon/seed metadata, identical route sets, and usable sampler rows. It derives mean/peak normalized CPU and RSS from the raw CSV files, then atomically writes `summary.json` and `report.md`. A material result without a complete disposition prevents final report generation.
