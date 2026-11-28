# Configuration Sub-pages #3311 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve GitHub issue #3311 by making Errors, Admin, About, and Display responsive, token-driven, and explicit about consequential request state without changing backend behavior.

**Architecture:** Retain the existing configuration routes, class components, Redux thunks, Dialog-backed confirmation, and design-system primitives. Add page-local mutation state and configuration-specific Sass classes; use `ControllerSummary` for About and a focused ID-to-module formatter for Errors. Browser coverage adds a dedicated theme/width matrix while existing configuration and smoke journeys remain the regression baseline.

**Tech Stack:** React class components, Redux/Redux Thunk, i18next CSV translations, Sass, Jest/jsdom/Testing Library, Playwright, Vite, existing reef-pi design-system primitives.

**Spec:** `docs/superpowers/specs/2026-11-28-configuration-subpages-3311-design.md`

## Global Constraints

- Do not change backend APIs, endpoint behavior, persistence, authentication, or hardware behavior.
- Do not touch Connectors, Drivers, Telemetry, or Instances; issue #3312 owns them.
- Use existing primitives and semantic `var(--reefpi-*)` tokens; add no raw colors, fonts, gradients, dependencies, or new generic async-action framework.
- Keep all interactive targets at least 44px, preserve visible focus, and add polite atomic status text for asynchronous actions.
- Confirmation cancellation is neutral and must not produce an unhandled rejection or failure message.
- Keep new English copy sentence case and synchronize blank fallback rows into every other locale; translations themselves belong to #3316.
- No feature flag. One issue and one PR; every commit and the PR title use `[Codex design]`.
- Preserve the user-owned untracked `.codex/config.toml`.

## Review Focus

- Missing or unfamiliar error IDs: render an understandable fallback source and never throw, pinned by Task 1.
- HTTP and network failures resolve the existing thunk promise as `undefined`: show failure rather than success, pinned by Tasks 1, 2, and 4.
- Confirmation rejection from Cancel, Escape, or backdrop: leave state idle without unhandled rejection, pinned by Tasks 1 and 2.
- Rapid brightness changes complete out of order: only the newest request may set the visible result, pinned by Task 4.
- A request completes after its route unmounts: do not call `setState`, pinned by Tasks 2 and 4.

---

### Task 1: Readable Errors and trustworthy clearing

**Files:**
- Modify: `front-end/src/configuration/errors.jsx`
- Modify: `front-end/src/configuration/configuration.test.js`
- Modify: `front-end/assets/sass/_core-pages.scss`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: `errors: Array<{ id?: string, time?: string, message?: string, count?: number }>` and existing `fetch()`, `delete(id)`, and `clear()` props whose mutation calls return dispatch promises.
- Produces: exported `errorModuleLabel(id)` returning a display string; `RawErrors` with `deletingId`, `clearState`, and `clearMessage` local state; semantic error rows and a confirmed clear-all workflow.

- [ ] **Step 1: Write failing module/list tests**

Extend `configuration.test.js` with assertions that `errorModuleLabel` maps `alert:`, `ato-`, `tc-`, `ph-`, camera, telemetry, driver, and health sources; an unknown hyphenated ID becomes a sentence-cased fallback; and missing IDs return the translated unknown-source value. Render populated rows and assert explicit Time, Module, and Message semantics, preserved repeat count and alert badge, wrapped source/message classes, and a dismiss button whose accessible name includes the derived module.

- [ ] **Step 2: Write failing empty and clear-state tests**

Use Testing Library with deferred promises to prove an empty list renders localized `No errors recorded` copy and disables/omits clear-all; confirmed clearing announces `Clearing errors…`, prevents a second call, then announces success for a truthy dispatched action and failure for `undefined`; rejected confirmation leaves the component idle and does not call `clear`.

