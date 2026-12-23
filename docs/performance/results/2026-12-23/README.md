# Fleet baseline before dashboard changes · #3452

Main `1cee52f2b13e7a742462ef855572adffe394cd3b`, local Debian build `7.0-rc1-8-g1cee52f2`. Four package checksums below. The version sorts higher than plain 7.0 with dpkg. Check the actual stable version before attempting an upgrade from development builds.

## Native HTTP results

Each Trixie board ran the extracted package in an isolated loopback process. Each had a fresh copy of the same synthetic development fixture. Only the Pi 4 subsequently received an installed upgrade. Its running binary, homepage and six referenced assets matched, configuration checksum was unchanged and unauthenticated identity returned 401. No installed authenticated benchmark. Other boards lacked verified recovery access.

| Device | Package | GETs | p50 / p95 ms | CPU % | RSS KiB | Uptime before / after isolated test window (s) |
|---|---|---:|---:|---:|---:|---:|
| Pi 5 | arm64 | 24 | 0.76 / 1.35 | 0.55 | 17760 | 42508 / 43008 |
| Pi 4 | armhf v7 | 48 | 2.81 / 4.93 | 2.66 | 17632 | 42432 / 42933 |
| Pi 3 B | arm64 | 48 | 6.44 / 7.40 | 4.86 | 19736 | 42079 / 42580 |
| Pi 3 A+ | arm64 | 48 | 3.95 / 5.01 | 3.41 | 19612 | 7629 / 8129 |
| Zero W | armhf v6 | 24 | 23.95 / 47.82 | 15.59 | 17996 | 7632 / 8133 |
| Linux workstation | amd64 | 48 | 0.58 / 0.87 | 0.83 | 23192 | — |

All 240 timed reads succeeded. First sign-in exceeded the original five-second client timeout on both Pi 3 models and Zero W. With a 90-second login allowance the single retries took 6569, 5643 and 11827 ms respectively in table order. Other sign-ins succeeded within five seconds. Login is excluded from GET timings. No change to authentication cost.

One sequential client, 75 ms pauses, three or six rounds of dashboard, equipment, timers, macros, ATO, temperature, pH and lighting configuration. Nearest-rank pooled percentiles include HTTP body read, exclude JSON validation. Process CPU is a percentage of one core across the paced read window. RSS is the largest sample at start or round boundaries. Short samples and coarse CPU ticks limit precision. This is a bounded smoke workload, insufficient for capacity or soak claims.

Power flags stayed 0x0 on Pi 5, 4 and 3 B. Only the current voltage alarm was readable on 3 A+ and Zero W, zero throughout sampling. Installed process identities and restart counters stayed unchanged through isolated testing. Temporary listeners were gone afterward.

## Browser and fixture

Workstation Chromium 159.0.8154.6 at 1440 × 900. Six cycles of Equipment, Timers, Dashboard. Click to current-page navigation state plus two animation frames, p50 / p95 in ms respectively 67 / 78, 67 / 83 and 100 / 100. All 18 transitions passed. The optional sign-in identity card requested /api/meta and received 404. No claim of chart completion, physical phone performance or browser execution on the boards.

Six virtual equipment records, two macros with two-second waits, one disabled timer and six dashboard widgets. Development GPIO, synthetic ATO and temperature configuration, file-backed pH and PWM. No physical input samples, I²C conversions, calibration, output tests or macro execution. The pH record is disabled.

## Repeat after the dashboard merge

1. Pin the source and extract the matching Debian payload. Build the initializer with `go build -o "$scratch/seed" ./scripts/performance/fleet-seed` into a new private scratch directory. Run it there once. It refuses an existing fixture.db.
2. Use only a verified disposable process. Make the extracted ui directory available as ui in scratch, write 8.1 to benchmark-ph and set the scratch YAML database field to the absolute fixture.db filename. Run the extracted binary with `DEV_MODE=1` and `daemon -config` pointing at that YAML. Verify only this PID listens on IPv4 loopback port 19346 before login.
3. From the repository run `node scripts/performance/fleet-browser.cjs --seed` on the workstation only. The adapter skips the shared destructive reset and refuses deletions. Omit --seed to navigate the prepared fixture. The original run used an equivalent scratch copy of the smoke seeder. The checked-in adapter was separately exercised with a fresh store and eight verification reads excluded above.
4. Stop the disposable instance before copying its synthetic fixture into independent scratch directories. Verify package checksums, loopback ownership and power before each run. Run `python3 scripts/performance/fleet.py "$pid" 6` with synthetic sign-in JSON on stdin, using 3 rounds on Pi 5 and Zero W. Bound the whole run externally, monitor power and installed PID, abort on alarms or errors, then stop only the owned process. Keep the fixture private.
5. Repeat both sides with the same harness, browser, machine and power conditions before attributing changes to the grid.

## SHA256

```
1bdfa7c5b89c4dbb829eeacd893c99f54e0930fd20be4f4d2f5f96760fa038b4  pi0.deb
94305a9ae41a85bd87735283115a3f4fb64ad17e740562e65e210ade9e7174ce  pi3.deb
d4b98c49e7896536e801d634f1f1e8347bd3921430d8a8a9dcda0c95f02a4141  piarm64.deb
5b0ff40ef228e69ee8e92dfae0c87395902c554d9e4185e2aaef23839ee4fa04  x86.deb
```
