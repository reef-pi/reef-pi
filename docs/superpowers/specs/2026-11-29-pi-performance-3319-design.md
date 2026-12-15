# Raspberry Pi Frontend Performance Verification (#3319)

> Historical design record. The current benchmark uses Chromium on Linux or macOS and an isolated Raspberry Pi daemon. Follow the [current benchmark protocol](../../performance/README.md) for setup, collection, and reporting.

## Intent

Measure the completed Aquatic Precision frontend on representative reef-pi hardware and an actual phone over the LAN, compare it with the last release before the redesign, and fix any material regression shown by the evidence.

The benchmark must be reproducible without touching a live aquarium controller. It should leave behind the raw samples, environment metadata, summarized results, and commands needed to repeat the comparison after future frontend work.

## Goals

- Compare release `6.0` with the candidate commit from current `main`.
- Measure emitted JavaScript, CSS, and font bytes for both builds.
- Measure cold first load and in-app route transitions in Chrome on a physical Android phone reaching a Pi Zero 2 W or Pi 3-class device over the LAN.
- Measure reef-pi process RSS and CPU while the frontend performs its normal dashboard and route polling.
- Run both frontend variants against the same candidate reef-pi daemon, seeded development database, device, phone, and network path so the frontend is the only intentional variable.
- Store raw machine-readable samples and a concise Markdown comparison in the repository.
- Investigate and fix any material regression before closing the issue, with the fix and its rerun evidence in the same PR when it remains within frontend performance scope.

## Non-goals

- Creating a hardware-independent CI performance gate from Pi results.
- Benchmarking backend changes between release `6.0` and current `main`.
- Testing production aquarium data, connectors, drivers, or commands.
- Claiming that one device/network combination represents every reef-pi installation.
- Redesigning screens or changing API behavior unless a measured regression requires a narrowly scoped frontend fix.

## Anti-goals

- Substituting desktop CPU/network throttling for the required representative hardware run.
- Comparing two runs with different databases, daemon versions, browser versions, cache policy, or route sequence.
- Reporting a single timing sample as a stable result.
- Committing invented or workstation-only numbers under a Raspberry Pi heading.
- Adding production telemetry, analytics, or benchmark code to the reef-pi application bundle.

## Constraints and assumptions

- The baseline ref is the `6.0` release tag; the candidate ref is recorded as an immutable commit SHA.
- A Pi Zero 2 W or Pi 3-class device is available as an isolated benchmark target.
- A physical Android phone with Chrome and USB debugging is available. Chrome DevTools Protocol is exposed locally through `adb`; the phone still loads the UI directly from the Pi over Wi-Fi/LAN.
- Build artifacts may be produced on the development host and copied to the Pi. The Pi serves each artifact through the same candidate daemon and seeded database.
- The daemon runs with `DEV_MODE=1` and a disposable database. Existing smoke seeding is reused; no live controller database or hardware endpoint is used.
- No raw design tokens, dependencies, or backend API fields are introduced.
- `.codex/config.toml` remains untracked and untouched.
- One issue and one PR, with `[Codex design]` commit prefixes.

## Approaches considered

### Native Pi and physical-phone benchmark (selected)

Build both refs, serve them one at a time from the same Pi daemon, drive Chrome on an Android phone through its remote debugging endpoint, and sample the daemon from Linux `/proc`. This directly measures the environment named by the issue while keeping the procedure scriptable and the evidence comparable.

### Synthetic desktop throttling

Run Chromium on the development host with emulated mobile dimensions, CPU throttling, and network shaping. This is easier to automate and useful for trend checks, but it does not measure browser behavior on a phone or controller resource use on representative Pi hardware.

### Manual DevTools and process inspection

Record phone DevTools timings and Pi `top` output by hand. This requires little repository code, but route readiness, sampling intervals, aggregation, and metadata would be inconsistent and difficult to reproduce.

## Benchmark architecture

### Artifact preparation

A host-side preparation command creates two immutable UI artifact directories without changing the operator's checkout:

- baseline: tag `6.0`;
- candidate: the recorded candidate SHA.

Each artifact includes the production `ui/` tree, a manifest with the source ref/SHA and tool versions, and a bundle inventory. The inventory records every JavaScript, CSS, and font file plus raw and gzip byte counts, then totals each category. Temporary Git worktrees and build outputs remain outside tracked source and are cleaned through an explicit command.

If the legacy baseline cannot build under the candidate Node version, the preparation command must fail with a diagnostic and document the supported Node runtime used for that ref. It must not silently compare a development build, stale directory, or release artifact of unknown provenance.

### Isolated Pi target

The candidate Go daemon and a disposable seeded database run on the Pi. The harness swaps only the `ui/` directory between baseline and candidate runs, restarts the daemon to return it to the same initial state, and verifies the served asset manifest before collecting samples.

The setup records Pi model, architecture, OS/kernel, total memory, daemon SHA, database seed identity, wired/Wi-Fi status, and server address. It refuses the default production database path and requires an explicit benchmark workspace. The seed uses existing dev/smoke APIs and must not enable or invoke physical drivers.

### Physical-phone browser runner

A host-side Node command uses the repository's Playwright Chromium client to connect to Android Chrome through an `adb` port forward. It verifies that the browser target reports an Android user agent and that the page origin is the Pi's LAN address.

For each frontend variant it performs:

