# Raspberry Pi performance

The [22 December 2026 report](results/2026-12-22/README.md) covers Pi 4 and Pi 5 controller timings, both Pi 3 A+ browser studies and Zero W compatibility. The controller measurements use separate procedures from the browser harness below.

## Native Raspberry Pi frontend benchmark

This harness compares the `6.0` UI with one immutable candidate commit on a representative Raspberry Pi serving both builds over the LAN to Chromium on Linux or macOS. Use separate results directories for each browser host.

## Prerequisites

- A Pi Zero 2 W or Pi 3-class target on a stable wired or Wi-Fi LAN, running the candidate reef-pi daemon from a disposable benchmark workspace.
- A Linux or macOS development host with this repository, Node 22 or newer, SSH access to the Pi, and the locked JavaScript dependencies installed.
- Playwright Chromium installed on the browser host (`npx playwright install chromium`), stable device temperatures, and an idle LAN.

Never use `/var/lib/reef-pi`, a production database, production credentials, or live aquarium hardware. The target command rejects production database paths, but the operator remains responsible for using a disconnected disposable controller.

## Prepare and deploy

Resolve the candidate to a full 40-character SHA. Build both immutable refs outside the checkout:

```sh
npm run perf:prepare -- --candidate <full-sha> --work-root /absolute/temporary/perf-artifacts
```

Create an absolute benchmark workspace on the Pi, copy `baseline/` and `candidate/` beneath its `artifacts/` directory, and copy `scripts/performance/` into the same workspace. Install the candidate daemon as `<workspace>/reef-pi`; all variants use that same daemon and `<workspace>/data/benchmark.db`.

Validate each deployed artifact before starting Chrome:

```sh
ssh <pi> sh <workspace>/scripts/performance/target-control.sh validate --workspace <workspace> --variant baseline --binary <workspace>/reef-pi --database <workspace>/data/benchmark.db
ssh <pi> sh <workspace>/scripts/performance/target-control.sh validate --workspace <workspace> --variant candidate --binary <workspace>/reef-pi --database <workspace>/data/benchmark.db
```

## Collect alternating rounds

Set `PI_URL` to the disposable daemon's LAN origin on port 8080, `PI_TARGET` to the SSH user and host, `PI_WORKSPACE` to the absolute benchmark directory on the Pi, and `RESULTS` to a fresh local directory. For an existing SSH control connection, export `REEF_PI_SSH_SOCKET` with its absolute socket path.

Each invocation launches a fresh local Chromium browser. Before timing, the runner authenticates through the API and creates the same fixture for both UIs. The fixture uses file-backed PWM and pH drivers in the disposable daemon directory. The page stays blank until the cache-disabled cold dashboard navigation. The API sign-in and seed are outside the timer. One discarded warm-up sequence precedes ten timed in-app route transitions. The aggregate sums the ten transition times from a second sequence, excluding the waits for outstanding requests to finish. After the second sequence, return to the dashboard and wait for readiness before starting the Pi sampler. The polling dwell records resource requests, failures and long tasks. Keep the dwell duration identical for all rounds. Run the following from the checkout on Linux or macOS.

```sh
for round in 1 2 3 4 5; do
  for variant in baseline candidate; do
    npm run perf:desktop -- --base-url "$PI_URL" --target "$PI_TARGET" \
      --target-workspace "$PI_WORKSPACE" --variant "$variant" --round "$round" \
      --output "$RESULTS/rounds/$variant-$round.json" || exit 1
  done
done
```

Preserve an invalid JSON round for diagnosis, correct the environmental problem, then replace that numbered slot only after moving the invalid file outside the final results tree. Never relabel an invalid, desktop, or non-alternating run.

Record `environment.json` with `native: true`, Pi model/architecture/kernel/memory, browser host model (`clientModel`), operating system (`clientOS`), Chromium version (`chromeVersion`), LAN path, candidate daemon SHA, and the fixed seed ID. Copy the two artifact manifests to `artifacts/baseline.json` and `artifacts/candidate.json`. Optional material-result decisions belong in `dispositions.json`; each entry needs `status` (`fixed`, `accepted`, or `split`), `reason`, and `evidence`.

