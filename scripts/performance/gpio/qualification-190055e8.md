# Installed hardware qualification for #3452

**Hold endurance testing.** Of three browser Run attempts on the upgraded
Pi 4, two reached the service and produced observed HIGH intervals. The
third remains an unresolved browser-to-controller delivery failure.

## Build and installation

Source `190055e88cc3817f8f53bab2e36683a797be66a9` includes #3458 and #3460.
Development version `7.0-rc1-15-g190055e8` sorts above the installed
`7.0-rc1-10-g71715a40`. Built from git archive with explicit Makefile VERSION,
Go VCS stamping disabled and CGO disabled. Ran ui and api-doc and used
the prebuilt Debian targets with the corresponding binaries. Compared
extracted binaries against build outputs, checked Go target and Debian
metadata and verified the final SHA256 manifest. These are local test builds.

| Target | Debian | SHA256 |
|---|---|---|
| pi (ARMv7) | armhf | `fb35e3b5779efc1cfa06d054c70fdfc6566c4b10766387833ef945b435e9737d` |
| pi-arm64 | arm64 | `487ba98345f98396edba1dc76822e9f797a7508082edd167a954c8418b743e66` |
| pi-zero (ARMv6) | armhf | `65d4883d84220391c509f9ffcaba1585126700e593d0933a9331e27600785075` |
| x86 | amd64 | `27424216ad9b339d0f3698eb5760f62d1ad0e3a18a628e4af2b99a05395304e5` |

All five pinned Trixie boards verified their staged package checksum.
Authenticated preflight found no file drivers. Only Pi 4 had unattended
install privileges. No other installation was attempted.

| Board | Installed outcome | Preflight observations |
|---|---|---|
| Pi 4 armhf | upgraded | 2 equipment OFF, no timers, 1 manual macro |
| Pi 3 B arm64 | staged only | 1 equipment OFF, BCM17 LOW, no timers, 1 manual macro |
| Pi 5 arm64 | staged only | 1 equipment OFF, no timers, physical 1-Wire 11.625 °C |
| Pi 3 A+ arm64 | staged only | no equipment or timers, limited hardware visibility |
| Zero W armhf | hold restart | 1 of 2 remote outputs ON and 2 enabled macro timers, physical 1-Wire 10.375 °C |

Temperature samples came from sysfs on the previous build. No PWM, I²C,
1-Wire configuration or remote equipment writes. Preserve existing automation
until owner confirms an idle maintenance window.

## Pi 4 results

The dpkg simulation and upgrade succeeded. Compared the live process and
installed binary with the package, checked configuration checksum, served
HTML and entry JS bytes. Initial Chrome root navigation showed old script
names and an empty snapshot. Ordinary reload and subsequent new navigation
loaded the packaged entry point. Reloaded dashboard showed main navigation
and no H1. Saved BCM17 equipment was OFF with stay-off-on-boot true.
Equipment, driver, timer and macro counts matched preflight.

With exclusive use of the confirmed unwired pin, started the merged
`observe -duration 55s -expect 3` and ran the saved ON / wait 1 s / OFF
macro via Chrome, checking saved state between attempts. The observer
reported LOW at 27 ms, HIGH at 4962, LOW at 5958, HIGH at 13396 and LOW
at 14426. Sampled HIGH durations were 996 and 1030 ms. The expected-count
check **failed**. Chrome showed Running on the third attempt and navigation
timed out. Only two POSTs appeared in the new process journal, both with
ON and OFF. No blind retry. After closing temporary tabs a fresh authenticated
read confirmed OFF and stay-off-on-boot. Passive pinctrl confirmed LOW,
throttle flags were clear, PID unchanged and restart count zero.

The cause is unknown. Before more physical load, reproduce in a disposable
fixture with one reused tab versus multiple tabs, record network queueing,
request arrival and completion, and verify interrupted Run feedback and
recovery. Test old-cache upgrade navigation separately. No latency percentile,
current, sustained rate or external waveform claim from this sample.

Local checks passed with Go race tests for gpio, observe and ramp, and 79
Jest tests across 10 dashboard and equipment suites using NODE_ENV=testing,
jsdom and roots scoped to front-end/src. An earlier unscoped Jest invocation
included unrelated checkout paths and failed before tests ran.

## Proposed endurance protocol

This section is a plan. No endurance job, exporter, power meter or monitoring
configuration was started or changed.

1. Require the same build, confirmed idle safe fixtures and ownership map on
   every participating board. Repeat short runs first. Require matching sent,
   received and observed counts, healthy recovery and verified OFF. Record
   per-model sustained rates, scheduler gaps, temperature, memory and disk
   baselines and set explicit acceptance limits before a longer run.
2. Use one workload controller per board with a versioned profile specifying
   duration, seed, allowed pins, equipment/timer/macro counts, sensor cadence,
   collision mix, offered rate, maximum concurrency, pulse and rest limits.
   Vary graph size and rate separately. Start at a repeatably passing short
   rate. Run 2 h, review recovery, then 8 h, then a matched 48–72 h repeat
   before release. Never allow continuous energization. Require independently
   tested local timeout and shutdown even if the workstation disappears.
3. Keep digital outputs isolated. Require exclusive PWM ownership and a
   qualified dummy load with independent waveform evidence. Allow only
   documented device-safe I²C operations on verified participants and
   bounded 1-Wire conversions. No repeated nonvolatile writes. Simulate
   missing peripherals separately. No real pumps or dosing loads.
4. Persist timestamped checkpoints with build, run ID, profile, boot ID,
   service PID, planned/sent/completed/dropped counts, deadline misses,
   errors, latency distribution, timer drift and observed edges. Stop on
   errors, missed deadlines, unsafe or unknown states, reboot/restart,
   power/throttle warnings, thermal or storage limits, or sustained leak
   indicators. On every exit disarm owned timers, cancel macros, force owned
   outputs OFF and independently verify. On interruption reconcile the
   checkpoint and outputs before a new run. Never replay pending ON steps.
5. Compare idle, load and recovery CPU, RSS, disk I/O, temperature, goroutine
   and post-GC heap trends. Keep CPU and heap pprof captures in separate
   matched diagnostic runs on loopback. Treat persistent growth across
   recoveries as a reason to investigate. Keep raw profiles private.

### Proposed telemetry

Use a private, least-privileged node_exporter per board, starting with a 15 s
central scrape. Validate CPU thermal-zone mapping, CPU time, memory, disk,
network, process metrics and an atomically updated textfile for current and
historical throttling flags. Measure overhead on Zero W. Verify time sync,
target labels and missing-sample handling. Validate and back up the existing
Prometheus configuration, test recovery and confirm listener health before
adding targets. Correlate Grafana panels by board and run with latency,
loss, temperatures, restarts, resource use and power. Missing samples must
remain unknown.

After owner confirmation of the HS300 address and outlet map, use a separate
read-only Go collector on the workstation with drivers/tplink NewHS300Strip,
FetchSysInfo and Outlet.RTEmeter. Pin stable child IDs, cross-check aliases,
reject nonzero err_code, missing fields, stale samples or ambiguous mapping.
Use A, V and W converted from mA, mV and mW by dividing by 1000. Label
energy in Wh or multiply Wh by 3600 for J. Do not scan or issue relay writes.
These measurements describe AC input upstream of each PSU. They cannot
establish GPIO current, DC rail voltage or transient peaks.
