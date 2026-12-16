# Raspberry Pi Frontend Performance Verification Implementation Plan

> Historical design record. The current benchmark uses Chromium on Linux or macOS and an isolated Raspberry Pi daemon. Follow the [current benchmark protocol](../../performance/README.md) for setup, collection, and reporting.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and run a reproducible release-6.0-versus-current frontend benchmark on a representative Raspberry Pi and physical Android phone, preserve the evidence, and resolve every measured material regression.

**Architecture:** Host-side Node tools prepare pinned UI artifacts, drive Android Chrome through Playwright/CDP, aggregate samples, and render the report. Dependency-free target scripts run the candidate daemon with a disposable database, swap only the UI artifact, and sample `/proc`; raw evidence is the boundary between collection and reporting.

**Tech Stack:** Node.js ES modules, Jest, Playwright/CDP, POSIX shell, Linux `/proc`, Git worktrees, existing reef-pi Go daemon and smoke seed APIs.

**Spec:** `docs/superpowers/specs/2026-11-29-pi-performance-3319-design.md`

## Global Constraints

- Compare baseline tag `6.0` with an immutable candidate commit SHA from current `main`.
- Run both UI variants against the same candidate daemon, disposable seeded database, Pi, phone, and LAN path.
- Native evidence requires a Pi Zero 2 W or Pi 3-class device and physical Android Chrome connected through `adb`; desktop validation is not completion evidence.
- Never use the default production database path or invoke a physical driver/hardware command.
- Store every individual sample, environment metadata, and invalid-round diagnostic; never invent or relabel local data as Pi evidence.
- A material regression is a candidate median more than 10% worse, larger than the greater variant MAD, and—for timing—at least 50 ms slower.
- Classify cold load, each named route, the aggregate route sequence, CPU, and RSS independently.
- Hardware commands are opt-in and never part of default tests or CI.
- Keep `.codex/config.toml` untracked and untouched.
- One issue and one PR; every commit message starts with `[Codex design]`.

## Review Focus

- A candidate supplied as a mutable branch or dirty checkout must be rejected by artifact preparation; Task 2 tests immutable SHA resolution and clean worktrees.
- A target path that resolves to the production database or escapes the explicit benchmark workspace must be rejected before daemon start; Task 3 tests both cases.
- A CDP endpoint that is desktop Chrome or whose page origin is not the configured Pi LAN URL must fail before samples are recorded; Task 4 tests both cases.
- A daemon exit, PID reuse, missing `/proc` sample, failed required request, or phone disconnect must retain diagnostics but invalidate the round; Tasks 3 and 4 test these failures.
- A slow individual route must remain material even when the full sequence improves; Task 1 tests per-route and aggregate classification independently.

---

### Task 1: Deterministic statistics and regression policy

**Files:**
- Create: `front-end/scripts/performance/performance-core.mjs`
- Create: `front-end/scripts/performance/performance-core.test.js`

**Interfaces:**
- Produces: `median(values)`, `percentile(values, percentile)`, `medianAbsoluteDeviation(values)`, `summarizeSamples(values)`, `classifyMetric({ id, kind, baseline, candidate })`, and `classifyComparison({ baselineRounds, candidateRounds })`.
- `summarizeSamples` returns `{ count, median, p95, mad, min, max }`.
- `classifyMetric` returns `{ id, kind, baseline, candidate, delta, deltaPercent, variabilityAllowance, material, reasons }`; `kind` is `timing`, `bytes`, `cpu`, or `rss`.

- [ ] **Step 1: Write failing tests for statistics and validation**

Add Jest cases asserting median and p95 for ordered and unordered values, MAD from `[90, 100, 100, 110, 300]`, empty/non-finite input rejection, and deterministic numeric results without mutating the input arrays.

- [ ] **Step 2: Run the focused test and verify failure**

Run: `rtk yarn jest front-end/scripts/performance/performance-core.test.js --runInBand`

Expected: FAIL because `performance-core.mjs` does not exist.

