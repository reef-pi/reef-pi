# Native driver and Go profile checks · #3452

Run these separately. Neither establishes a hardware safety rating or saturation point.

## Digital output

Build on Linux with `CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM=7 go build -o probe ./scripts/performance/gpio` from the root. Transfer only through an already trusted pinned connection and verify the hash. On the target, `./probe` only reads GPIO metadata and pinmux. No daemon or database is required. A free line does not establish electrical isolation.

The only drive profile accepts a Pi 4 Model B Rev 1.2 with gpiochip0 pinctrl-bcm2711, GPIO17 initially unused input pulled down and LOW. Require a fresh physical inspection of an **unwired** BCM17 (header pin 11), no external load, and an independent inventory check excluding every installed connector, reservation and shared function. No other process may configure that line during the test. Do not use on wired, unknown or live systems. With these conditions met, the explicit command on that board is:

```sh
./probe -confirmed-unwired -confirmed-unused -pulses 1
```

Do not use the Linux HAL digital pin Read method to observe an output. It closes the output handle and requests the line as an input. Use a passive pad observation or external instrument. Native PWM channels use a separate backend. Clearing a digital output does not disable PWM.

The production RPi HAL requests a single LOW output. Each pulse requests HIGH, samples pad state, waits 100 ms, writes LOW and waits at least one second. One to five pulses are accepted. Sampling and scheduling extend HIGH time, so there is no hard timing guarantee. Cancellation requests LOW before close. Release, initial pinmux and power are checked on return. On any failure stop testing and inspect the line. A crash cannot guarantee restoration. This exercises the Linux character device directly through the same HAL as outlets. It excludes HTTP, equipment locks and timer scheduling. Pad samples cannot measure independent voltage, current or waveform quality.

## Controller profile

Build the daemon from this branch, the adjacent fleet-seed and ramp commands. Use a new private directory per run, a disposable fixture login, and the loopback fixture procedure in [ramp](../ramp/README.md). Set `REEF_BENCH_PPROF=1` for fleet-seed only. Use the native agent with `-agent -fixture-pid PID` and a job on stdin containing action `profile`, count 8, the modest.json profile and disposable login. No installed launcher action exists. Stop the disposable daemon after each trial including failure. Never archive its database, login or raw stacks publicly.

The worker requires the development marker, exact local listener owner and normal sign-in. Two four-second trials exercise dashboard/API reads concurrently with a ten-step maintenance macro. It disables a fixture timer, enables the light, turns on file and simulated RPi circulation equipment and the simulated dosing channel, waits one second and switches them off in reverse order. The native RPi factory runs in development mode with no-op digital and PWM pins. There is no real dosing, GPIO or PWM in this lane. Verify the final tagged file states and light and circulation API states. Dosing OFF is a successful software command only.

CPU profiles cover two seconds per trial. Text heap and goroutine snapshots sample before, during and one second after each trial. Heap snapshots force GC. Keep profiles private, inspect CPU files with `go tool pprof -top` and match the executable exactly. Compare recovery HeapAlloc and stack populations over longer repeated windows. TotalAlloc is cumulative. The new named profile handlers require authenticated development profiling and loopback endpoints. Mutex and block handlers do not enable runtime sampling.

## Evidence · December 23

Base 2450f4686b586ba4aaa676bf63dfa174339d00b1 plus this branch, independent of #3457. Linux uses rpi/hal/digital_pin.go and go-gpiocdev on gpiochip0. Verify the controller label on each kernel. The following inventory is read-only, with no physical requests made.

| Board | Evidence | Drive decision |
|---|---|---|
| Pi 5 | RP1, kernel consumers on 2/3, 1-Wire on 4, controller consumer on 14 | Hold. Preserve existing inputs and reservations including 10 and 18. |
| Pi 4 | BCM2711, probe verified unused GPIO17 input LOW with pull-down | Hold. GPIO21 was HIGH with pull-down. Verify current wiring and configured connectors before any output. |
| Pi 3 B | BCM2835, GPIO17 input LOW | Hold pending verified map. |
| Pi 3 A+ and Zero W | Restricted accounts lacked pinmux access | Hold. No privilege adjustment. |

### Authenticated simulated controller

Two four-second phases per target with 20 reads/s, four in flight, eight file-backed outputs, 16 disabled timers, four flush macros plus the new simulated circulation outlet, light, dosing pump and maintenance macro. The timer step exercises disabling an already disabled timer. No independent sensor, pump, GPIO or PWM observations are implied. Hardware performance remains unmeasured.

