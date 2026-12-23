# Fleet replay after the dashboard merge

Issue #3452. [Baseline](README.md) at `1cee52f2b13e7a742462ef855572adffe394cd3b` → `71715a40c7432cc8c043633f5df0c52eb4b67a53` including #3453 and #3454. Debian development build `7.0-rc1-10-g71715a40` still sorts above plain 7.0.

## Matched read workload

Each pair shows baseline → merged. Both runs had zero errors in 192 timed native GETs and 48 workstation GETs. All five Trixie boards used the same synthetic store bytes, loopback client, eight routes, 75 ms pauses and three or six rounds. The workstation regenerated the equivalent fixture. Nearest-rank pooled latencies exclude login. RSS is sampled at round boundaries and CPU is a percentage of one core over the paced read window.

| Board | GETs per run | p50 ms | p95 ms | CPU % | RSS KiB | Sign-in ms | Merged uptime window, seconds |
|---|---:|---|---|---|---|---|---|
| Pi 5 arm64 | 24 | 0.76 → 0.71 | 1.35 → 1.06 | 0.55 → 1.10 | 17760 → 19296 | <5000 → 1284 | 44651–44792 |
| Pi 4 armhf v7 | 48 | 2.81 → 2.69 | 4.93 → 3.18 | 2.66 → 2.41 | 17632 → 17568 | <5000 → 2378 | 44576–44716 |
| Pi 3 B arm64 | 48 | 6.44 → 4.38 | 7.40 → 4.96 | 4.86 → 3.14 | 19736 → 20124 | 6569 → 6569 | 44223–44363 |
| Pi 3 A+ arm64 | 48 | 3.95 → 3.95 | 5.01 → 5.13 | 3.41 → 3.42 | 19612 → 19228 | 5643 → 5646 | 9772–9913 |
| Zero W armhf v6 | 24 | 23.95 → 23.66 | 47.82 → 44.28 | 15.59 → 14.97 | 17996 → 17716 | 11827 → 12327 | 9775–9916 |
| Linux amd64 | 48 | 0.58 → 0.62 | 0.87 → 0.90 | 0.83 → 0.55 | 23192 → 23548 | <5000 → 791 | — |

The three slow baseline logins were retries after a five-second timeout. All merged logins succeeded on the first attempt with the longer allowance. A single login and short read windows cannot establish a change in capacity or attribute differences to the UI.

All native executable hashes matched. Installed processes remained stable through isolated testing. Power flags stayed 0x0 on Pi 5, 4 and 3 B. On 3 A+ and Zero W only the current voltage alarm was available and stayed zero. No test listener remained.

Only Pi 4 subsequently received the installed upgrade. The running executable and seven HTTP files matched. The service was active with zero unexpected restarts, config and service unit hashes unchanged, signed-out identity HTTP 401. The other four require owner recovery access. Installed authenticated flows were outside this comparison.

## Grid and automation

Use the [baseline procedure](README.md) with `node scripts/performance/fleet-browser.cjs --seed --verify-grid` on a fresh disposable workstation controller only. Stop and discard it after testing. Chromium 159.0.8154.6 at 1440 × 900 completed all 18 transitions. Click to selected tab plus two frames, six samples each, p50/p95 milliseconds:

| Tab | Baseline | Merged |
|---|---:|---:|
| Equipment | 67/78 | 67/87 |
| Timers | 67/83 | 67/67 |
| Dashboard | 100/100 | 83/83 |

The merged run also visited the blank editor before seeding. One HTTP 404 persisted in browser diagnostics. The baseline identified the optional identity card request. These timings exclude chart readiness and physical phones.

The empty view had no widget text. The configured view showed exactly three rows, six cells and six equipment switches. Both omitted setup and controller strips and exposed Configure, enabled Save and Back. After navigation, Feed Start switched the virtual return pump on after a two-second wait. Cleanup switched it off. A temporary schedule switched the virtual skimmer on and reverted it after two seconds. The original disabled timer and off state were verified.

Temperature, ATO and file-backed pH were synthetic. Independent earlier December 23 read-only 1-Wire observations were 7.187 °C on Pi 5 and 6.750 °C on Zero W. Neither Pi 3 exposed a 28-series sensor. No new sensor conversions, physical pH or ATO validation, bus scans or physical actuator tests.

## Package SHA256

```
ba8435f3ec2fab42a3d530bc6739d8101cae26281abdb649ca9610509f9ede08  pi0.deb
da0fa2be23970f425938efe12544419d97dde73af1b27bcce8c80b25263eae46  pi3.deb
a963546c87b0d28f8789ff7acae3a94eef8eadd56fd88655217ec70766f9ad64  piarm64.deb
c5e375889d9c71c4c97c680b03a9b9757aef52baac096a03909b891b47ee9935  x86.deb
```