- [ ] **Step 3: Implement the statistic exports**

Implement the exact interfaces above. Use nearest-rank p95 for five-sample evidence and median absolute deviation around the sample median.

- [ ] **Step 4: Write failing policy tests**

Cover: a 10% boundary that is not material; timing delta below 50 ms; delta hidden by larger MAD; material byte/CPU/RSS deltas; independent per-route classification where `route:ph` is material while `route-sequence` is not; and p95 never changing the material decision.

- [ ] **Step 5: Implement the comparison policy and run tests**

Run: `rtk yarn jest front-end/scripts/performance/performance-core.test.js --runInBand`

Expected: PASS.

- [ ] **Step 6: Commit Task 1**

```bash
rtk git add front-end/scripts/performance/performance-core.mjs front-end/scripts/performance/performance-core.test.js
rtk git commit -m "[Codex design] Add performance comparison policy"
```

### Task 2: Reproducible UI artifact preparation and bundle inventory

**Files:**
- Create: `front-end/scripts/performance/artifact-core.mjs`
- Create: `front-end/scripts/performance/artifact-core.test.js`
- Create: `front-end/scripts/performance/prepare-artifacts.mjs`
- Modify: `package.json`

**Interfaces:**
- Consumes: repository root, baseline ref defaulting to `6.0`, candidate ref, and an explicit `--work-root` outside the checkout.
- Produces: `inventoryUi(uiRoot)` returning sorted `{ files, totals }` with `path`, `category`, `rawBytes`, and `gzipBytes`; `resolveImmutableRef(repoRoot, ref)` returning a full SHA; and `<work-root>/<variant>/manifest.json` containing schema version, variant, ref, SHA, Node/npm versions, build command, timestamp, and inventory.
- CLI: `node front-end/scripts/performance/prepare-artifacts.mjs --candidate <sha> --work-root <absolute-path> [--baseline 6.0]`.

- [ ] **Step 1: Write failing inventory tests**

Create temporary `ui/assets/js`, `css`, and `fonts` fixtures. Assert sorted categorization, exact raw bytes, deterministic gzip bytes, category totals, ignored unrelated files, missing-UI failure, and no mutation of the source tree.

- [ ] **Step 2: Run the focused artifact test and verify failure**

Run: `rtk yarn jest front-end/scripts/performance/artifact-core.test.js --runInBand`

Expected: FAIL because `artifact-core.mjs` does not exist.

- [ ] **Step 3: Implement bundle inventory**

Use Node `fs`, `path`, and `zlib.gzipSync`; do not add a dependency. Include `.js`, `.css`, `.woff`, `.woff2`, `.ttf`, `.otf`, and `.eot`, categorized as `js`, `css`, or `fonts`.

- [ ] **Step 4: Add failing ref/worktree safety tests**

Use a temporary Git repository to assert: full SHA resolution; rejection of an unresolved or mutable candidate name for recorded output; rejection when `--work-root` is the repo root, home, `/`, or not absolute; and refusal to reuse a non-empty variant directory without `--resume` and matching manifest SHA.

- [ ] **Step 5: Implement artifact preparation**

Create detached temporary worktrees for each SHA, run the ref-specific locked install and production build, copy only `ui/` plus the manifest into its variant directory, and print the legacy Node-runtime diagnostic if tag `6.0` cannot build under the active runtime. Cleanup must target only validated child worktrees under `--work-root`.

- [ ] **Step 6: Expose the preparation command and verify**

Add `"perf:prepare": "node front-end/scripts/performance/prepare-artifacts.mjs"` to `package.json`.

Run: `rtk yarn jest front-end/scripts/performance/artifact-core.test.js --runInBand`

Expected: PASS.

Run: `rtk node front-end/scripts/performance/prepare-artifacts.mjs --help`

Expected: usage includes `--candidate`, `--work-root`, `--baseline`, and `--resume`.

- [ ] **Step 7: Commit Task 2**