- [ ] **Step 3: Run the focused suite and verify RED**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js --runInBand`

Expected: FAIL because the formatter, semantic list, confirmation, and request states do not exist.

- [ ] **Step 4: Implement the Errors experience**

Export `errorModuleLabel(id)` from `errors.jsx` with known-prefix mapping and a safe sentence-case fallback. Convert the page to `reefpi-core-page`/`reefpi-section-card` markup with a labeled list, token badges, explicit dismiss buttons, and the shared `EmptyState`. Implement `handleClear()` as confirmation followed by the existing `clear()` promise; set pending/success/failure status from its truthy/`undefined` result and catch cancellation without changing status. Track `deletingId` for individual dismissal so repeated clicks are ignored.

Add the associated error-list, metadata, badge, toolbar, and mobile stack rules to `_core-pages.scss`. Add English headings, source labels, empty copy, accessible dismiss copy, confirmation text, and clear pending/result keys, then run `rtk yarn translations:sync` for locale fallback rows.

- [ ] **Step 5: Run focused validation and verify GREEN**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js --runInBand`

Expected: PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 6: Commit**

Commit: `[Codex design] Make configuration errors readable`

### Task 2: Grouped Admin actions with consequence and result states

**Files:**
- Modify: `front-end/src/configuration/admin.jsx`
- Modify: `front-end/src/configuration/admin.test.js`
- Modify: `front-end/src/configuration/configuration.test.js`
- Modify: `front-end/assets/sass/_core-pages.scss`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: existing `reload()`, `reboot()`, `powerOff()`, `dbImport(formData)`, and `upgrade(version)` props returning dispatch promises; `SignIn.logout()`; Dialog-backed `confirm(message, options)`.
- Produces: `runConfirmedAction({ key, title, description, confirmLabel, request })` and `runAction(key, request)` methods; local `{ activeAction, actionPhase, actionMessage }` state shared by Admin mutations; grouped section markup and one polite status region.

- [ ] **Step 1: Write failing hierarchy and consequence tests**

In `admin.test.js`, render `RawAdmin` and assert Account, Controller service, System power, Database, and Software update sections; consequence text for reload, reboot, power off, database replacement, and installation; a 44px-capable download action; labeled file/version inputs; selected database filename; and sentence-case labels.

- [ ] **Step 2: Write failing confirmation and request-state tests**

Test action-specific confirmation title, description, and confirm label for reload, reboot, power off, database import, and upgrade. For each state class, assert confirmation cancellation is neutral; a deferred request disables every mutation action and announces the correct pending copy; a truthy dispatch result announces success; `undefined` announces failure; missing file/version validation makes no request; and `componentWillUnmount()` prevents late promise completion from calling `setState`.

- [ ] **Step 3: Run Admin suites and verify RED**

Run: `rtk yarn jest front-end/src/configuration/admin.test.js front-end/src/configuration/configuration.test.js --runInBand`

Expected: FAIL because Admin is ungrouped and shows success before requests settle.

- [ ] **Step 4: Implement grouped Admin mutations**

Add `runAction(key, request)` to set one active pending mutation, await `Promise.resolve(request())`, interpret a truthy result as success and `undefined` as failure, and skip state updates after unmount. Add `runConfirmedAction(options)` to await the existing Dialog-backed confirmation and swallow cancellation. Route reload, reboot, power off, database import, and upgrade through these methods; retain sign out and the database download endpoint.

Render the five semantic sections with explicit descriptions, disabled mutation actions while any request is pending, selected-file feedback, and one `role='status' aria-live='polite' aria-atomic='true'` result region. Add responsive action-card, file-control, download-link, status, and single-column mobile rules to `_core-pages.scss`.

Add action-specific English confirmation, consequence, pending, success, and failure keys; normalize touched labels to sentence case; synchronize locale fallback rows.

- [ ] **Step 5: Run focused validation and verify GREEN**

Run: `rtk yarn jest front-end/src/configuration/admin.test.js front-end/src/configuration/configuration.test.js --runInBand`

Expected: PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 6: Commit**

Commit: `[Codex design] Clarify administrative actions`

### Task 3: About as a controller summary

**Files:**
- Modify: `front-end/src/configuration/about.jsx`
- Modify: `front-end/src/configuration/configuration.test.js`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: `ControllerSummary({ sections })` and existing `info` values `version`, `current_time`, `uptime`, `ip`, and `model`.
- Produces: Product and Controller status summary sections with link nodes and safe em-dash fallbacks; the existing 30-minute refresh timer remains unchanged.

