# Historical Python prototype · December 23

Tested reef-pi `71715a40c7432cc8c043633f5df0c52eb4b67a53`, package `7.0-rc1-10-g71715a40`, Trixie. See [stage CSV](prototype-results.csv). Each row below is the largest baseline stage. Latencies are nearest-rank milliseconds for a mix of authenticated configuration reads on loopback.

| Board | Mode | Equipment / timers / macros | Reads | Reads/s | p50 / p95 / p99 | CPU % of one core | Peak sampled RSS KiB |
|---|---|---|---:|---:|---|---:|---:|
| Pi 5 arm64 | Installed | 32 / 64 / 16 | 900 | 56.23 | 0.97 / 2.35 / 3.54 | 7.56 | 25584 |
| Pi 4 armhf v7 | Temporary | 32 / 64 / 16 | 859 | 54.01 | 3.27 / 9.61 / 13.43 | 22.19 | 20624 |
| Pi 3 B arm64 | Temporary | 32 / 64 / 16 | 860 | 51.60 | 5.93 / 14.69 / 20.26 | 38.05 | 22488 |
| Pi 3 A+ arm64 | Temporary | 32 / 64 / 16 | 832 | 52.00 | 5.39 / 13.96 / 17.62 | 35.46 | 21904 |
| Zero W armhf v6 | Temporary | 8 / 16 / 4 | 248 | 21.52 | 19.73 / 42.85 / 52.59 | 29.59 | 19636 |

Four readers at 70 ms per client, stages 8/16/32, seed 17, one burst cycle per stage. Zero W used two readers and 4/8 after its owner-confirmed supply swap. No failure threshold was reached. The lower Zero profile is a chosen bound. Temporary instances used extracted matching packages with a separate development database on temporary storage. Installed credentials were available to the launcher only for Pi 5. Storage, existing activity and hardware differ, so this is not a controlled speed ranking.

## Higher-rate installed run

On Pi 5, The historical peak profile used eight clients with 5 ms pauses and staggered pulses. The final CSV row for that board includes 22,694 successful GETs at 1,251.07/s, p50/p95/p99 of 1.03/2.74/3.81 ms, 97.71% of one core, 26,784 KiB peak sampled RSS and 65.55 °C maximum sampled temperature. All 64 timer starts and 16 overlapping macro ON/OFF pairs were observed. Sampled timer onset drift p50/p95/p99 was 99.9/141.3/143.9 ms including observer latency.

Chrome showed all 32 tagged switches in the saved equipment panel, 64 disabled timer entries and 16 macros. A fresh authenticated inventory independently confirmed these counts and OFF states. The temperature and ATO panels were preserved. No browser rendering speed or electrical current was measured.

## Boundaries

- 15 stages including the higher-rate run, 32,057 timed reads with zero HTTP errors, 536 expected timer starts with no missed or extra sampled starts and 134 successful macro calls. File polling can miss short transitions and cannot count identical repeated writes. Initial runs ended observation too early to certify every final macro edge. The higher-rate run used an extended observation window. Empty CSV cells indicate unavailable measurements.
- Each completed stage verified disabled timers and OFF by API and independent files. Stop-only recovery was tested on the installed graph. Only Pi 5 retains the bulk configuration. The other four temporary daemons and stores were removed. All installed service PIDs stayed unchanged and restart counters were zero.
- Clear power flags on Pi 5, Pi 4 and Pi 3 B. Only voltage alarms were available on the other two boards and stayed clear. No inline meter. Process write-byte counters were unavailable on Pi 5 and zero on temporary storage. Neither is a measurement of SD wear.
- No physical actuators, sensor calibration, live pH verification, forced power failure, macro cancellation, browser saturation, sustained endurance or physical GPIO limit test. Track remaining work under #3452, including per-board session provisioning, fault injection and a metered sustained ramp.

These are earlier prototype results, not measurements from the Go launcher. The prototype implementation and its profiles have been retired. An additional [fixed-rate prototype trial](prototype-fixed.csv) used fresh HTTP connections and expired arrivals after one inter-arrival period. At 1,000 offered reads/s on the installed Pi 5, 13 and 21 of 5,000 slots were dropped. At 1,600/s, 524 and 561 of 8,000 were dropped. All dispatched reads succeeded. These are generator-inclusive results. The Go traffic model uses connection reuse and a different lateness policy, so these trials cannot establish a performance change in reef-pi.