```bash
rtk git add package.json front-end/scripts/performance/artifact-core.mjs front-end/scripts/performance/artifact-core.test.js front-end/scripts/performance/prepare-artifacts.mjs
rtk git commit -m "[Codex design] Prepare pinned performance artifacts"
```

### Task 3: Safe Pi target control and process sampling

**Files:**
- Create: `scripts/performance/target-control.sh`
- Create: `scripts/performance/sample-process.sh`
- Create: `scripts/performance/target-control.test.sh`
- Create: `scripts/performance/fixtures/proc/4242/status`
- Create: `scripts/performance/fixtures/proc/4242/stat`
- Create: `scripts/performance/fixtures/proc/uptime`
- Create: `scripts/performance/fixtures/proc/cpuinfo`

**Interfaces:**
- `target-control.sh validate|activate|stop --workspace <absolute-path> --variant baseline|candidate --binary <absolute-path> --database <absolute-path>`.
- `activate` validates `<workspace>/artifacts/<variant>/ui`, atomically points `<workspace>/active-ui` at it, creates `<workspace>/run/ui`, starts the binary from `<workspace>/run` with `DEV_MODE=1`, and writes PID/log/variant metadata beneath `<workspace>/run`.
- `sample-process.sh --pid <pid> --duration <seconds> --interval <seconds> --output <csv> [--proc-root /proc]` emits `timestamp_ms,pid,start_ticks,rss_kb,process_ticks,uptime_ticks,cpu_count` and exits non-zero if identity changes or a sample is missing.

- [ ] **Step 1: Write the failing shell safety test**

Test an isolated temporary workspace and fixture proc root. Assert rejection of `/var/lib/reef-pi/reef-pi.db`, paths outside the workspace, missing variant manifests, PID start-time change, missing status/stat, and a successful CSV with the exact header and fixture values.

- [ ] **Step 2: Run the shell test and verify failure**

Run: `rtk bash scripts/performance/target-control.test.sh`

Expected: FAIL because the control and sampler scripts do not exist.

- [ ] **Step 3: Implement `sample-process.sh`**

Use POSIX/Linux tools already present on Raspberry Pi OS and read RSS from `status`, process ticks/start time from `stat`, uptime from `uptime`, and CPU count from `/proc/cpuinfo`. Validate PID identity before every emitted row and write through a temporary file before moving to the requested output.

- [ ] **Step 4: Implement `target-control.sh`**

Resolve every path before mutation, require all mutable paths beneath the explicit benchmark workspace, prohibit the production database path, verify artifact manifest variant/SHA, and stop only the PID whose executable matches the recorded binary.

- [ ] **Step 5: Run the shell test and static checks**

Run: `rtk bash scripts/performance/target-control.test.sh`

Expected: PASS.

Run: `rtk bash -n scripts/performance/target-control.sh scripts/performance/sample-process.sh scripts/performance/target-control.test.sh`

Expected: exit 0.

- [ ] **Step 6: Commit Task 3**

```bash
rtk git add scripts/performance
rtk git commit -m "[Codex design] Add safe Pi performance target"
```

### Task 4: Physical Android phone measurement runner

**Files:**
- Create: `front-end/scripts/performance/phone-runner-core.mjs`
- Create: `front-end/scripts/performance/phone-runner-core.test.js`
- Create: `front-end/scripts/performance/measure-phone.mjs`
- Modify: `package.json`

**Interfaces:**
- `validateEnvironment({ userAgent, baseUrl, pageUrl })` rejects non-Android Chrome and origin mismatch.
- `validateRound(round)` returns `{ valid, errors }`, invalidating failed required requests, missing readiness anchors, disconnects, daemon/PID changes, or absent sampler rows.
- `measureRound({ browser, baseUrl, variant, round, routes, pollingSeconds, remoteSampler })` returns schema-versioned raw JSON with environment, cold load, individual routes, aggregate sequence, resources, failed requests, long tasks, polling window, and sampler reference.
- CLI: `node front-end/scripts/performance/measure-phone.mjs --cdp-url http://127.0.0.1:9222 --base-url http://<pi>:8080 --variant <baseline|candidate> --round <1-5> --output <json> --target <ssh-alias> --target-workspace <absolute-path>`.