- [ ] **Step 1: Write failing About summary tests**

Update `configuration.test.js` to assert two `.reefpi-controller-summary__section` elements named Product and Controller status; Product contains Version, Website, GitHub, and copyright with correct link destinations; Controller status contains Current time, Uptime, IP address, and Raspberry Pi; missing values render em dashes rather than `undefined`; and timer cleanup still uses the recorded interval ID.

- [ ] **Step 2: Run the focused suite and verify RED**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js --runInBand`

Expected: FAIL because About still uses bespoke lists and inline styles.

- [ ] **Step 3: Implement the About summary**

Import `ControllerSummary`, build Product and Controller status `sections`, and pass links as item values. Wrap it in the core page vocabulary, remove every About inline style, preserve the existing refresh interval and cleanup, and let `ControllerSummary` render missing values as em dashes.

Add English section/item keys for Product, GitHub, copyright, Controller status, IP address, and Raspberry Pi; synchronize locale fallback rows.

- [ ] **Step 4: Run focused validation and verify GREEN**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js --runInBand`

Expected: PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 5: Commit**

Commit: `[Codex design] Summarize controller information`

### Task 4: Honest Display controls and inline-style removal

**Files:**
- Modify: `front-end/src/configuration/display.jsx`
- Modify: `front-end/src/configuration/settings.jsx`
- Modify: `front-end/src/configuration/configuration.test.js`
- Modify: `front-end/src/redux/actions/display.test.js`
- Modify: `front-end/assets/sass/_core-pages.scss`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: `fetchDisplay()`, `switchDisplay(on)`, and `setBrightness(value)` dispatch promises; `config: { on?: boolean, brightness?: number }`.
- Produces: `RawDisplay` local request state `{ togglePhase, toggleMessage, brightnessPhase, brightnessMessage }`; a monotonically increasing `brightnessRequestId`; `mapDispatchToProps.switchDisplay(on)` that forwards `on`; token classes replacing inline layout in Display and Settings.

- [ ] **Step 1: Write failing toggle and endpoint tests**

Update the RawDisplay tests to assert the current boolean is passed to `switchDisplay(on)`, a pending toggle is disabled and cannot duplicate, success waits for the request before `fetchDisplay`, and `undefined` produces failure. Add a display action test proving `switchDisplay(true)` posts to `/api/display/off` while the existing false test proves `/api/display/on`.

- [ ] **Step 2: Write failing brightness, lifecycle, and style tests**

Use two deferred brightness promises resolved in reverse order and assert only the newest request updates the visible status. Assert missing/empty display config remains safe, the slider has an associated label plus numeric output, and late toggle/brightness completion after `componentWillUnmount()` does not call `setState`. Assert Display, Settings address/protocol, and Settings health wrappers use named classes and no source-level `style={{...}}` remains in the five issue files.

