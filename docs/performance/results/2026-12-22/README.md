# Raspberry Pi performance record · 22 December 2026

The Pi 5 CI build served a warm dashboard read in **0.211 ms at the median** over loopback. On the Pi 4, the same historical executable across four operating systems recorded its lowest median startup and dashboard times on Trixie. The Pi 3 A+ browser studies found faster initial display and slower warm navigation with both newer UIs.

**Do not derive a hardware speedup from these results.** The Pi 4 startup clock includes authentication and a dashboard read. The Pi 5 clock stops at the HTML response. Builds, database seeds, architectures and HTTP connection reuse also differ. Neither startup measurement includes booting Linux or rendering a page.

## Pi 5 · controller on SD storage

[Raw observations in run order](pi5/bench.json) · [CI workflow](https://github.com/reef-pi/reef-pi/actions/runs/51167161436) · [Source](https://github.com/reef-pi/reef-pi/commit/bf29ef60cdd24462de6be33290be7db6c5969e60)

Pi 5 Model B Rev 1.0, Debian 13 Trixie, arm64 userspace, aarch64 kernel `6.18.65+rpt-rpi-2712`. The unmodified package reported `7.0-rc1-5-gbf29ef60`. This is a CI snapshot, distinct from the historical Pi 4 build and the locally packaged Zero W build.

| Measure | Samples | Median | p95 |
| --- | ---: | ---: | ---: |
| Launch through GET / (ms) | 8 | 1374.448786 | 1467.200299 |
| Daemon CPU at readiness (ms) | 8 | 1297.84 | 1306.04 |
| Ready RSS (KiB) | 8 | 19128 | 19456 |
| Authenticated RSS (KiB) | 8 | 19256 | 19744 |
| Warm GET /api/dashboard (ms) | 100 | 0.210587 | 0.255097 |

The 100 reads took 22.83 ms in total including response checks. Estimated daemon CPU was 17.48 ms and final resident memory was 20,736 KiB. Temperature rose from 58.2 to 64.2 °C. Firmware throttling flags were clear at both checks. Two snapshots cannot establish sustained thermal behavior.

### Repeat the Pi 5 measurement

1. Extract the [arm64 artifact](https://github.com/reef-pi/reef-pi/actions/runs/51167161436/artifacts/17594195288) into disposable SD-backed storage. Verify the hashes below. Serve the packaged UI from the daemon's working directory. Leave the installed service and its database alone.
2. Use the pinned source's `settings.DefaultSettings` with a synthetic name, loopback address and interface, and only `DevMode`, `Dashboard` and `Configuration` enabled. Use `storage.NewStore` to create the controller bucket and write just the settings entry. Copy this seed before each of eight launches. First-run credential setup runs inside the timed interval.
3. Start a Python monotonic timer immediately before spawning the daemon. Use `http.client.HTTPConnection` on loopback, retry refused connections after 2 ms and stop after reading the complete successful root response. Verify the page references `home.BzNdS0uj.js`. Sample VmRSS and sum live thread schedstat runtimes. This CPU estimate can miss threads that have exited.
4. Sign in to the disposable fixture, retain the session cookie, verify the name and version through `/api/info`, then fetch the one-column dashboard and sample RSS again. On launch eight, time 100 sequential reads over the same keep-alive connection. Stop each timer after reading the body, then compare decoded JSON with the first dashboard. Sample CPU and RSS around the batch. Terminate each process cleanly. No reboot or page-cache flush between launches.

**Separate checks.** All six referenced assets returned HTTP 200. Eight native tests passed across storage, controller and daemon with Linux arm64 test binaries cross-compiled using Go 1.26.3 and CGO disabled. Mac Chromium over SSH verified login, dashboard, name save, reload, title, sidebar and phone drawer. The signed-out identity request returned 401. Both `/api/meta` and `/api/health_stats` returned 404 in the health-disabled fixture. These checks establish neither browser latency nor health telemetry, hardware control or performance under aquarium load.

## Pi 3 B · controller on SD storage

[Raw observations in run order](pi3b/bench.json) · [Asset smoke check](pi3b/smoke.json) · [CI workflow](https://github.com/reef-pi/reef-pi/actions/runs/51224529827) · [Source](https://github.com/reef-pi/reef-pi/commit/255585054d9a6343cd681d4a6592f47aab8acbaa)

Pi 3 Model B Rev 1.2, Debian 13 Trixie, arm64 userspace, aarch64 kernel `6.18.65+rpt-rpi-v8`. Extracted unchanged arm64 package `7.0-rc1-6-g25558505`. Same synthetic loopback protocol as the Pi 5 above, with a separate settings-only development-mode seed (generated from the previous benchmark's source checkout), current UI bundle `home.QQJhOeib.js`, and bounded 30-second HTTP and readiness cutoffs. The first preliminary run hit a missing working-directory UI; the next hit a 5-second login timeout. Neither contributed measurements. Serving the extracted UI and increasing the cutoffs resolved these setup issues. All six referenced assets returned HTTP 200; the smoke run also verified authenticated name, version and dashboard.

| Measure | Samples | Median | p95 |
| --- | ---: | ---: | ---: |
| Pi 3B launch through GET / (ms) | 8 | 6780.573179 | 6960.919223 |
| Pi 3B daemon CPU at readiness (ms) | 8 | 6747.01 | 6764.73 |
| Pi 3B ready RSS (KiB) | 8 | 18056 | 18336 |
| Pi 3B authenticated RSS (KiB) | 8 | 18206 | 18504 |
| Pi 3B warm GET /api/dashboard (ms) | 100 | 2.177862 | 2.372494 |

100 reads took 231.86 ms inclusive of response checks, estimated daemon CPU 167.55 ms, final RSS 19,352 KiB. The prior undervoltage incident was excluded; after a fresh boot, firmware flags were clear before and after the accepted runs (0x0), with temperature 39.2 to 41.9 °C. Boot identity did not change. The installed reef-pi service remained active alongside the disposable daemon, unlike the Pi 5 run. These are different builds and background-load conditions, not a controlled hardware speedup, browser-rendering benchmark or physical I/O validation.

Additional provenance: arm64 Debian package SHA-256 `48d0d326f2d5e8a5078505082326a33c50af7a50156746370141668f23b9b601`; binary SHA-256 `a3eff56a7e73df77594465955e678e73eb9719cab7af45469e55279625124471`; Python harness SHA-256 `2f95a19221865685ca4848ddfeb9d95ff1a8167dff7ed48a0ddc315dfa7116c1`; seed generator SHA-256 `32ab36d292800477bb6d97a2870953e311c1a79903ab5bf8a1f455be14d5a3d3`.

## Pi 4 · in-place OS upgrades

The Pi 4 ran one static ARMhf executable throughout Buster → Bullseye → Bookworm → Trixie. Each row links to eight launches and 100 warm reads. Times are **median / p95 in ms**. RSS brackets the warm batch on the eighth process. CPU is daemon time for that batch.

| Raw samples | Kernel | Startup | Dashboard | RSS KiB before → after | CPU ms |
| --- | --- | ---: | ---: | ---: | ---: |
| [Buster](pi4/buster-baseline.json) | 5.4.51-v7l+ | 5460.989 / 5490.004 | 2.653 / 3.629 | 15812 → 16300 | 120 |
| [Bullseye](pi4/bullseye-baseline.json) | 5.10.103-v7l+ | 5545.112 / 7462.119 | 2.671 / 3.072 | 15216 → 15496 | 150 |
| [Bookworm](pi4/bookworm-baseline.json) | 6.12.119+rpt-rpi-v8 | 5141.334 / 5520.419 | 2.464 / 2.773 | 16868 → 17300 | 140 |
| [Trixie](pi4/trixie-baseline.json) | 6.18.65+rpt-rpi-v8 | 5091.311 / 5253.226 | 2.457 / 2.532 | 16896 → 17680 | 140 |
| [Buster RAM](pi4/buster-ram-baseline.json) | 5.4.51-v7l+ | 5299.293 / 5313.373 | 2.595 / 2.922 | 15472 → 15968 | 120 |
| [Trixie RAM](pi4/trixie-ram-baseline.json) | 6.18.65+rpt-rpi-v8 | 4869.765 / 4903.082 | 2.439 / 2.506 | 16916 → 17388 | 150 |

On card-backed ext4, Buster to Trixie median startup fell 370 ms and warm p95 fell 1.097 ms. Final RSS increased 1,380 KiB. The direction persisted with the executable and scratch files in RAM. Kernel architecture moved from armv7l to aarch64 at Bookworm while userspace stayed 32-bit. Buster predates its point upgrade. The comparison measures the whole stack and cannot isolate userspace, kernel or storage effects. Spot checks reported clear throttle flags, with no continuous thermal trace.

### Repeat the Pi 4 measurement

1. Verify the executable digest below. Use a network-isolated development fixture, a new working directory on the selected medium and a fresh empty database for each launch. Make requests over loopback. Keep UI files absent to match the observed root 404.
2. Start Python's monotonic timer before spawning the daemon. Retry sign-in followed by an authenticated dashboard GET with 20 ms sleeps on request failures. Stop after successfully decoding the dashboard JSON. Terminate each process after measurement.
3. On launch eight, probe the root, warm up with ten dashboard reads, then time 100 sequential authenticated GETs through Python urllib with a cookie jar and separate connections. Include the full response body. Read VmRSS and process user plus system ticks before and after the batch, converting ticks to ms with the system clock rate. No UI assets were timed.

## Pi 3 A+ · Chromium over Wi-Fi

Each [frontend study](../../README.md) used Linux Chromium 159, five alternating pairs and a common daemon within each pair. Values are **median / p95 in ms** from the existing #3319 reports. Read each row horizontally. Browser setup, network transport, candidates and polling procedures changed between studies.

| Study | Candidate | 6.0 cold dashboard | Candidate cold dashboard | 6.0 ten transitions | Candidate ten transitions |
| --- | --- | ---: | ---: | ---: | ---: |
| [Buster, direct LAN](../3319/linux-pi3a/report.md) | `3213b55b` | 1214.60 / 1301.78 | 281.98 / 323.40 | 357.14 / 368.24 | 596.65 / 622.05 |
| [Trixie, SSH forward](../3319/linux-pi3a-trixie/report.md) | `0405cb58` | 1291.11 / 1874.74 | 377.07 / 391.26 | 346.84 / 378.39 | 491.74 / 522.89 |

The dashboard timer ends at visible readiness anchors. It excludes login and may finish before charts settle. See the [Trixie analysis](../3319/linux-pi3a-trixie/README.md) for the cold-load correction, dashboard polling, CPU, memory and compact drawer measurements. Neither study tested the December 22 Pi 5 package.

## Zero W · compatibility only

Zero W Rev 1.1, Raspbian 13 Trixie, armv6l with armhf userspace. The local `7.0~rc2+git.bf29ef60` Pi Zero package from the same source revision as the Pi 5 passed an authenticated name save and settings and info readback, plus HTML and five asset checks. Browser forwarding was unavailable. The voltage alarm was clear, but full firmware flags were unavailable. No timing distribution or browser result was recorded.

## Provenance and verification

The Pi 4 package reported `6.0+git4180.ge4bff843+fix1.g30ff78f5`. Its version points to [30ff78f5](https://github.com/reef-pi/reef-pi/commit/30ff78f526f4fdb2e48651a981c0d62abac749fe). Use the executable hash for identity because the original package digest was unavailable. The Pi 5 executable embeds the clean revision `bf29ef60cdd24462de6be33290be7db6c5969e60` and Go 1.26.2. The original measurement scripts are identified below for provenance. The procedures above describe their behavior without publishing local setup files.

| Input | SHA-256 |
| --- | --- |
| Zero W local Debian package | `160db63b3b8a66ae3f09b59c136dc44d38641bac23ee0fa82430ec95faeffcf6` |
| Pi 4 executable | `e762499a57ab598856afa710869ee2b952499b4c425a392350fbb46bde135782` |
| Pi 4 Python harness | `4ae48debd4dd8b2214432c404c6500adc1cda10eca01dd672d5b3c0184e60865` |
| Pi 5 CI ZIP 17594195288 | `e1c783e779b964bafd877c65d15c9a9ab5690f2f1df2e1492fd4dcfd5f1e400c` |
| Pi 5 arm64 Debian package | `d13c1484fa22f8d192683aeccf9085178713d73f560b9233b9ed774d06a7c986` |
| Pi 5 executable | `858f6ce991800afb91d8f881598280923c24afdec295fc532d184ec2512ec76d` |
| Pi 5 Python harness | `902e81880b5b09b63444aef1fda1470dc24c1f5a9aa4505f988cc5f9ed814c12` |
| Pi 5 Go seed generator | `fbc0f6f20efb84260baa4e8604db402764f8ff572f31cfb32c5573a25aead31b` |

Run [the offline check](verify.py) with `python3 docs/performance/results/2026-12-22/verify.py` from the repository root. Median averages the two middle samples for even counts. Nearest-rank p95 selects sorted position ⌈0.95 × n⌉ starting at one, so it is the maximum for eight starts or five rounds. The Pi 4 harness sorted and rounded individual times to 0.001 ms after calculating statistics. Its published medians can differ from a recomputation by 0.0005 ms. Pi 5 retains the recorded precision.