- [ ] **Step 1: Write failing environment and round-validation tests**

Assert acceptance of Android Chrome on the configured Pi origin; rejection of desktop Chrome, a localhost/proxied page origin, malformed URL, failed required API request, missing route anchor, browser disconnect, mismatched PID identity, and empty sampler evidence. Assert invalid rounds preserve all diagnostic fields.

- [ ] **Step 2: Run the focused runner test and verify failure**

Run: `rtk yarn jest front-end/scripts/performance/phone-runner-core.test.js --runInBand`

Expected: FAIL because `phone-runner-core.mjs` does not exist.

- [ ] **Step 3: Implement validation and route definitions**

Reuse stable route/readiness data from `front-end/e2e/fixtures/seededScreenCatalog.js` for Dashboard, Equipment, Temperature, ATO, Lighting, pH, Dosers, Timers, Macros, and Configuration. Keep performance order in one exported constant and fail if any required route lacks a readiness anchor.

- [ ] **Step 4: Write failing measurement tests with a fake browser adapter**

Assert cache-disabled cold navigation, one discarded warm-up sequence, named per-route timings, aggregate timing, resource transfer bytes, long-task capture when supported, exactly one fixed polling dwell, sampler start/finish ordering, atomic JSON output, and rejection of a duplicate variant/round output.

- [ ] **Step 5: Implement `measureRound` and CLI orchestration**

Connect with `chromium.connectOverCDP`, authenticate the default disposable dev user before timing, seed through existing smoke APIs before timing, activate the selected target variant over `ssh`, and invoke the remote sampler only for the polling dwell. The phone must request the Pi URL directly; SSH is control-plane only.

- [ ] **Step 6: Expose and verify the phone command**

Add `"perf:phone": "node front-end/scripts/performance/measure-phone.mjs"` to `package.json`.

Run: `rtk yarn jest front-end/scripts/performance/phone-runner-core.test.js --runInBand`

Expected: PASS.

Run: `rtk node front-end/scripts/performance/measure-phone.mjs --help`

Expected: usage documents CDP, Pi URL, SSH target, variant, round, and output arguments.

- [ ] **Step 7: Commit Task 4**

```bash
rtk git add package.json front-end/scripts/performance/phone-runner-core.mjs front-end/scripts/performance/phone-runner-core.test.js front-end/scripts/performance/measure-phone.mjs
rtk git commit -m "[Codex design] Measure performance on Android Chrome"
```

### Task 5: Evidence validation and Markdown report generation

**Files:**
- Create: `front-end/scripts/performance/report-core.mjs`
- Create: `front-end/scripts/performance/report-core.test.js`
- Create: `front-end/scripts/performance/generate-report.mjs`
- Create: `docs/performance/README.md`
- Modify: `package.json`
- Modify: `Makefile`

**Interfaces:**
- Consumes: two artifact manifests, five valid baseline round JSON files, five valid candidate round JSON files, and paired sampler CSV files.
- Produces: `validateEvidence(evidence)`, `buildComparison(evidence)`, and `renderMarkdown(comparison)`; CLI writes `summary.json` and `report.md` atomically beneath an explicit results directory.
- Package commands: `perf:report`; Make targets: `perf-prepare`, `perf-phone`, and `perf-report`.

- [ ] **Step 1: Write failing evidence validation tests**

Cover missing/duplicate rounds, fewer or more than rounds 1–5, mutable/mismatched SHAs, mixed device/browser/daemon/seed metadata, non-alternating timestamps, invalid rounds, missing sampler rows, and baseline/candidate route-set differences.

- [ ] **Step 2: Run the report test and verify failure**

Run: `rtk yarn jest front-end/scripts/performance/report-core.test.js --runInBand`

Expected: FAIL because `report-core.mjs` does not exist.

