# Automated Accessibility Audit and WCAG 2.2 AA Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a CI-enforced axe accessibility matrix for every seeded reef-pi route and key interactive state, plus documented keyboard and WCAG 2.2 AA manual evidence for all seven guides.

**Architecture:** A pure policy module normalizes axe output and compares lower-impact findings with a checked-in allowlist, while serious/critical or unknown-impact findings always block. A shared seeded-screen catalog feeds both the existing UI-audit corpus and a dedicated serial `a11y-chromium` Playwright project; a separate keyboard suite and review document cover behavior axe cannot prove.

**Tech Stack:** React 18, Jest, Playwright 1.65, `@axe-core/playwright`, Node.js 22 in CI, GitHub Actions

**Spec:** `docs/superpowers/specs/2026-11-29-accessibility-audit-3317-design.md`

## Global Constraints

- Add only the approved `@axe-core/playwright` development dependency and keep `package-lock.json` synchronized for `npm ci`.
- Scan light, dark, actinic, and classic themes using the existing `reefpi.theme` persistence contract.
- Serious, critical, and missing/unknown-impact findings cannot be baselined.
- Never confirm a hardware-affecting action in accessibility tests.
- Use existing semantic tokens; add no raw hex literals.
- Preserve API schemas, calibration semantics, hardware behavior, and single-worker Playwright execution.
- Keep `.codex/config.toml` untracked and untouched.
- Every commit begins with `[Codex design]`.

## Review Focus

- Axe findings with `impact: null` must fail closed instead of disappearing from both policy buckets; Task 1 pins this with `partitionFindings` tests.
- Duplicate, reordered, newly observed, and resolved lower-impact baseline entries must produce deterministic new/stale results; Task 1 pins all four cases.
- Light theme has no `data-theme` attribute while named themes do; Task 3 asserts the settled DOM state before every scan.
- A capability, fixture, or selector regression must fail a named screen readiness assertion rather than silently reduce coverage; Tasks 2 and 3 pin the exact catalog and scan count.
- Menus and dialogs opened repeatedly across themes must close cleanly and return focus to their trigger; Task 4 exercises open/Escape/return loops for every relevant guide journey.

---

### Task 1: Accessibility finding policy and dependency

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `front-end/e2e/fixtures/accessibilityPolicy.js`
- Create: `front-end/e2e/fixtures/accessibilityPolicy.test.js`

**Interfaces:**
- Consumes: raw axe `violations[]` objects and checked-in baseline keys.
- Produces: `normalizeViolations(context, violations) -> AccessibilityFinding[]`, `findingKey(finding) -> string`, `partitionFindings(findings, baselineKeys) -> { blocking, matched, newLowerImpact, staleBaseline }`, and `sortFindings(findings) -> AccessibilityFinding[]`.

- [ ] **Step 1: Add the approved dependency and synchronized lock entry**

Add `@axe-core/playwright` under `devDependencies` at a version compatible with Playwright 1.65 and regenerate `package-lock.json` without adding another lockfile.

- [ ] **Step 2: Write failing policy tests**

Cover:

- one normalized record per axe node target with `{ screenId, stateId, theme, ruleId, impact, help, helpUrl, target }`;
- deterministic sorting independent of axe/node input order;
- serious and critical findings in `blocking` even if their key appears in the baseline;
- `impact: null` in `blocking`;
- moderate/minor matches, new entries, stale entries, and duplicate baseline keys;
- stable key separation by screen, state, theme, rule ID, and target.

- [ ] **Step 3: Run the policy test to verify RED**

Run: `yarn jest front-end/e2e/fixtures/accessibilityPolicy.test.js --runInBand`

Expected: FAIL because `accessibilityPolicy.js` does not exist.

- [ ] **Step 4: Implement the pure policy module**

Use the exact exported signatures from Interfaces. Treat only `minor` and `moderate` as baseline-eligible. Reject duplicate baseline keys with an explicit error rather than silently deduplicating them.

- [ ] **Step 5: Run focused tests and lint**

Run: `yarn jest front-end/e2e/fixtures/accessibilityPolicy.test.js --runInBand`

Run: `node node_modules/standard/bin/cmd.cjs front-end/e2e/fixtures/accessibilityPolicy.js front-end/e2e/fixtures/accessibilityPolicy.test.js`