1. five cold authenticated loads of the seeded dashboard with the browser cache disabled;
2. one warm-up route sequence that is discarded;
3. five measured in-app sequences through Dashboard, Equipment, Temperature, ATO, Lighting, pH, Dosers, Timers, Macros, and Configuration;
4. a fixed polling dwell on the seeded dashboard for controller CPU/RSS sampling.

Cold-load timing starts at navigation and ends when the dashboard's stable readiness anchor is visible. Route timing starts immediately before activating the navigation control and ends at the destination's stable readiness anchor. The runner also records Navigation Timing, resource transfer bytes, failed requests, long tasks when supported, phone/Chrome metadata, and every individual sample. Authentication and seeding happen before timed work.

The runner alternates baseline and candidate rounds where practical, rather than collecting every baseline round first, to reduce drift from phone temperature and changing LAN conditions.

### Pi process sampler

A dependency-free script on the Pi samples the daemon PID from `/proc` at a fixed one-second interval during the polling dwell. It records timestamp, resident memory, process CPU ticks, uptime ticks, and logical CPU count in CSV, then derives mean and peak RSS plus mean and peak normalized CPU.

The sampler validates the PID and executable before every run. A daemon exit, missed sample, or PID reuse invalidates that round rather than producing a partial success.

### Results and regression decisions

Raw JSON/CSV data is stored under a dated issue-specific results directory together with a checked-in environment manifest. A Markdown report summarizes baseline, candidate, absolute delta, percentage delta, median, p95, and median absolute deviation (MAD) for each metric.

The primary comparison is candidate median versus baseline median. The variability allowance is the larger MAD from the two variants; p95 is reported as tail evidence but does not drive classification with only five samples. Every non-zero median delta is reported. A result is flagged as material when the candidate is more than 10% worse and the absolute median delta is larger than the variability allowance; cold-load and route timing also require at least a 50 ms absolute increase. These thresholds classify investigation priority, not a universal CI budget.

Cold load, every named route transition, the complete route sequence, polling CPU, and polling RSS are classified independently. A material regression in one route cannot be hidden by a faster aggregate sequence; it requires the same fix, split, or acceptance disposition as any other material result.

For each material regression the report identifies the likely contributor using the bundle/resource/long-task evidence and records one of:

- fixed in this PR and confirmed by a complete rerun;
- split to a linked issue because the fix is materially outside frontend performance scope;
- accepted by the maintainer with the reason recorded.

The issue is not complete with unreviewed material regressions or missing native-device samples.

## Repository shape

Implementation planning may adjust filenames, but the responsibilities remain separated:

- host-side artifact preparation and bundle inventory;
- host-side Android Chrome measurement runner;
- dependency-free Pi process sampler and target orchestration;
- deterministic unit tests for parsing, aggregation, validation, and comparison;
- `docs/performance/` operator instructions and the final #3319 report/data.

Expose explicit package/Make targets for preparation, validation, and measurement. Hardware commands are opt-in and must never run as part of the default test or CI workflows.

## Error handling and diagnostics

- Refuse an unpinned candidate ref in recorded results.
- Refuse a non-Android browser target or a browser that is not loading the configured Pi LAN origin.
- Refuse a production database path, unavailable dev reset endpoint, or unexpected hardware-capability state.
- Verify the served artifact/ref before every round and fail on mixed or stale assets.
- Mark rounds invalid for navigation failure, failed required API requests, daemon restart, missing `/proc` samples, or phone disconnection.
- Preserve partial raw evidence for diagnosis while excluding invalid rounds from summaries.

## Testing and verification

- Unit-test bundle categorization, gzip accounting, timing aggregation, p95 and MAD calculation, per-route and aggregate material-regression classification, `/proc` parsing, and manifest validation.
- Exercise the browser runner locally against the seeded development server in validation mode; this proves mechanics but is not reported as Pi evidence.
- Test the process sampler against a disposable local process and verify clean handling of PID exit/reuse.
- Run the complete A/B protocol on the representative Pi and physical Android phone, then rerun any affected matrix after a performance fix.
- Run Standard, focused Jest tests, production UI build, Go tests for touched backend/build helpers if any, smoke Playwright, and `git diff --check`.

## Risks and mitigations

- **Legacy baseline build drift:** pin source SHA and tool versions in the artifact manifest; fail instead of silently changing build mode.
- **LAN and thermal noise:** alternate variants, discard warm-up, collect five measured rounds, report MAD, and keep the phone powered/thermally stable.
- **Unsafe hardware interaction:** use only a disposable dev database and existing smoke fixtures; prohibit production database paths and physical-driver actions.
- **CDP differences from ordinary use:** CDP drives the phone but does not proxy its traffic; document USB/debugging state and keep the UI connection on LAN.
- **Overfitting a single device:** report the exact environment and raw samples; treat thresholds as issue-specific investigation signals rather than universal budgets.
- **Large optimization follow-up:** keep a directly attributable, narrowly scoped frontend fix in this PR; split unrelated architectural work with explicit maintainer approval.

## Acceptance criteria

- Baseline and candidate artifacts are reproducibly identified and their JavaScript, CSS, and font sizes are compared.
- Native results come from a Pi Zero 2 W/Pi 3-class server and physical Android phone over LAN.
- Five valid cold-load and route-sequence samples exist per variant, with warm-up excluded.
- Controller CPU and RSS are sampled during the same fixed polling workload for both variants.
- Raw samples, environment metadata, commands, and summarized deltas are checked in.
- Every material regression is fixed and rerun, explicitly accepted, or split with maintainer approval.
- No live controller database or hardware command is used.
- Existing frontend and backend verification remains green.
