# Native Go fleet results · December 23

Reef-pi `71715a40c7432cc8c043633f5df0c52eb4b67a53`, Debian build `7.0-rc1-10-g71715a40`, Raspberry Pi OS Trixie. [Machine-readable stages](go-results.csv). [Earlier Python results](PROTOTYPE.md) are historical and excluded from these totals.

All five Go runs used native temporary instances extracted from the matching package, on loopback with disposable development stores. The installed processes remained active. No HTTP session from a browser was used. Production-style storage, physical sensor response, sustained saturation and electrical load remain untested.

| CSV board | Model / target | Equipment / timers / macros | Offered per second | Completed / scheduled | Offered p50 / p95 / p99 ms |
|---|---|---|---:|---:|---|
| 0 | Pi 5 arm64 | 32 / 64 / 16 | 2400 | 12000 / 12000 | 1.26 / 2.66 / 3.50 |
| 1 | Pi 4 armv7 | 8 / 16 / 4 | 20 | 80 / 80 | 3.27 / 5.22 / 5.80 |
| 2 | Pi 3 B arm64 | 8 / 16 / 4 | 20 | 80 / 80 | 3.04 / 4.33 / 4.63 |
| 3 | Pi 3 A+ arm64 | 8 / 16 / 4 | 20 | 80 / 80 | 2.91 / 4.17 / 6.69 |
| 4 | Zero W armv6 first | 8 / 16 / 4 | 20 | 78 / 80 | 18.54 / 29.63 / 32.85 |
| 5 | Zero W armv6 repeat | 8 / 16 / 4 | 20 | 79 / 80 | 18.79 / 31.64 / 40.25 |

Pi 5 used fixed.json. Two five-second stages at the 2,400/s cap completed 11,996 and 12,000 reads respectively. The first saw four pre-dispatch drops and p99 3.639 ms. A second run replaced the first raw log, so the CSV includes only the complete second ramp. No stage exceeded the 2% loss or 50 ms p95 threshold. At the last stage the daemon consumed 187% of one core, peak sampled RSS was 23,008 KiB and peak sampled temperature was 71.6 °C. This is a tested lower bound for this short, keep-alive, same-host workload.

Other boards used modest.json with four in flight for four seconds. Zero W crossed the 2% drop threshold on the first attempt. With additional drop diagnostics it completed 40/40 at 10/s, then shed one late slot at 20/s and passed. All dispatched reads returned expected responses. Two drops versus one changes the outcome at this sample size. This is not a repeatable hardware limit.

All controllers recovered at idle. Native workers verified the tagged files OFF at exit. Service identities were unchanged, restart counters zero and temporary listeners removed. Pi 5, Pi 4 and Pi 3 B reported clear throttle flags. The remaining two provided clear current voltage alarms only. No independent meter was attached.

On Linux amd64 the packaged Go exercise check observed four timer starts, one concurrent-capable macro invocation and two independently verified OFF outputs. The Pi runs measured reads against populated inventories, not concurrent physical actions. Nine Go tests including a held HTTP endpoint passed under the race detector. The counters for late, busy and cancelled arrivals were added after the first Zero run.

## Remaining work under #3452

The earlier installed Pi 5 inventory remains visible with 32 tagged outputs verified OFF. Other installed controllers still require local sign-in and provision. Their temporary records were removed. Verify the interactive launcher with the owner, then run the same read profile across matched installed inventories. Longer trials, high-frequency edge capture, interrupted cleanup, cancellation and independent current measurements remain separate checks.
