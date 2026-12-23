# Virtual fleet ramp · #3452

Use only on designated disposable Linux controllers. This benchmark deliberately creates persistent equipment, timers, macros and driver records. It never requires changing global development mode. It has no physical-output or destructive deletion mode.

## Installed run

From this directory use Python 3.11+ and OpenSSH. Keep inventory, dedicated keys, pins, application cookie jars and raw evidence in a private directory outside Git. Each inventory is a JSON array. Each entry must have these fields.

| Field | Meaning |
|---|---|
| disposable | Boolean true, explicit permission for this target |
| address, user | Private LAN IPv4 and existing SSH account |
| key, pins, alias | Dedicated identity and verified known-hosts file. Optional alias defaults to address |
| model, arch, version | Exact device-tree model, dpkg architecture and installed reef-pi version |
| jar | Private mode 0600 Netscape cookie file with a current session for that address |

Use one dedicated app session per board. Never put credentials in the profile. The launcher sends the matching session over a pinned SSH channel only after identity confirmation. The native worker uses authenticated loopback HTTP on port 80. It needs a trusted lab host with a root-controlled data directory, a privileged HTTP port and a reef-pi systemd service. No sudo or SSH policy changes. A busy directory lock rejects a second worker.

```sh
umask 077
python3 -B -m unittest test_ramp
python3 -B run.py "$inventory" profile.json
python3 -B run.py "$inventory" profile.json --apply > "$results/ramp.jsonl"
python3 -B report.py "$results/ramp.jsonl" > "$results/ramp.csv"
python3 -B run.py "$inventory" profile.json --stop
```

Dry run only validates profile and target options locally. Apply visits hosts sequentially and returns failure if any target fails. Start with a small profile. Use peak.json only after baseline checks and review. Do not edit connectors, register other dependencies on tagged objects or operate equipment concurrently with this runner.

## Profile

- stages is a strictly increasing list of active output counts from 1 to 32. Each stage uses two equipment timers per output and one three-step flush macro per pair rounded up. The same seed produces stable names and channel assignments. Leave seed unchanged on an existing installation.
- readers is 1–8 concurrent authenticated clients. Each rotates through dashboard, macros, equipment, timers, ATO and temperature configuration. All six API routes must be available. pause_ms is 5–1000 per client, default 70.
- seconds is the minimum read window (1–120). cycles repeats each stage 1–10 times. For a longer soak use repeated cycles within the ten-minute remote alarm budget. Timing includes arming overhead separately from the paced read window.
- pattern burst starts all channels together twice, three seconds apart. spread staggers each wave over three seconds. Each timer reverts after one second. Parallel macros request ON, wait one second and issue OFF on alternating channels. Active macro cancellation is not tested.
- limit_ms sets the stage GET p95 cutoff, default 500. Stop on a request error, missed or extra sampled starts, bad macro edges, resource alarm, listener or process failure, late arming or cutoff breach. Power checks use current flags or voltage alarms. Temperature ceiling 78 °C, minimum available RAM 32000 KiB, minimum free space 24 MB. These lab guardrails are configurable in observe.py.

## Safety and recovery

Each tagged file-digital driver gets a distinct controller-created state file in the protected data directory. Its contents are a single non-secret bit. Validate pin zero, driver, path, outlet polarity and target before reuse. The server also provisions unused jack and inlet roles for the file pin. Never attach those roles to anything. The runner preserves the existing dashboard. A saved equipment switch panel displays the new records. Lower stages reuse an active subset and do not remove larger inventories.

Normal exit and handled stage failures attempt to disable schedules and write OFF, then read back both API state and files. If interrupted, wait for the worker to exit and run --stop with the same inventory. This checks existing tagged mappings without creating replacements. Inspect failures before resuming with --apply. Hard power loss, kill, revoked authorization or a crashed daemon can defeat cleanup. A still-enabled timer can recur the next day. Never point a tagged object at physical hardware.

## Disposable and reporting

For isolated development tests use the fleet-seed initializer and extracted package described in the [baseline](../../../docs/performance/results/2026-12-23/README.md). Use an empty, private working directory and save only the synthetic loopback session there as jar. Run `python3 -B disposable.py "$pid" profile.json --apply` from the fixture directory using the absolute script and profile paths. Stop that process and discard its scratch directory afterward. No installed session belongs in this mode.

JSONL includes individual GETs, stage summaries, sensor samples and edge timestamps. CSV uses nearest-rank milliseconds, daemon CPU percent of one core and sampled RSS in KiB. Timer attribution uses a one-second window around expected starts with 150 ms early tolerance. Polling cannot detect repeated commands that leave a bit unchanged. Throughput measures a paced local client, including controller contention with the load generator. Do not compare it with browser timing.

With an independent inline meter, use report.py --meter with a single-board JSONL trace containing numeric ts (synchronized Unix seconds) and amps for each sample. Peak current is the highest measured sample inside the observation window. Blank means unavailable. A supply rating and processor utilization are insufficient.