- [ ] **Step 3: Implement evidence validation and comparison**

Use Task 1 interfaces for every bundle, cold-load, route, aggregate, CPU, and RSS result. Keep invalid evidence in diagnostics but exclude it from statistics; refuse to render a final report until five valid rounds per variant remain.

- [ ] **Step 4: Write failing report snapshot assertions**

Assert environment table, exact refs/SHAs, raw/gzip JS/CSS/font totals, median/p95/MAD and deltas, per-route rows, aggregate/CPU/RSS rows, material labels, invalid-round appendix, raw-file links, and a required disposition cell for every material result.

- [ ] **Step 5: Implement deterministic JSON and Markdown rendering**

Sort metrics and file links, use fixed numeric precision, omit wall-clock generation data from comparison semantics, and fail when a material row lacks `fixed`, `accepted`, or `split` disposition plus its evidence/reason.

- [ ] **Step 6: Add operator documentation and commands**

Document prerequisites, Android USB-debugging/`adb forward`, Pi workspace setup, artifact deployment, alternating order (`baseline 1`, `candidate 1`, through round 5), thermal/network controls, recovery from invalid rounds, report generation, and the prohibition on production databases/hardware.

Add package/Make wrappers that forward operator arguments and do not run from default `test`, `build`, or CI targets.

- [ ] **Step 7: Run focused verification**

Run: `rtk yarn jest front-end/scripts/performance/performance-core.test.js front-end/scripts/performance/artifact-core.test.js front-end/scripts/performance/phone-runner-core.test.js front-end/scripts/performance/report-core.test.js --runInBand`

Expected: PASS.

Run: `rtk bash scripts/performance/target-control.test.sh`

Expected: PASS.

- [ ] **Step 8: Commit Task 5**

```bash
rtk git add package.json Makefile front-end/scripts/performance docs/performance/README.md
rtk git commit -m "[Codex design] Report native Pi performance evidence"
```

### Task 6: Local mechanical validation before hardware use

**Files:**
- Modify only files from Tasks 1–5 if validation exposes defects.

**Interfaces:**
- Consumes: completed harness.
- Produces: a locally validated harness; local outputs remain untracked and are never described as issue evidence.

- [ ] **Step 1: Prepare candidate and baseline artifacts in a temporary work root**

Run the documented `perf:prepare` command with candidate `HEAD` resolved to its full SHA. If tag `6.0` requires an older Node runtime, use and record the documented supported runtime rather than modifying the baseline source.

Expected: both manifests identify immutable SHAs and inventory their production UI trees.

- [ ] **Step 2: Exercise target scripts against a disposable local daemon**

Use a temporary workspace/database and the candidate binary; activate both variants sequentially and confirm manifest verification, login, seeded routes, sampler CSV, stop, and cleanup behavior.

Expected: no file beneath `/var/lib/reef-pi` changes and no hardware command occurs.

- [ ] **Step 3: Exercise browser mechanics in explicit local-validation mode**

Use desktop Chromium only to prove navigation, readiness, resource capture, polling dwell, invalid-round diagnostics, and report schema. The output path must include `local-validation` and final report validation must reject it as native evidence.

- [ ] **Step 4: Fix discovered harness defects test-first and rerun focused tests**

For every defect, add a focused failing test to its owning `*-core.test.js` or shell test, apply the minimal fix, and rerun the Task 5 focused commands.

- [ ] **Step 5: Commit validation fixes if present**

```bash
rtk git add package.json Makefile front-end/scripts/performance scripts/performance docs/performance/README.md
rtk git commit -m "[Codex design] Harden performance harness validation"
```

### Task 7: Run the native A/B benchmark and resolve regressions

**Files:**
- Create: `docs/performance/results/3319/environment.json`
- Create: `docs/performance/results/3319/artifacts/*.json`
- Create: `docs/performance/results/3319/rounds/*.json`
- Create: `docs/performance/results/3319/sampler/*.csv`
- Create: `docs/performance/results/3319/summary.json`
- Create: `docs/performance/results/3319/report.md`
- Modify: measured frontend files and their focused tests only if a material regression requires a fix.

