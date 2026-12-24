# Native driver and Go profile checks · #3452

Run these separately. Neither establishes a hardware safety rating or saturation point.

## Digital output

Build on Linux with `CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM=7 go build -o probe ./scripts/performance/gpio` from the root. Transfer only through an already trusted pinned connection and verify the hash. On the target, `./probe` only reads GPIO metadata and pinmux. No daemon or database is required. A free line does not establish electrical isolation.

The only drive profile accepts a Pi 4 Model B Rev 1.2 with gpiochip0 pinctrl-bcm2711, GPIO17 initially unused input pulled down and LOW. Require a fresh physical inspection of an **unwired** BCM17 (header pin 11), no external load, and an independent inventory check excluding every installed connector, reservation and shared function. No other process may configure that line during the test. Do not use on wired, unknown or live systems. With these conditions met, the explicit command on that board is:

```sh
./probe -confirmed-unwired -confirmed-unused -pulses 1
```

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
