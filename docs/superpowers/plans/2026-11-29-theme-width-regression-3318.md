# Theme × Width Regression Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add deterministic theme-by-width regression coverage for the redesigned pH, Dosers, Timers, and Macros experiences without allowing calibration tests to invoke hardware.

**Architecture:** Two focused Playwright specs share a small rendered-behavior assertion fixture. The pH/Dosers spec owns calibration fixtures and state coverage; the Timers/Macros spec owns list-summary and separate-editor coverage. Both join the existing `smoke-chromium` project so the current Frontend Smoke workflow enforces them.

**Tech Stack:** Playwright, CommonJS JavaScript, reef-pi seeded smoke API, Chromium, Jest/StandardJS, Sass.

**Spec:** `docs/superpowers/specs/2026-11-29-theme-width-regression-3318-design.md`

## Global Constraints

- One PR for #3318; every commit starts with `[Codex design]`.
- Work only on `codex/3318-theme-width-regression`.
- Themes are exactly `light`, `dark`, `actinic`, and `classic`.
- Viewports are exactly 1440×900, 768×900, 390×844, and 320×700.
- Document width must equal viewport width in every covered state.
- Representative mobile controls must render at least 44×44 pixels.
- Doser calibration run and save requests are intercepted before navigation and never reach the controller.
- Preserve current enabled-pump calibration behavior; #3322 owns any policy change.
- Add no raw hex literals; any defect correction uses existing `var(--reefpi-*)` tokens.
- Keep the user-owned `.codex/config.toml` untouched.

## Review Focus

- A broad route glob accidentally lets `/calibrate/save` or a changed calibration path reach the backend: the Doser state test records both endpoint classes, asserts exact counts/payloads, and fails on any unexpected calibration request.
- A failed save destroys the successful run context or disables retry: the Doser state test requires the measurement step and entered volume to survive the failure, then verifies a successful retry.
- Long seeded schedule/step text overflows at 320px: the Timer/Macro matrix checks summary and editor document width at the narrow viewport.
- Theme persistence leaves stale `data-theme` state when returning to light: `setTheme` asserts absent `data-theme` for light and the exact attribute for the other themes.
- Reduced-motion emulation is set but the rendered shell still animates: mobile matrix cases assert both the media query and computed shell transition/animation values.

---

### Task 1: Shared responsive contract and pH coverage

**Files:**
- Create: `front-end/e2e/fixtures/responsiveAssertions.js`
- Create: `front-end/e2e/specs/ph-doser-responsive.spec.js`
- Modify: `playwright.config.js`

**Interfaces:**
- Produces: `THEMES`, `VIEWPORTS`, `MOBILE_WIDTHS`, `setTheme(page, theme)`, `expectNoHorizontalOverflow(page, width)`, `expectMinTapTarget(locator)`, and `expectReducedMotion(page)` from `responsiveAssertions.js`.
- Produces: a smoke-project pH contract covering seeded summary, separate edit, and calibration dialog states.
- Consumes: `createSmokeApi`, `seedFullSmokeConfiguration`, `NavBar`, and the real `/ph` UI.

- [ ] **Step 1: Write the pH browser contract and name its mutations**

Create `responsiveAssertions.js` with the exact exported interface above, and create `ph-doser-responsive.spec.js` with pH-only tests whose assertions would fail if:

- any canonical theme or viewport is removed;
- `Biocube29 pH` no longer exposes `Probe & sampling`, `Chart & alerts`, and `Control` as a read-only summary;
- the action-menu Edit path stops rendering `smoke-ph-name` and `smoke-ph-submit`;
- calibration no longer renders a stable `8.12 pH` reading and midpoint step after `GET **/api/phprobes/*/read` is fulfilled with `{ value: 8.12 }`;
- a summary, editor, or dialog state overflows at any matrix cell;
- mobile calibration/actions controls fall below 44×44;
- reduced-motion computed behavior is no longer suppressed.

The pH POST calibration route must be fulfilled locally before navigation even if this task only exercises layout; record any call so a later state assertion can use it without changing safety setup.

- [ ] **Step 2: Prove the smoke project does not discover the new contract yet**

Run:

```bash
yarn playwright test --project=smoke-chromium --list
```

Expected: the output does not list `ph-doser-responsive.spec.js`, demonstrating the project registration is required.

- [ ] **Step 3: Register `ph-doser-responsive` in `playwright.config.js`**

Add `ph-doser-responsive` to the existing `smoke-chromium` `testMatch` alternation without changing any other project.