**Interfaces:**
- Consumes: Pi Zero 2 W/Pi 3-class target, Android phone, pinned artifacts, completed harness.
- Produces: five valid alternating rounds per variant, final classified report, and a disposition for every material result.

- [ ] **Step 1: Record and validate the native environment**

Capture Pi model/architecture/kernel/memory, candidate daemon SHA, seed identity, phone model/Android/Chrome versions, connection path, LAN interface, refs, tool versions, and test date. Run target `validate` before deploying anything.

- [ ] **Step 2: Collect alternating native rounds**

Run baseline round 1 then candidate round 1 through round 5, keeping the phone powered and thermally stable. Rerun invalid rounds under the same numbered slot only after preserving their diagnostics.

Expected: five valid cold loads, route sequences, and polling samples for each variant.

- [ ] **Step 3: Generate and inspect the comparison**

Run the documented `perf:report` command.

Expected: bundle, load, per-route, aggregate, CPU, and RSS metrics all classify independently; report validation lists every material result lacking disposition.

- [ ] **Step 4: Resolve each material result**

If none are material, record `No material regressions measured` and continue. For each material frontend regression, first add the smallest automated regression test or size assertion that reproduces its identified contributor, then implement the narrow fix and run all five candidate rounds again. If the necessary fix is outside frontend performance scope, stop for maintainer approval before recording `accepted` or `split`; do not self-accept it.

- [ ] **Step 5: Regenerate the final report and validate completeness**

Expected: every material row is fixed with rerun evidence or has an approved linked disposition; all raw links resolve; report uses native-device evidence only.

- [ ] **Step 6: Commit native evidence and any scoped fix**

```bash
rtk git add docs/performance/results/3319
# If a measured regression required code changes, add only the exact focused source/test files shown by git diff.
rtk git commit -m "[Codex design] Record Raspberry Pi performance results"
```

### Task 8: Full verification and PR handoff

**Files:**
- Modify only files required to correct verification failures caused by this branch.

**Interfaces:**
- Consumes: complete native evidence and regression dispositions.
- Produces: merge-ready issue #3319 branch and PR.

- [ ] **Step 1: Run performance harness tests**

Run the Task 5 focused Jest and shell commands.

Expected: PASS.

- [ ] **Step 2: Run frontend quality gates**

Run separately:

```bash
rtk yarn js-lint
rtk yarn translations:chk
rtk yarn token-diff
rtk yarn contrast-check
rtk yarn bootstrap-class-check
rtk yarn build
rtk yarn jest --runInBand
```

Expected: every command exits 0.

- [ ] **Step 3: Run backend and browser regression gates**

Run separately:

```bash
rtk go test ./commands ./controller/...
rtk yarn pw-smoke
```

Expected: Go tests and smoke Playwright pass.

- [ ] **Step 4: Validate repository hygiene and evidence**

Run:

```bash
rtk git diff --check origin/main...HEAD
rtk git status --short
```

Expected: no whitespace errors; only intentional tracked changes plus untouched untracked `.codex/config.toml`; no temporary worktrees, build outputs, credentials, device addresses that expose private infrastructure, or local-validation data are staged.

- [ ] **Step 5: Review the complete branch**

Review `origin/main...HEAD` for safe path handling, process identity checks, immutable evidence, raw/report agreement, no live-hardware path, and issue/spec acceptance coverage. Correct branch-caused findings test-first.

- [ ] **Step 6: Push and open the PR**

Push `codex/3319-pi-performance` and create one PR closing #3319. The PR body must list the exact native hardware/browser, refs/SHAs, headline bundle/load/route/CPU/RSS deltas, material-regression dispositions, commands run, limitations, and evidence paths.

- [ ] **Step 7: Watch CI and update the same PR**

Inspect every failed check, reproduce branch-caused failures locally where possible, fix them in focused commits, push, and confirm all required checks are green.