| Target | Reads | p95 ms by cycle | Goroutines before / load / recovery / load / recovery | HeapAlloc bytes in same order |
|---|---|---|---|---|
| Linux amd64 | 160/160 | 1.322, 1.374 | 9 / 15 / 12 / 15 / 12 | 1959384 / 3202224 / 1907920 / 3214936 / 1930992 |
| Pi 4 armv7 | 160/160 | 3.200, 5.604 | 9 / 16 / 12 / 15 / 12 | 923008 / 2140128 / 943000 / 2174232 / 951272 |

All four cycles returned eight independently checked files OFF and disabled lighting and circulation through the API. On Pi 4 the unauthenticated heap request returned 401. The installed service retained its PID, restart count zero and clear throttle flags. Temporary daemon and listener were removed. CPU samples over two seconds totaled 70 and 130 ms on Pi 4 and 30 and 0 ms on amd64. These are too sparse to rank hotspots. The two Pi recovery windows differ by 8,272 bytes with identical goroutine counts. Neither a leak nor long-term stability can be inferred.

Open work under #3452 includes a verified physical fixture and equipment-level path, matched graph and rate sweeps, timer contention, longer retention and cancellation runs, optional mutex/block sampling and measured supply current.

## Installed migration · December 23 follow-up

Five pinned hosts on 7.0-rc1-10-g71715a40. Used signed-in Chrome for the actual changes. Checked tagged file paths, targets, dependencies, disabled schedules and OFF states first. Removed test macros and timers, equipment, generated connectors, then drivers. Fresh authenticated reads compared all 13 resource lists per board (including unavailable modules) with the untagged inventory. Compared IDs, names and available mapping fields, without exporting databases. All file-digital driver counts reached zero. Existing sensor mappings, native assignments and unrelated automations were preserved.

| Board | Removed macros / timers / equipment | Removed connectors / drivers | Remaining native outlets / equipment |
|---|---|---|---|
| Pi 5 | 17 / 65 / 33 | 99 / 33 | 1 / 1, BCM14 OFF |
| Pi 4 | 9 / 33 / 17 | 54 / 17 | 6 / 1, BCM7 OFF |
| Pi 3 B | 9 / 33 / 17 | 51 / 17 | 0 / 0 |
| Pi 3 A+ | 8 / 32 / 16 | 48 / 16 | 0 / 0 |
| Zero W | 4 / 16 / 8 | 24 / 8 | 0 / 0 |

Pi 4 had one extra triplet of duplicate connector labels. Zero W retained two ESP32 equipment entries. Native OFF here means the application state only. Services retained their PIDs with zero restarts. No new native equipment was created or driven and no physical throughput was measured. This supersedes the earlier installed file fixture inventory. Do not run file provisioning on the installed fleet.

### Native admission and installation

Equipment creation writes the initial level immediately. A LOW write can energize an active-low relay. Only choose a physically inspected, electrically unwired line on a disposable controller. The private inventory must explicitly set **UnwiredBCM** per host to one of 17, 22, 23, 24 or 25 after inspection. These numbers are candidates, never an inference from pinmux. Leave the field absent otherwise. The subsequent BCM17 check below supersedes this initial inventory.

- Pi 5 reports disabled pads on these candidates. Require an unused input reading LOW and preserve sensor, console and shared mappings.
- Pi 4 and Pi 3 B report input LOW on these candidates. Verify current wiring first. Exclude Pi 4 BCM21 (unexpected HIGH).
- Pi 3 A+ and Zero W need independent line ownership and mux evidence. Current restricted accounts cannot verify it. Preserve Zero W external outputs and sensor wiring.

Use the pinned launcher in [ramp](../ramp/README.md) with a private inventory of approved devices only. The added actions are separate from the file workload.

```sh
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action native-check
# Only after verification and with exclusive control of configuration
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action native-install
```

Check performs no writes. Install repeats checks, creates one non-reversed RPi outlet, re-reads its ID and creates matching equipment OFF with stay-off-on-boot. It verifies controller ownership and pad LOW, and never issues an ON command. If a write fails, inspect the application for partial persistence. No blind retry or delete. Do not edit concurrently. This first installer does not attach automation. Only HTTP simulations exercised the write path.

## Installed BCM17 follow-up