- [ ] **Step 4: Verify discovery and the focused pH contract**

Run:

```bash
yarn playwright test front-end/e2e/specs/ph-doser-responsive.spec.js --project=smoke-chromium --grep "pH"
```

Expected: all pH cases pass. If a rendered responsive defect fails, preserve the failing assertion, make the smallest token-backed component/Sass fix, and rerun until green before continuing.

- [ ] **Step 5: Run Standard on the new JavaScript**

Run:

```bash
./node_modules/.bin/standard front-end/e2e/fixtures/responsiveAssertions.js front-end/e2e/specs/ph-doser-responsive.spec.js playwright.config.js
```

Expected: exit 0 with no output.

- [ ] **Step 6: Commit**

```bash
git add front-end/e2e/fixtures/responsiveAssertions.js front-end/e2e/specs/ph-doser-responsive.spec.js playwright.config.js
git commit -m "[Codex design] Cover pH responsive states"
```

---

### Task 2: Safe Doser calibration matrix and state transitions

**Files:**
- Modify: `front-end/e2e/specs/ph-doser-responsive.spec.js`
- Modify only if a failing browser assertion proves a defect: the owning file under `front-end/src/doser/` or `front-end/assets/sass/`

**Interfaces:**
- Consumes: the responsive fixture from Task 1 and the seeded `Two Part - CaCO3` pump.
- Produces: intercepted Doser calibration fixtures and coverage for summary, edit, dialog, accepted run, measurement, failed save, retry, and saved result.

- [ ] **Step 1: Add the Doser layout and safety contract before any defect correction**

Extend `ph-doser-responsive.spec.js` with:

- a theme × viewport loop for the read-only `Pump`/`Dosing` summary, separate Edit form, and calibration dialog;
- 44px checks for calibrate, actions, run, save, and close controls at 390 and 320 widths;
- a route recorder installed before navigation for `POST **/api/doser/pumps/*/calibrate` and `POST **/api/doser/pumps/*/calibrate/save`;
- an explicit unexpected-calibration-request guard;
- a mobile state test that delays the run response long enough to observe `running`, then fulfills success; fulfills the first save with HTTP 500; and fulfills the retry with HTTP 200.

Assert literal request bodies for the seeded values: run `{ speed: 50, duration: 15 }`; save `{ volume: <entered literal>, duration: 15, speed: 50 }`.

The test must fail if the failed save removes the measurement step/value, if retry is unavailable, if final status is not saved, or if endpoint counts differ from one run and two saves.

- [ ] **Step 2: Run the new Doser test and inspect the first real result**

Run:

```bash
yarn playwright test front-end/e2e/specs/ph-doser-responsive.spec.js --project=smoke-chromium --grep "Doser"
```

Expected: PASS if the redesigned UI already satisfies the contract. If it fails on rendered behavior, confirm the failure is the named mutation rather than fixture setup before editing product code.

- [ ] **Step 3: Correct only proven responsive defects using TDD**

For each genuine failure:

1. Keep the focused Playwright assertion red and record the expected mismatch.
2. Change the smallest owning component or Sass rule; use only `var(--reefpi-*)` tokens.
3. Rerun the single failing `--grep` case until green.
4. Rerun every Doser case to prevent a state-specific fix from breaking the matrix.

If no genuine defect appears, make no product-code change.

- [ ] **Step 4: Verify the complete pH/Doser suite and lint**

Run:

```bash
yarn playwright test front-end/e2e/specs/ph-doser-responsive.spec.js --project=smoke-chromium
./node_modules/.bin/standard front-end/e2e/fixtures/responsiveAssertions.js front-end/e2e/specs/ph-doser-responsive.spec.js
```

Expected: all cases pass; Standard exits 0 with no output.

- [ ] **Step 5: Commit**

```bash
git add front-end/e2e/specs/ph-doser-responsive.spec.js front-end/src/doser front-end/assets/sass
git commit -m "[Codex design] Cover Doser responsive calibration states"
```

Stage product directories only when this task actually changed files within them.

---

### Task 3: Timer and Macro summary/editor matrix

**Files:**
- Create: `front-end/e2e/specs/timers-macros-responsive.spec.js`
- Modify: `playwright.config.js`
- Modify only if a failing browser assertion proves a defect: the owning file under `front-end/src/timers/`, `front-end/src/macro/`, or `front-end/assets/sass/`

