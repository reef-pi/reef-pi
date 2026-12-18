# Pi 3 A+ performance after the redesign

**Decision.** Keep the smaller startup bundle and self-hosted font subsets. Remove the drawer slide that moves links under the user's pointer. Two regressions remain measurable on desktop, warm navigation and development-mode dashboard CPU.

## Paired benchmark

[Generated report](report.md) · [Machine-readable summary](summary.json) · [Run instructions](../../../README.md) · [Environment](environment.json)

Both UIs ran against the same disposable ARM64 daemon, database and file-backed seed on the Pi. Linux Chromium 159 reached the Pi over Wi-Fi using an SSH forward. The database was preconfigured for loopback to avoid exposing the development account. The Pi sampler measures only the reef-pi process. Transport time includes the tunnel and the browser runs on the workstation. These values are comparable within the run. They cannot be subtracted from the older Buster/direct-LAN study.

Five alternating pairs, release first, from immutable Git archives. Node 22.13.1, Go 1.26.0, Playwright 1.65.1. Each UI used its own lockfile and build command recorded in [baseline](artifacts/baseline.json) and [candidate](artifacts/candidate.json). The sizes are local build inventories, not release package sizes. Gzip is a computed size, not a claim about HTTP compression.

| Metric | 6.0 | 0405cb58 | Change |
| --- | ---: | ---: | ---: |
| Raw JS, CSS and fonts | 14,423,553 B | 2,040,298 B | −85.9% |
| Gzipped inventory | 3,970,791 B | 585,069 B | −85.3% |
| Cold dashboard | 1,291 ms | 377 ms | −70.8% |
| Ten warm transitions | 347 ms | 492 ms | +41.8% |
| Mean normalized CPU | 0.0867% | 0.1324% | +0.0457 percentage points |
| Peak normalized CPU | 1.19% | 1.44% | +0.25 percentage points |
| Mean RSS | 21,553 KiB | 21,850 KiB | +1.38% |

Timings, CPU and memory are medians across rounds. Cold starts after API authentication and ends at visible readiness anchors. It excludes login and does not wait for all chart data or the last paint. A fresh page no longer opens the application before this timer. Sequence time sums a second traversal without network-idle waits. No individual median route increase reached 50 ms. Configuration and ATO added about 32 and 31 ms each. The first step for desktop is to profile shell and route commits on those transitions, then isolate static shell elements from route state and repeat the ten-route measurement. The mobile CSS change does not address this aggregate.

Every 60-second sample returned to Dashboard after Configuration. No recorded request failed. The release recorded 37 resources per dwell, the candidate 53–61. Equipment GETs increased from 6 to 16–18. The development-only temperature tile requests a refresh every five seconds alongside the ten-second saved equipment panel. Share those requests under one timer when both are mounted, retaining the panel timer whenever the tile is absent. Verify freshness and repeat with normal production polling before attributing the entire CPU delta to duplicate work. Neither median reached 0.15% of total CPU capacity. RSS stayed below the materiality threshold.

Four variable font subsets cost 82,584 raw bytes compared with no bundled fonts in 6.0. Each candidate cold trace requested only the 24,436-byte Manrope Latin subset. Retain Unicode ranges and avoid preloading unused subsets. [All material decisions](dispositions.json).

## What changed on the compact layout

[Navigation profiles](profiles/) compare 6.0, pinned main (`0405cb58`) and the [stationary drawer build](profiles/fixed-manifest.json) (`58c33bd7`). Only the drawer keyframes changed in shipped code. Five repetitions ran release → pinned → fixed on odd rounds and in reverse on even rounds. Each build used the same saved fixture and daemon binary. Each invocation measured 1280 × 720 and then 390 × 844 CSS pixels in fresh desktop Chromium contexts. These are layout measurements. A physical phone was not measured.

| Median in ms | 6.0 | Pinned | Fixed |
|---|---:|---:|---:|
| 390, first visible seeded temperature label | 1,245 | 380 | 367 |
| 390, ten navigation actions | 708 | 2,830 | 833 |
| 390, click call for a menu link | 33 | 365 | 31 |
| 390, sum of ten click-to-frame intervals | 168 | 309 | 310 |
| 1280, ten navigation actions | 514 | 642 | 637 |
| 1280, sum of ten click-to-frame intervals | 173 | 314 | 315 |

[The profile](../../../../../front-end/scripts/performance/profile-navigation.mjs) traverses Equipment through Configuration and back to Dashboard. It times the whole action including opening a menu when needed, the Playwright link click alone and the capture-phase click event to the first animation-frame callback seeing the destination path and text. The last measure is a readiness proxy, not a paint timestamp. Sum each sequence before computing medians. For the menu row, pool only individual clicks requiring a menu. The two shells expose different numbers of direct links. The profile includes instrumentation and uses a stronger dashboard anchor, so its times are separate from the paired report.

Six compact candidate routes required the drawer. Its 220 ms slide moved links by 24 CSS pixels, delaying Playwright's stable-target check. Freezing the first frame reproduced the shift in Chromium, Firefox and WebKit. Keeping the fade while dropping translation reduced the measured ten-action time by 70.6%. Click-to-frame time barely moved. The roughly two seconds saved across ten automated actions should not be interpreted as a human speedup. Desktop rendering remains a separate follow-up.

All 10 primary rounds and 588 sampler rows passed identity checks. The supplemental profiles contain 300 transitions. Power flags were clear before and after. The original controller process remained unchanged with zero restarts. The disposable daemon, workspace and tunnel were removed.