Following wiring confirmation for BCM17 and BCM22–25, rechecked the five pinned identities, connector lists and passive pin states. All five driver lists still contained zero file drivers. Only BCM17 on Pi 4 progressed to installed configuration. No ON pulse, timer, macro or capacity trial ran during this check.

| Board | Observed state | Outcome |
|---|---|---|
| Pi 4 | BCM2711, GPIO17 unused input LOW before creation | Created a non-reversed RPi outlet and Return pump equipment in the signed-in UI. Confirmed API OFF, stay off on boot and passive output LOW. Throttle flags clear, no service restarts. |
| Pi 3 B | BCM2835, GPIO17 unused input LOW | Creation blocked by approval review. Re-read confirmed no partial BCM17 entry. |
| Pi 5 | RP1, candidate pads disabled with no sampled level | No change. Disabled fails the input LOW requirement. |
| Pi 3 A+ and Zero W | Restricted account cannot inspect mux and ownership | No change. |

The installed UI on 71715a40 dropped the checked boot flag on creation. Edit persisted the correction and the API readback confirmed it. The create payload now includes both boot settings and continues to omit the ON state. The Linux verifier also now accepts the observed output format `17: op -- pd | lo // GPIO17 = output` while rejecting HIGH, disabled and mismatched lines. Regression tests cover these changes locally. The new code was not deployed. The installed check used the UI, not an authenticated native-install CLI run. A pad observation is neither external electrical measurement nor proof of switching.

## Installed pulse results following explicit approval

All five boards ran Trixie and reef-pi 7.0-rc1-10-g71715a40
(`71715a40c7432cc8c043633f5df0c52eb4b67a53`). Signed-in driver lists showed
zero file drivers. The two eligible boards used an unwired, non-reversed
BCM17 RPi outlet and one equipment entry each. Pi 4 reused its mapping.
Pi 3 B gained a mapping and required the same boot flag edit described above.

In the installed Macros UI we ran a saved manual sequence (ON, wait one
second, OFF) on each board. No recurring trigger was added. Fresh equipment
reads returned OFF with stay-off-on-boot true. A separate local Go sampler
checked the kernel consumer against the service PID and sampled the output
with pinctrl for 100 seconds. Both PIDs stayed unchanged with zero reported
restarts and throttle flags clear.

| Board | Samples | Longest gap (ms) | Sampled HIGH intervals (ms) | Final pad |
|---|---:|---:|---|---|
| Pi 4 armhf | 2251 | 92 | 1028, 991 | LOW |
| Pi 3 B arm64 | 2148 | 111 | 1037, 1060, 1025 | LOW |

Intervals measure the time between first observed levels. Sampling can miss
short transitions. These five observations establish functional switching
only. They cannot establish timing accuracy, capacity, external voltage,
current, fault recovery or operation under load. The macro relies on the
controller reaching its OFF step. Never use this sequence as a safety cutoff.

### Passive observer

Build `./scripts/performance/gpio/observe` for the target as above. On a
verified board with the installed daemon already holding BCM17 LOW, run
`./observe -duration 30s -expect 1` and wait for the initial lo message
before a single separately authorized UI pulse. The tool never drives or
restores outputs. It checks ownership and power every 100 samples and at
exit. Confirm final pad and equipment state separately even on error.
The pulse results above used the original temporary sampler. The packaged
observer was then checked with `-duration 3s -expect 0` on Pi 4 (68 samples)
and Pi 3 B (65 samples), both LOW throughout.

### Five-board interface inventory

| Board | GPIO17 qualification | Kernel PWM | I²C device nodes | Family 28 temperature |
|---|---|---|---|---|
| Pi 5 arm64 | RP1 disabled pad, no initial LOW | none exposed | 1, 13, 14 | 11.812 °C |
| Pi 4 armhf | BCM2711 verified | channels 0 and 1 enabled on BCM18/19 | 1 | absent |
| Pi 3 B arm64 | BCM2835 verified | none exposed | none | absent |
| Pi 3 A+ arm64 | restricted mux and owner access | two channels, unexported | 1, 2 | absent |
| Zero W armhf | restricted mux and owner access | none exposed | 1 | 10.562 °C |

Temperatures are individual physical sysfs reads. No 1-Wire configuration
or EEPROM writes. I²C nodes indicate available interfaces only. Pi 5 had
a configured pH driver. No scan, register transaction or calibration test
was performed. Preserve active PWM channels until exclusive ownership and
a safe test circuit are verified. Other boards need observable mux and
ownership and a known safe initial pad state before digital trials.