**Interfaces:**
- Consumes: the responsive fixture from Task 1, seeded `Nightly Skimmer Run`, and seeded `Feed Start`.
- Produces: smoke-project coverage for Timer and Macro summaries, action controls, and separate editors across the complete matrix.

- [ ] **Step 1: Write the Timer/Macro browser contract**

Create `timers-macros-responsive.spec.js` with one seeded setup per test and a theme × viewport loop.

Timer assertions must require:

- the `Nightly Skimmer Run` row;
- read-only `Action` and `Schedule` headings and its `Skimmer` target/schedule content;
- a 44px actions trigger and enable switch on mobile;
- Edit via `Actions for Nightly Skimmer Run`, followed by visible `smoke-timer-name` and `smoke-timer-submit`;
- no horizontal overflow in summary or edit.

Macro assertions must require:

- the `Feed Start` row;
- read-only `Macro` and `steps` headings with ordered equipment/wait content;
- 44px Run and actions controls on mobile;
- Edit via `Actions for Feed Start`, followed by visible `smoke-macro-name`, `smoke-macro-add-step`, and `smoke-macro-submit`;
- no horizontal overflow in summary or edit.

Assert reduced-motion rendered behavior in the mobile matrix cases and collect page/console errors as failures.

- [ ] **Step 2: Prove the smoke project does not discover the new file yet**

Run:

```bash
yarn playwright test --project=smoke-chromium --list
```

Expected: no `timers-macros-responsive.spec.js` entries.

- [ ] **Step 3: Register `timers-macros-responsive` in `playwright.config.js`**

Add the basename to the same smoke `testMatch` alternation, preserving Task 1's pH/Doser registration.

- [ ] **Step 4: Run the focused suite and correct only proven defects**

Run:

```bash
yarn playwright test front-end/e2e/specs/timers-macros-responsive.spec.js --project=smoke-chromium
```

Expected: PASS. For a genuine layout failure, retain the red assertion, make the smallest token-backed owning-code fix, rerun the focused case, then rerun the full file.

- [ ] **Step 5: Run Standard**

Run:

```bash
./node_modules/.bin/standard front-end/e2e/specs/timers-macros-responsive.spec.js playwright.config.js
```

Expected: exit 0 with no output.

- [ ] **Step 6: Commit**

```bash
git add front-end/e2e/specs/timers-macros-responsive.spec.js playwright.config.js front-end/src/timers front-end/src/macro front-end/assets/sass
git commit -m "[Codex design] Cover Timer and Macro responsive states"
```

Stage product directories only when changed.

---

### Task 4: Full regression gate, review, and PR

**Files:**
- Modify only for verified review findings: files already owned by Tasks 1–3
- Update execution ledger: `.superpowers/sdd/2026-11-29-theme-width-regression-3318/progress.md`

**Interfaces:**
- Consumes: both new responsive specs and the existing repository gates.
- Produces: a reviewed, merge-ready PR closing #3318.

- [ ] **Step 1: Run the complete browser regression gate**

Run:

```bash
yarn playwright test --project=smoke-chromium
```

Expected: every smoke test passes, including both new specs.

- [ ] **Step 2: Run front-end and design-system gates**

Run:

```bash
yarn jest --runInBand
make js-lint
make sass-lint
yarn token-diff
yarn contrast-check
yarn bootstrap-class-check
yarn build
go test ./...
```

Expected: all commands exit 0 with no changed snapshots or generated files. Record exact suite/test counts in the PR body.

- [ ] **Step 3: Verify branch hygiene**

Run:

```bash
git diff --check
git status --short
git log --oneline origin/main..HEAD
```

Expected: no whitespace errors; only `.codex/config.toml` remains user-owned/untracked; every branch commit starts with `[Codex design]`.

- [ ] **Step 4: Request one whole-branch review**

Review from the merge base through `HEAD`, with emphasis on route interception safety, matrix completeness, meaningful rendered assertions, runtime cost, and selector stability. Apply only findings supported by code and rerun the affected focused suite plus Standard.

- [ ] **Step 5: Push and open the PR**

Push `codex/3318-theme-width-regression` and create one PR titled:

```text
[Codex design] Add theme and width regression coverage
```

The body must summarize module/state coverage, calibration safety, exact verification counts, and include `Closes #3318`.

- [ ] **Step 6: Watch CI to merge-ready**

Inspect comments, mergeability, and every check. Fix only scoped, reproducible failures; push and re-watch until all checks pass, no actionable comments remain, and GitHub reports the PR mergeable.