- [ ] **Step 3: Run focused suites and verify RED**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js front-end/src/redux/actions/display.test.js --runInBand`

Expected: FAIL because the mapper drops `on`, requests are fire-and-forget, and inline layouts remain.

- [ ] **Step 4: Implement Display request state**

Forward `on` in `mapDispatchToProps`. Make `handleToggle()` ignore duplicate pending work, announce turning on/off, await `switchDisplay(this.state.on)`, treat truthy/`undefined` results as success/failure, and refresh only after success. Make `handleSetBrightness(event)` update the numeric value immediately, start a sequenced request, and allow only the latest request ID to publish success/failure. Guard all asynchronous state writes after unmount.

Render an explicit On/Off state, toggle action, labeled range with numeric output, and separate polite status text for toggle/brightness. Preserve the 0–255 range and existing endpoints.

- [ ] **Step 5: Replace Display and Settings inline layouts**

Add configuration classes for the Display panel, state/actions, slider row, range, and statuses. In Settings, replace the address wrapper, protocol segmented group/button geometry, and health wrapper inline styles with named classes. Keep protocol selection, validation, section grouping, and save behavior unchanged.

Add English Display state and request keys, synchronize locale fallback rows, and verify this command produces no matches:

Run: `rtk rg -n "style=\\{\\{" front-end/src/configuration/about.jsx front-end/src/configuration/errors.jsx front-end/src/configuration/admin.jsx front-end/src/configuration/display.jsx front-end/src/configuration/settings.jsx`

Expected: no output.

- [ ] **Step 6: Run focused validation and verify GREEN**

Run: `rtk yarn jest front-end/src/configuration/configuration.test.js front-end/src/redux/actions/display.test.js --runInBand`

Expected: PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 7: Commit**

Commit: `[Codex design] Make Display requests explicit`

### Task 5: Configuration browser and responsive coverage

**Files:**
- Modify: `front-end/e2e/specs/configuration-tabs.spec.js`
- Create: `front-end/e2e/specs/configuration-subpages-responsive.spec.js`

**Interfaces:**
- Consumes: configuration routes and accessible names/status/classes produced by Tasks 1–4; Playwright request fixture and theme storage contract.
- Produces: focused behavior coverage plus a four-theme matrix at `{ width: 1440, height: 900 }` and `{ width: 390, height: 844 }`.

- [ ] **Step 1: Extend the configuration route assertions**

Update `configuration-tabs.spec.js` expectations for sentence-case copy and new headings. Stub a representative `/api/errors` GET response with known and unknown IDs; assert Time/Module/Message rows, repeat count, accessible dismiss label, and no empty state. Assert Admin section headings/consequence copy and About Product/Controller status content without invoking dangerous actions.

- [ ] **Step 2: Add the theme and width matrix**

Create `configuration-subpages-responsive.spec.js` with `THEMES = ['light', 'dark', 'actinic', 'classic']` and the two required viewports. Seed configuration, stub errors, augment GET `/api/settings` with `display: true`, and stub GET `/api/display` with `{ on: true, brightness: 128 }`. For Errors, Admin, About, and Settings/Display at every combination, assert the expected landmark/heading, `scrollWidth === clientWidth`, long content wrapping within the viewport, and representative action height/width at least 44px. Emulate reduced motion and verify the selected theme attribute contract.

- [ ] **Step 3: Run focused Playwright coverage**

Run: `rtk /home/ranjib/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node node_modules/playwright/cli.js test --project=smoke-chromium front-end/e2e/specs/configuration-tabs.spec.js front-end/e2e/specs/configuration-subpages-responsive.spec.js`

Expected: setup plus all selected tests PASS with no page errors or failed HTTP responses.

- [ ] **Step 4: Commit**

Commit: `[Codex design] Cover configuration sub-pages`

### Task 6: Full verification and delivery

**Files:**
- Verify only; modify production/test files only to fix demonstrated failures.

**Interfaces:**
- Consumes: complete Tasks 1–5.
- Produces: a clean, reviewed `codex/3311-configuration-subpages` branch and one non-draft PR closing #3311.

- [ ] **Step 1: Run focused and static gates**

Run separately: focused configuration Jest suites; `rtk yarn js-lint`; `rtk yarn sass-lint`; `rtk yarn translations:chk`; `rtk yarn token-diff`; `rtk yarn contrast-check`; `rtk yarn font-policy-check`; `rtk yarn bootstrap-class-check`; `rtk yarn build`; and `rtk git diff --check origin/main...HEAD`.

Expected: all exit 0; build may emit only pre-existing Sass deprecation warnings.

- [ ] **Step 2: Run complete automated coverage**

Run: `rtk yarn test`

Run: `rtk yarn smoke`

Expected: every Jest suite and every smoke-chromium test passes.

- [ ] **Step 3: Review the whole branch**

Review `origin/main...HEAD` against the spec and Review Focus. Confirm no API or backend changes, no raw colors, no feature flag, no unrelated files, no inline styles in the five issue files, no generic confirmation copy for Admin/Clear all, no false success from `undefined`, and no staged `.codex/config.toml`. Because Native execution is already selected and delegation is disabled, record this as a structured self-review.

- [ ] **Step 4: Push and open the PR**

Push `codex/3311-configuration-subpages` and open a non-draft `[Codex design]` PR against `main` that closes #3311, lists exact verification results, and summarizes the Display argument fix and absence of backend changes.