## Generate the report

```sh
npm run perf:report -- --results <absolute-results-directory>
```

The report command validates immutable SHAs, five alternating valid rounds per variant, consistent device/browser/daemon/seed metadata, identical route sets, matching polling routes and durations, and usable sampler rows. It derives mean/peak normalized CPU and RSS from the raw CSV files, then atomically writes `summary.json` and `report.md`. A material result without a complete disposition prevents final report generation.

Stop the isolated daemon after the last round (or an interrupted run).

```sh
ssh "$PI_TARGET" sh "$PI_WORKSPACE/scripts/performance/target-control.sh" stop \
  --workspace "$PI_WORKSPACE" --variant candidate --binary "$PI_WORKSPACE/reef-pi" \
  --database "$PI_WORKSPACE/data/benchmark.db"
```

When using an SSH control socket, pass `-S "$REEF_PI_SSH_SOCKET"` to manual SSH commands.

## Native controller tests

From a Linux or macOS checkout with the project's Go toolchain, run the controller suites on the Pi in a separate session from timing collection.

```sh
bash scripts/performance/run-native-tests.sh "$PI_TARGET"
```

The command cross-compiles tests for the target's ARMv7 or ARM64 userspace, copies them over SSH, and runs each suite in a temporary directory. It covers storage, controller utilities, DS18B20 parsing, lighting profiles, and telemetry. It uses the same optional SSH control socket as the browser runner. Sensor parsing uses fixtures. No Go installation is needed on the Pi.

## Trixie repeat and compact navigation profile

The [Trixie run](results/3319/linux-pi3a-trixie/README.md) uses SSH forwarding for the browser as well as sampler control. Keep these results separate from direct LAN runs. The original Buster runner loaded the app before timing and sampled the final Configuration route.

To reproduce the forwarded setup, build the daemon from the candidate checkout with `GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -ldflags "-s -w -X main.Version=0405cb58" -o reef-pi ./commands`. Before first activation, initialize a fresh disposable database with the development defaults and loopback address. For example, save this as `seed.go` outside the checkout and run `go run /path/to/seed.go` from the candidate module. Copy the resulting new database into the empty target workspace as `data/benchmark.db`. Never reuse an installed database.

```go
package main

import (
    "os"

    "github.com/reef-pi/reef-pi/controller/settings"
    "github.com/reef-pi/reef-pi/controller/storage"
)

func check(err error) {
    if err != nil { panic(err) }
}

func main() {
    const path = "benchmark.db"
    f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
    check(err)
    check(f.Close())
    db, err := storage.NewStore(path)
    check(err)
    defer db.Close()
    s := settings.DefaultSettings
    s.Address = "127.0.0.1:18319"
    c := &s.Capabilities
    c.DevMode, c.Dashboard, c.Equipment, c.Timers = true, true, true, true
    c.Lighting, c.Temperature, c.ATO, c.Macro = true, true, true, true
    c.Doser, c.Ph, c.Camera, c.Journal = true, true, true, true
    check(db.CreateBucket(storage.ReefPiBucket))
    check(db.Update(storage.ReefPiBucket, "settings", s))
}
```

Forward with `ssh -N -L 127.0.0.1:18319:127.0.0.1:18319 "$PI_TARGET"` in another terminal. Set `PI_URL=http://127.0.0.1:18319` and add `--polling-seconds 60` to each desktop invocation above. Check the listener on the Pi with `ss -lntp`. Only the disposable daemon should be listening on that loopback port.

For supplemental profiles, keep the seeded database. Use the target control command above with `activate` in place of `validate`, wait for HTTP readiness, then run `node front-end/scripts/performance/profile-navigation.mjs` once per build and repetition. Save stdout separately from the main rounds. Stop the daemon between builds. Use a separate candidate artifact directory for the CSS fix. Restore the original candidate directory before any further paired runs. Stop the daemon and close the tunnel when done.
