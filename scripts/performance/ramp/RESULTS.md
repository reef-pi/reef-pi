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

## Composite follow-up · December 23

The installed controllers still ran the same package. Pinned SSH checks verified board identity, package, active service and zero restarts. Signed-in Chrome rendered these tagged inventories. File counts came independently from ordinary virtual state files.

| Installed controller | Equipment | Timers | Macros | Files OFF |
|---|---:|---:|---:|---:|
| Pi 5 | 32 | 64 | 16 | 32 |
| Pi 4 | 16 | 32 | 8 | 16 |
| Pi 3 B | 16 | 32 | 8 | 16 |
| Pi 3 A+ | 16 | 32 | 8 | 16 |
| Zero W | 8 | 16 | 4 | 8 |

Two Pi 5 virtual switches started ON. Both were turned OFF through Equipment and all 32 files checked again. Their initial state has no established cause. These counts supersede the pending provisioning item above. Chrome sessions were used only through the UI. Installed composite measurements require a fresh interactive application login per board.

### Isolated comparison

[Native receipts](composite-results.csv) use board 0 for Linux amd64 and 1 for Zero W. Both ran the extracted package on loopback with eight disposable outputs, 16 timers and four macros. Each phase offered 400 slots at 20/s. The first phase on each machine is a scheduler control without HTTP. The other three phases exercise authenticated local reads. This excludes LAN latency, browser rendering, physical outputs and electrical current. The control includes the resource sampler and normal background activity.

On amd64 all 1,200 HTTP requests completed. The mixed trial sampled 16 timer starts, ran four macros and verified all eight outputs OFF.

On Zero W the generator control dropped eight late slots. Read-only trials passed with 393 and 398 completions (p95 30.084 and 32.221 ms). The mixed trial completed 382, with 18 late drops (4.5%) exceeding the 2% threshold. There were no busy drops, cancellations, wrong responses, HTTP errors or timeouts. The file observer saw 16 timer starts and the expected four macro pulses, then verified eight outputs OFF. The voltage alarm stayed clear at sample points. The same-host generator missed deadlines even without HTTP, so this single mixed failure cannot establish a controller capacity limit. Repeat mixed trials with an independent generator before attributing the difference to reef-pi.

## Installed baseline · December 23

[Sanitized installed stages](installed-results.csv) from runner e92c62c1 and the same installed Trixie package at 71715a40. The owner completed interactive sign-in. Replaying the original Go CSV converter against the private JSONL reproduced the saved CSV byte for byte. The published trial column omits the timestamp prefix. Board and phase identify rows in this single run. This historical schema predates separate window expiry accounting.

All trials used native loopback, 20 slots/s for 20 seconds and four in flight. Control excludes HTTP. The mixed phase targets eight virtual equipment entries per board, with two timer waves and four macros. Inventory reads cover all tagged and pre-existing records. Each completed mixed exercise sampled 16 starts and four macro pulses. An incomplete trial has no comparable throughput. Dashes indicate phases never started.

| CSV board | Control | Read 1 | Read 2 | Mixed | Mixed p95 / p99 ms |
|---|---:|---:|---:|---:|---:|
| 0 · Pi 5 | 400 | 400 | 400 | 400 | 2.88 / 3.62 |
| 1 · Pi 4 | 400 | 400 | 400 | 400 | 7.59 / 8.90 |
| 2 · Pi 3 B | 400 | 400 | 400 | 400 | 9.97 / 11.75 |
| 3 · Pi 3 A+ | 6 (interrupted) | — | — | — | — |
| 4 · Zero W | 380 | 393 | 388 | 386 | 49.57 / 99.57 |

All 4,767 dispatched HTTP reads succeeded out of 4,800 scheduled. All 33 missed HTTP slots were late on Zero W, with zero busy drops. Its control alone missed 20 slots. Read 1 passed, read 2 and mixed exceeded 2% loss. The three larger boards completing all phases sustained this short baseline. Capacity and a repeatable breaking point remain unknown.

