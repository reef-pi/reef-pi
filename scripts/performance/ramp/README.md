# Go fleet ramp · #3452

Use only on explicitly allowlisted disposable Linux controllers. The launcher, native worker, measurement and CSV converter are Go. The build helper calls the Go toolchain with CGO disabled. No Python, packages or service changes are required on a board. This tool creates persistent test configuration. It has no physical-output or delete mode.

## Run

Use a Linux workstation with Go matching the repository, OpenSSH and systemd-ask-password. Keep the inventory, keys and raw results outside Git. From this directory:

```sh
umask 077
go test -race .
sh build.sh "$bins"
"$bins/ramp-amd64" -inventory "$inventory"
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action provision
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action exercise
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action measure -profile modest.json > run.jsonl
"$bins/ramp-amd64" -csv < run.jsonl > run.csv
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action stop
```

Use a JSON array of board objects. The following non-routable example is intentionally rejected until replaced with an actual lab entry.

```json
[{"disposable":true,"address":"192.0.2.1","user":"SSH_USER","key":"KEY_FILE","pins":"KNOWN_HOSTS_FILE","model":"EXACT_BOARD_MODEL","arch":"arm64","target":"arm64","version":"EXACT_INSTALLED_VERSION","count":16}]
```

Use a private IPv4 address and absolute file names. Optional alias is a previously verified SSH host-key alias. Arch is dpkg architecture. Use target arm64 for arm64 or armv6/armv7 for armhf. Count from 1 to 32 overrides -count, default 16. There is no fleet discovery. Plan validates local target options only. The launcher checks pinned identity, model, architecture and package version, stages a checksum-verified temporary binary, then prompts on the terminal for each board's existing app login. Credentials travel in memory over SSH to the named board for loopback sign-in, never as command arguments or in inventory. Use only trusted lab hosts. No browser cookie access. The agent assumes one privileged HTTP listener on port 80, systemd reef-pi and a root-controlled data directory. It takes an advisory directory lock. Avoid concurrent edits. Targets run sequentially. Split long runs into small inventories within the 30-minute launcher budget. The username and password prompts have separate 600 s and 90 s limits. The six-minute native workload budget starts after job input and successful sign-in. Parent cancellation and the overall launcher limit still apply.

## Actions and safety

- Provision reconciles Lab3452 entries using the generated Go API types. One file-digital driver per output, outlet pin zero, two disabled timers and one on/wait/off macro per pair rounded up. File names are deterministic under the controller data directory. Never attach the driver's additional automatic inlet or jack to other functions. Existing dashboards are preserved. Add the equipment switch panel to see named switches. Smaller counts do not delete previously provisioned objects.
- Exercise requires the existing virtual graph. It arms two synchronized one-second pulses three seconds apart and then runs flush macros concurrently. A 60 ms file poll samples edges. Repeated writes of the same state or very short edges may be invisible. The command attempts to disable timers, command OFF and verify the API and files even after a stage failure. No active macro cancellation or physical safety guarantee. A crash, power failure or expired login can prevent cleanup. An enabled schedule can recur the next day. Run stop immediately on recovery and inspect any failure.
- Stop resolves the tagged file mappings before disabling their timers and writing OFF. It does not create missing entries. No arbitrary GPIO, calibration or sensor configuration. Only run on trusted graphs. Do not rename, rewire or reuse these entries.
- Measure reads a static inventory and does not arm the graph. Use fixed.json for the larger ramp. Each rate is 1–5000 requests/s, strictly increasing, at most ten stages. seconds is 1–30 per stage, inflight is 1–32. The loss_pct cutoff is an integer 0–10 and limit_ms is p95 in 1–5000 ms. Stop at the first failed stage. Use the JSONL pass flag and process exit code together.
- Native resource checks use a 78 °C ceiling, 32,000 KiB minimum free memory, 24 MiB minimum free disk, process identity and active throttle bits or a current voltage alarm. Memory and CPU are controller process measurements. CPU percent is relative to one core. Samples include process bytes written when readable. Missing counters are unknown.

## Measurement contract

Fixed monotonic deadlines rotate through equipment, timers, macros and dashboard. Each admitted request uses a reusable HTTP transport and a four-second timeout. A slot over 5 ms late or without a free worker is dropped before dispatch. Remaining unstarted slots at the end or interruption count separately. Sent counts client attempts. Completed counts valid HTTP 200 responses with the expected ID set or dashboard JSON. It does not validate all equipment fields. Scheduled equals sent plus dropped. Sent equals completed plus errors, timeouts and wrong responses. JSONL records nearest-rank p50/p95/p99 for generator delay and scheduled-to-validated latency in milliseconds. Latency excludes drops. Throughput includes draining. All sent requests must succeed. Recovery samples a two-second idle window, checks four endpoints and independently checks tagged files.

For optional electrical measurements add -meter to -csv with a synchronized single-board JSONL file containing UnixMS and Amps numeric fields from an external meter. Peak is the largest measured value between the first and last process samples. Missing measurements stay blank. Never infer current from voltage flags, CPU or adapter rating.

For an isolated run, initialize a fresh development database with the adjacent fleet-seed tool. Start the extracted package in the same private working directory with its own configuration, UI and IPv4 loopback port 19346. The native -agent -fixture-pid PID mode reads a single JSON job on stdin with Action, Count, Profile, User and Password, using only disposable fixture credentials. It verifies the listener owner and development marker before provisioning. Stop the disposable daemon and remove its private directory after verification. See [Go results](RESULTS.md) and [historical prototype](PROTOTYPE.md).

## Matched composite check

Start with idle fixtures and avoid concurrent edits. One interactive login per board covers inventory checks, generator control, two read trials, a mixed trial and cleanup. Keep every run in a fresh private directory, including failed runs.

```sh
umask 077
run=$(mktemp -d)
status=0
"$bins/ramp-amd64" -inventory "$inventory" -bins "$bins" -action composite > "$run/raw.jsonl" || status=$?
"$bins/ramp-amd64" -csv < "$run/raw.jsonl" > "$run/stages.csv"
echo "$run (launcher exit $status)"
```

The agent checks all tagged counts, associations, disabled timers and OFF files before starting. Each 20-second trial offers 20 slots/s with four in flight. Control slots call a no-op. The mixed trial exercises the first eight outputs (or fewer for smaller inventories), two timer waves and one flush macro per pair. The HTTP read mix covers the full inventory. Sampling includes setup and cleanup that overlap the read window. OFF checks and endpoint recovery follow each trial.

Each CSV trial ID combines native Unix nanoseconds and phase. Keep the board index and run directory with it. Late, busy, cancelled and expired sum to dropped. Expired means an admitted worker missed the end of the dispatch window. Earlier CSVs included these slots in cancelled. New JSONL receipts include CancelCause on interrupted trials. Generator control completions are local calls. Exclude them from HTTP totals. Loss over 2% or p95 over 150 ms fails the run but allows the remaining same-rate comparisons. Failed reads, guard failures and incomplete activity stop the board. No automatic retries or load escalation. A failed connection may interrupt cleanup, so check the final OFF receipt before leaving the board unattended.