Expected: PASS, with every policy branch covered.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json front-end/e2e/fixtures/accessibilityPolicy.js front-end/e2e/fixtures/accessibilityPolicy.test.js
git commit -m "[Codex design] Define accessibility audit policy"
```

### Task 2: Shared seeded-screen catalog

**Files:**
- Create: `front-end/e2e/fixtures/seededScreenCatalog.js`
- Create: `front-end/e2e/fixtures/seededScreenCatalog.test.js`
- Modify: `front-end/e2e/specs/ui-audit/seeded-corpus.spec.js`

**Interfaces:**
- Consumes: existing UI-audit navigation helpers, full-smoke seed, and misc route fixtures.
- Produces: `SEEDED_LANDING_SCREENS`, ordered records with `{ id, kind, route, tab?, expectedText }`; `REQUIRED_LANDING_SCREEN_IDS`; and catalog validation used by both suites.

- [ ] **Step 1: Write the failing catalog contract test**

Assert unique IDs and the exact required set:

`dashboard`, `configuration-settings`, `configuration-drivers`, `configuration-connectors`, `configuration-telemetry`, `configuration-authentication`, `configuration-errors`, `configuration-admin`, `configuration-about`, `equipment`, `timers`, `lighting`, `temperature`, `ato`, `ph`, `doser`, `macro`, `camera`, `journal`, and `manager`.

Assert every entry has a supported `kind` (`dashboard`, `configuration`, `module`, or `direct`), a route, and non-empty readiness text.

- [ ] **Step 2: Run the catalog test to verify RED**

Run: `yarn jest front-end/e2e/fixtures/seededScreenCatalog.test.js --runInBand`

Expected: FAIL because the catalog module does not exist.

- [ ] **Step 3: Implement the catalog and refactor the UI-audit corpus to consume it**

Keep navigation/capture behavior in the spec, but replace the repeated landing-screen calls with a dispatcher over `SEEDED_LANDING_SCREENS`. Preserve the mobile subset explicitly by filtering catalog IDs; do not reduce current desktop or mobile screenshots.

- [ ] **Step 4: Run catalog and existing UI-audit tests**

Run: `yarn jest front-end/e2e/fixtures/seededScreenCatalog.test.js front-end/e2e/fixtures/uiAudit.test.js --runInBand`

Run after building UI: `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/ui-audit/seeded-corpus.spec.js --project=ui-audit-chromium`

Expected: unit tests pass and the existing corpus captures the same named screens without readiness or artifact failures.

- [ ] **Step 5: Commit**

```bash
git add front-end/e2e/fixtures/seededScreenCatalog.js front-end/e2e/fixtures/seededScreenCatalog.test.js front-end/e2e/specs/ui-audit/seeded-corpus.spec.js
git commit -m "[Codex design] Share seeded accessibility screen catalog"
```

### Task 3: Axe runner, state matrix, and four-theme scans

**Files:**
- Create: `front-end/e2e/fixtures/accessibilityScan.js`
- Create: `front-end/e2e/fixtures/accessibilityScan.test.js`
- Create: `front-end/e2e/fixtures/accessibilityStates.js`
- Create: `front-end/e2e/fixtures/accessibilityStates.test.js`
- Create: `front-end/e2e/specs/accessibility/a11y.spec.js`
- Create: `front-end/e2e/accessibility/baseline.json`
- Modify: `playwright.config.js`
- Conditional remediation only when an axe failure proves it: the owning component and its colocated Jest test, with likely shared owners `front-end/design-system/ui_kits/reef-pi-app/primitives/Interaction.jsx`, `front-end/src/confirm.jsx`, `front-end/src/ph/calibration_wizard.jsx`, and `front-end/src/doser/calibration_modal.jsx`.

**Interfaces:**
- Consumes: Task 1 policy exports, Task 2 `SEEDED_LANDING_SCREENS`, full-smoke fixtures, existing page objects, and `baseline.json` as sorted finding keys.
- Produces: `THEMES = ['light', 'dark', 'actinic', 'classic']`, `ACCESSIBILITY_STATES`, `runAxeScan(page, context) -> Promise<AccessibilityFinding[]>`, `compareAccessibilityRun(findings, baseline)`, and deterministic `test-results/accessibility/axe-report.json`.

- [ ] **Step 1: Write failing runner and state-matrix tests**

Assert:

- `runAxeScan` passes supported WCAG A/AA tags to `AxeBuilder` and normalizes results through Task 1;
- the report writer creates parent directories, sorts records, and writes schema/version plus scan contexts;
- the state matrix has unique IDs for equipment, timer, macro, lighting, temperature, ATO, and pH edit forms; pH calibration; doser edit and calibration; and destructive confirmation;
- every state declares a readiness locator and a cleanup/close behavior;
- the total expected scan count is `(landing screens + interactive states) * 4`.

- [ ] **Step 2: Run focused tests to verify RED**

Run: `yarn jest front-end/e2e/fixtures/accessibilityScan.test.js front-end/e2e/fixtures/accessibilityStates.test.js --runInBand`

Expected: FAIL because the runner and state modules do not exist.

- [ ] **Step 3: Implement runner, state openers, report output, and Playwright project**

Add `a11y-chromium` with the existing authenticated setup, Chromium, serial worker behavior, and `test-results/accessibility/playwright` output. The spec must:

- seed full-smoke configuration and install camera/journal/manager fixtures;
- settle each theme (`light` means no `data-theme`; the others equal their name);
- assert readiness by named screen/state before scanning;
- attach contextual violation JSON to the failing Playwright test;
- write the aggregate report in `afterAll`, including on policy failure;
- fail on blocking findings or lower-impact baseline drift.

- [ ] **Step 4: Prove the gate fails on a controlled defect**

Inject a serious/critical accessible defect into test-owned page content before one isolated runner call and assert that policy rejects it; remove the injected content and assert the same scan path passes. Do not weaken production axe rules to manufacture the red case.

- [ ] **Step 5: Run the real matrix and remediate blocking findings test-first**

Run after building UI: `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/a11y.spec.js --project=a11y-chromium`

For every serious, critical, or unknown-impact result:

1. record its exact owner and selector in the execution ledger;
2. add a failing Jest or focused Playwright regression test in the owning component/state;
3. make the smallest semantic markup/focus/style fix;
4. rerun that regression and the affected axe scan.

No blocking finding may enter `baseline.json`. If remediation would change product or hardware semantics, stop and open a linked blocker instead of suppressing it.

- [ ] **Step 6: Establish and verify the lower-impact baseline**

Populate `baseline.json` only from normalized `minor` and `moderate` findings after all blocking fixes. Rerun the full matrix twice: the first pass establishes exact keys; the second must report zero blocking, zero new lower-impact, and zero stale baseline entries with identical JSON ordering.

- [ ] **Step 7: Run focused unit, Standard, and matrix checks**

Run: `yarn jest front-end/e2e/fixtures/accessibilityPolicy.test.js front-end/e2e/fixtures/accessibilityScan.test.js front-end/e2e/fixtures/accessibilityStates.test.js front-end/e2e/fixtures/seededScreenCatalog.test.js --runInBand`

Run: `node node_modules/standard/bin/cmd.cjs front-end/e2e/fixtures/accessibility*.js front-end/e2e/specs/accessibility/a11y.spec.js playwright.config.js`

Run: `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/a11y.spec.js --project=a11y-chromium`

Expected: all pass; report count equals the tested matrix and no serious/critical/unknown-impact record exists.

- [ ] **Step 8: Commit**

```bash
git add front-end/e2e/fixtures/accessibilityScan.js front-end/e2e/fixtures/accessibilityScan.test.js front-end/e2e/fixtures/accessibilityStates.js front-end/e2e/fixtures/accessibilityStates.test.js front-end/e2e/specs/accessibility/a11y.spec.js front-end/e2e/accessibility/baseline.json playwright.config.js front-end/src front-end/design-system/ui_kits/reef-pi-app
git commit -m "[Codex design] Audit seeded UI accessibility"
```

Before staging, inspect `git status` and stage only actual finding-driven component/test files; do not stage unrelated `front-end/src` paths or `.codex/config.toml`.

### Task 4: Keyboard journeys and manual WCAG evidence

**Files:**
- Create: `front-end/e2e/specs/accessibility/keyboard-guides.spec.js`
- Create: `docs/accessibility/wcag-2.2-aa-review-3317.md`
- Conditional remediation only when a journey proves it: the owning component, its colocated Jest test, and semantic token stylesheet if target size/focus visibility requires styling.

**Interfaces:**
- Consumes: the seven existing guide specs/page objects, Task 3 state openers, Chromium keyboard APIs, mobile viewport `{ width: 390, height: 844 }`, and reduced-motion emulation.
- Produces: seven named keyboard journeys and a dated evidence table distinguishing automated assertions from manual observation.

- [ ] **Step 1: Write failing keyboard/focus journey assertions**

Add one named journey per guide:

1. sign-in/dashboard/configuration shell navigation;
2. equipment actions, destructive confirm cancel, and trigger focus return;
3. temperature edit form order and cancel return;
4. ATO edit/actions order and return;
5. lighting profile/edit controls by keyboard;
6. pH calibration open, dialog traversal/Escape, and trigger return;
7. doser calibration open, dialog traversal/Escape, and trigger return.

Use `Tab`, `Shift+Tab`, `Enter`, `Space`, and `Escape`; do not substitute pointer clicks for the behavior under review.

- [ ] **Step 2: Add target-size and reduced-motion assertions**

At 390×844, measure each journey's primary controls and assert at least 44×44 unless the review document records a valid WCAG target-spacing exception. Emulate `prefers-reduced-motion: reduce`, open shell/menu/dialog transitions, and assert computed animation/transition behavior uses the existing reduced-motion contract.

- [ ] **Step 3: Run the keyboard suite to verify observed failures**

Run: `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/keyboard-guides.spec.js --project=a11y-chromium`

Expected: initial failures identify exact focus, target-size, or reduced-motion gaps; if all assertions pass immediately, preserve the passing evidence and do not manufacture production changes.

- [ ] **Step 4: Remediate each observed gap test-first**

For each failure, add the narrowest colocated component regression where practical, fix semantic order/focus restoration/tokenized sizing/reduced-motion styling, and rerun the single guide journey before the complete keyboard suite. Do not change workflow semantics or hardware actions.

- [ ] **Step 5: Perform and document the manual review**

Create the document with rows for all seven journeys and columns for route/state, keyboard reachability, focus order, visible focus/return, target size, reduced motion, evidence command, and result (`pass`, `fixed`, or `deferred`). Any deferral requires a linked issue; do not claim full WCAG certification.

- [ ] **Step 6: Run keyboard suite, affected unit tests, and axe matrix**

Run: `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/keyboard-guides.spec.js front-end/e2e/specs/accessibility/a11y.spec.js --project=a11y-chromium`

Run: `yarn jest --runInBand --findRelatedTests <each production file changed in this task>`

Expected: all automated evidence passes and the manual table has no unlinked deferred row.

- [ ] **Step 7: Commit**

```bash
git add front-end/e2e/specs/accessibility/keyboard-guides.spec.js docs/accessibility/wcag-2.2-aa-review-3317.md
git add <only finding-driven production files and their tests>
git commit -m "[Codex design] Verify keyboard accessibility journeys"
```

### Task 5: CI integration, verification, and PR shipment

**Files:**
- Modify: `package.json`
- Modify: `Makefile`
- Create: `.github/workflows/accessibility.yml`
- Review: all branch changes against `origin/main`

**Interfaces:**
- Consumes: Task 3 `a11y-chromium` project/report and Task 4 keyboard suite/evidence document.
- Produces: `npm run a11y`, `make a11y`, an Accessibility CI check, retained failure artifacts, and a PR closing #3317.

- [ ] **Step 1: Add runnable package and Make targets**

Add `a11y` to run both accessibility specs in the `a11y-chromium` project. Add `.PHONY: a11y` and `a11y: npm run a11y` to `Makefile`.

- [ ] **Step 2: Add the dedicated workflow**

Trigger on frontend JS/JSX, CSS/SCSS, CSV translations, `playwright.config.js`, package manifests, Makefile, and the workflow. Use Node 22 and the repository's current Go version; run install, Chromium install, Go/UI builds, and `make a11y`. Upload `test-results/accessibility`, `playwright-report`, and relevant Playwright output with `if: always()`.

- [ ] **Step 3: Run focused accessibility verification**

Run independently:

- `yarn jest front-end/e2e/fixtures/accessibilityPolicy.test.js front-end/e2e/fixtures/accessibilityScan.test.js front-end/e2e/fixtures/accessibilityStates.test.js front-end/e2e/fixtures/seededScreenCatalog.test.js --runInBand`
- `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility --project=a11y-chromium`
- `node node_modules/@playwright/test/cli.js test front-end/e2e/specs/ui-audit/seeded-corpus.spec.js --project=ui-audit-chromium`
- `yarn build`
- `git diff --check origin/main...HEAD`

Expected: all pass; accessibility report is deterministic and no generated screenshot/source artifact is unexpectedly modified.

- [ ] **Step 4: Run full frontend gates**

Run: `yarn js-lint`

Run: `yarn sass-lint`

Run: `yarn token-diff`

Run: `yarn contrast-check`

Run: `yarn bootstrap-class-check`

Run: `yarn jest-update-snapshot --runInBand`

Run: `node node_modules/@playwright/test/cli.js test --project=smoke-chromium`

Expected: every gate passes with no unrelated snapshot or generated-file changes.

- [ ] **Step 5: Review branch hygiene and requirements**

Confirm:

- every commit starts with `[Codex design]`;
- dependency and package lock agree under `npm ci` in CI;
- every catalog/state entry was scanned four times;
- baseline contains only minor/moderate findings and is sorted/unique;
- the manual document covers all seven guides without an unlinked deferral;
- `.codex/config.toml` remains untracked.

- [ ] **Step 6: Commit CI integration**

```bash
git add package.json Makefile .github/workflows/accessibility.yml
git commit -m "[Codex design] Enforce accessibility checks in CI"
```

- [ ] **Step 7: Push, create the PR, and watch CI**

Push `codex/3317-accessibility-audit` and create a PR titled `[Codex design] Add automated accessibility checks` that closes #3317. Include scan/state/theme counts, baseline counts by impact, serious/critical remediation, seven-guide manual evidence, exact verification commands, limitations, and artifact paths.

Run: `gh pr checks --watch`

Expected: all required checks pass and the PR is mergeable before handoff.