Pi 3 A+ stopped 0.2602 s into its no-HTTP control. The old worker started its six-minute deadline before reading the interactive job. A virtual-clock regression simulated 359.74 s of input and authentication delay and reproduced six completed slots and 394 cancellations. The same delay now leaves all 400 slots available. The old receipt lacks prompt timing and cancellation cause, so the historical trigger remains unconfirmed. Exclude this board from HTTP comparisons.

Final API and file receipts accounted for 88 OFF outputs. An independent pinned check found all 88 files OFF, all five services active with unchanged PIDs and zero restarts. Full throttle flags were clear on Pi 5, Pi 4 and Pi 3 B. Only voltage alarms were available on Pi 3 A+ and Zero W, both clear. No installed rerun followed the deadline change.

Next checks under #3452 are a Pi 3 A+ repeat, independent Zero W load generation, configurable rates and durations, and exercising the full virtual graph. Browser rendering, LAN latency and electrical current require separate measurements.

## Five-board short readiness · December 24

All five test boards ran package `7.0-rc1-19-gd85e7c9e` from main `d85e7c9ede0c5e7687c9d536921b6efedcff5497`. These are **isolated software-only** measurements: an extracted, checksum-verified Debian package ran on loopback with a disposable database and virtual file-backed equipment; no installed controller output was switched. The installed controllers remained active with their original PIDs and zero restarts. The isolated listeners were removed at exit. Private receipts are retained by the operator; the [sanitized summary](readiness-2026-12-24.csv) omits addresses, process IDs, and timestamps.

The read phase offered 10 requests/s for four seconds, at most two in flight, with a 2% maximum loss and 150 ms p95 offered latency threshold. The separate exercise used four virtual equipment entries. CPU is sampled percent of one core and RSS is peak sampled KiB from the read phase; offered latency includes generator delay. The table is not a capacity test.

| Board | Completed / scheduled | Offered p95 (ms) | CPU (%) | Peak RSS (MiB) | Interrupted exercise cleanup |
|---|---:|---:|---:|---:|---|
| Pi 5 | 40/40 | 1.40 | 0.25 | 18.9 | OFF verified |
| Pi 4 | 40/40 | 4.59 | 1.75 | 17.3 | OFF verified |
| Pi 3 B | 40/40 | 3.59 | 2.50 | 19.2 | Interruption not observed |
| Pi 3 A+ | 40/40 | 3.34 | 1.75 | 19.6 | OFF verified |
| Zero W | 39/40 | 34.48 | 9.00 | 17.6 | OFF verified |

Across the six completed full exercise runs, the observer sampled 48 timer starts and 12 macro calls. All 20 distinct per-board virtual outputs were verified OFF after cleanup. On Pi 5, Pi 4, Pi 3 A+ and Zero W the generator received SIGTERM after observing HIGH; the cleanup path verified OFF after the five-second observation interval and explicit stop. Pi 3 B completed a second full exercise without triggering the intended interruption window. This checks a bounded fixture cleanup path, not server-side cancellation of an accepted macro or hardware fail-safe timing. A command may complete after its caller stops; a missing response is not proof that it never reached the daemon.

199 of 200 scheduled reads completed. Zero W missed one generator dispatch deadline (2.5%, failing the loss gate); every dispatched request succeeded. No busy drops, HTTP errors, timeouts or wrong responses occurred. The short sample is insufficient to estimate a server ceiling, and the generator itself has a known low-end scheduling limitation. Pi 3 B also reported an unavailable `/dev/i2c-1` during isolated startup; no I²C exercise was performed. The installed reef-pi and Node Exporter targets were all UP at completion. Two actual 1-Wire sources previously showed advancing source timestamps, but scrape reachability alone does not establish producer freshness.

Separate native GPIO readiness checks on the same build observed one unwired BCM17 pulse each on Pi 4 and Pi 3 B (sampled HIGH intervals 993 ms and 976 ms; final LOW, no restart or throttling). They do not qualify the isolated virtual workload as physical stress. Pi 5 pad state and Pi 3 A+/Zero W inspection permissions prevented equivalent physical evidence. Native PWM, I²C write/readback, cancellation with independent physical observation, matched workload ramp and power-meter qualification remain open under #3452. Do not begin the two-hour endurance workload until the short readiness gates pass; no sustained electrical or load limit is established here.
