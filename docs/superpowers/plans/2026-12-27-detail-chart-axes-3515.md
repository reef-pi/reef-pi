# Detail Chart Axes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make ATO, temperature, and pH detail charts readable without hover while preserving dashboard charts and data semantics.

**Architecture:** Add pure range/format helpers and a shared detail-chart wrapper over the existing range selector and sparkline. Extend Sparkline through opt-in props only, then replace the three duplicated detail implementations without changing dashboard callers.

**Tech Stack:** React 19, Jest/jsdom, custom SVG, Playwright, Sass design tokens.

**Spec:** `docs/superpowers/specs/2026-12-27-detail-chart-axes-3515-design.md`

## Global Constraints

- No new dependency, backend/API, retention, dashboard, or controller-setting changes.
- No raw color literals; use existing `var(--reefpi-*)` tokens.
- Preserve five ranges (`1h`, `6h`, `1d`, `7d`, `30d`) and local timezone conventions.
- Keep every range target at least 44px and maintain keyboard/touch operation.
- Write each behavior test first and observe the expected failure before implementation.

## Review Focus

- A sparse series must remain positioned inside the full selected time window rather than stretching to fill it.
- A constant or single-point series must show its real value without a forced-zero Y domain.
- Day/month boundaries must remain unambiguous on ticks and in the tooltip.
- Malformed/missing values must not generate invalid SVG geometry or suppress valid points.
- Default Sparkline/dashboard rendering must remain unchanged when detail props are absent.

---

### Task 1: Range and formatting contracts

**Files:**
- Create: `front-end/design-system/ui_kits/reef-pi-app/primitives/timeSeries.js`
- Create: `front-end/design-system/ui_kits/reef-pi-app/primitives/timeSeries.test.js`

**Interfaces:**
- Produces: `RANGE_MS`, `rangeWindow(range, now)`, `filterSeries(points, domain)`, `timeTicks(domain, range, count)`, `formatTimeTick(epoch, range, domain)`, `formatTimeExtent(domain, range)`, and `formatSeriesPoint(point, unit)`.

- [ ] Write literal, table-driven tests for all five domains, invalid fallback, sparse filtering, date/month transitions, and full tooltip output.
- [ ] Run `npm run jest -- front-end/design-system/ui_kits/reef-pi-app/primitives/timeSeries.test.js --runInBand` and confirm missing-module/export failures.
- [ ] Implement the minimal pure helpers using local `Date`/`Intl.DateTimeFormat` conventions.
- [ ] Re-run the focused test and confirm it passes.

### Task 2: Opt-in axes and accessible interaction

**Files:**
- Modify: `front-end/design-system/ui_kits/reef-pi-app/primitives/Sparkline.jsx`
- Modify: `front-end/design-system/ui_kits/reef-pi-app/primitives/Sparkline.test.js`
- Modify: `front-end/design-system/ui_kits/reef-pi-app/primitives/RangeSelector.jsx`
- Modify: `front-end/design-system/ui_kits/reef-pi-app/primitives/RangeSelector.test.js`

**Interfaces:**
- Consumes: Task 1 formatters/ticks.
- Produces: optional Sparkline props `axes`, `xDomain`, `range`, `unit`, and `ariaLabel`; visible range-selector focus.

- [ ] Add failing tests for axes/unit labels, full tooltip text, constant data, full-domain projection, touch/pointer activation, visible radio focus, and unchanged axis-off markup.
- [ ] Run the two primitive test files and confirm the new assertions fail for the missing behavior.
- [ ] Implement opt-in plot padding, axes/ticks, full-domain projection, touch-safe pointer handling, accessible naming, and visible range focus.
- [ ] Re-run the primitive tests and refactor only while green.

### Task 3: Shared detail chart and three routes

**Files:**
- Create: `front-end/design-system/ui_kits/reef-pi-app/primitives/DetailChart.jsx`
- Create: `front-end/design-system/ui_kits/reef-pi-app/primitives/DetailChart.test.js`
- Modify: `front-end/src/ato/main.jsx`
- Modify: `front-end/src/ato/main.test.js`
- Modify: `front-end/src/temperature/main.jsx`
- Modify: `front-end/src/temperature/temperature.test.js`
- Modify: `front-end/src/ph/main.jsx`
- Modify: `front-end/src/ph/ph.test.js`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `DetailChart({ points, unit, label, scope, band, emptyMessage })` and pH history merge behavior.

- [ ] Add failing tests for visible default extent/unit, all five controlled selections, empty/malformed/sparse data, route-specific units, and pH current-over-rollup precedence.
- [ ] Run focused primitive and route tests and confirm the expected failures.
- [ ] Implement the shared wrapper and replace the three duplicated detail chart blocks.
- [ ] Re-run focused tests and keep dashboard callers untouched.

### Task 4: Browser regressions and evidence

**Files:**
- Create: `front-end/e2e/specs/detail-chart-axes.spec.js`
- Modify: `playwright.config.js`
- Create: `docs/images/issue-3515/chart-before-desktop.png`
- Create: `docs/images/issue-3515/chart-before-mobile.png`
- Create: `docs/images/issue-3515/chart-after-desktop.png`
- Create: `docs/images/issue-3515/chart-after-mobile.png`

**Interfaces:**
- Consumes: shipped route/component behavior.
- Produces: browser regression coverage and reviewable synthetic evidence.

- [ ] Add browser assertions for five ranges on all three pages, desktop/mobile/landscape overflow, keyboard focus, touch, themes, full tooltip, and no dashboard axes.
- [ ] Run the browser spec and confirm it fails against the pre-fix behavior if the synthetic daemon starts; otherwise record the startup blocker and exercise an isolated synthetic page.
- [ ] Capture matched before/after synthetic screenshots at desktop and mobile widths.
- [ ] Run the browser spec again and confirm the shipped entry point when the environment permits.

### Task 5: Full verification and PR

**Files:**
- Modify only files required by failures attributable to this branch.

**Interfaces:**
- Produces: one reviewed branch/PR closing issue #3515.

- [ ] Run focused Jest tests, full Jest suite, `npm run js-lint`, `npm run sass-lint`, `npm run build`, token/contrast checks, and applicable Playwright projects.
- [ ] Inspect screenshots at desktop/mobile sizes and check light/dark/actinic/classic contrast and overflow.
- [ ] Run `git diff --check`, review the diff against every acceptance item, and verify `.playwright-mcp/` remains untouched.
- [ ] Commit with `[Codex design]`, push the feature branch, and open one PR against `main` with `Closes #3515`; do not merge.
