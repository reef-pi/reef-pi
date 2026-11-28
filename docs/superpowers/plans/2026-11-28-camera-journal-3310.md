# Camera and Journal Consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Journal records readable outside edit mode and give Camera deterministic loading, error, retry, and capture feedback while preserving existing APIs and operational controls.

**Architecture:** Journal becomes a standard `Collapsible` view child plus final edit-form child: the view combines a Redux-backed summary with the existing chart and Add Entry control. Camera keeps the existing Redux transport but wraps its image-list and capture thunks with route-specific lifecycle actions stored under `state.camera`; route components render those states with token-based classes.

**Tech Stack:** React 19 class/function components, Redux + redux-thunk, Formik, i18next CSV catalogs, Sass tokens, Jest/jsdom, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-camera-journal-3310-design.md`

## Global Constraints

- Do not change Camera or Journal backend endpoints, schemas, payloads, storage, polling intervals, or hardware behavior.
- Do not add a generic request-state framework or alter shared API transport behavior.
- Use existing `ControllerSummary`, `Collapsible`, `List`, `Button`, and form primitives.
- Use only `var(--reefpi-*)` tokens in new styling; add no raw color literals, fonts, gradients, or emoji.
- Interactive controls must remain at least 44px and keyboard operable.
- Preserve light, dark, actinic, and classic behavior at 1440px and 390px.
- Preserve translated empty-state copy from #3327 and synchronize every new English key to all locale CSVs.
- One issue and one PR; commits and PR title use the `[Codex design]` prefix.

## Review Focus

- `journal_usage[id]` missing, malformed, or lacking `historical`: summary renders a stable empty state and never throws; pinned in Task 1.
- Multiple entries with zero values, identical timestamps, or empty comments: all valid values remain visible, labels stay unique, and empty comments add no separator; pinned in Task 1.
- Image refresh fails after an earlier successful load: existing gallery data remains visible while retry feedback appears; pinned in Tasks 2 and 3.
- Capture succeeds but image-list or latest-image refresh fails: capture finishes in error/retry state rather than claiming success; pinned in Task 2.
- Repeated Retry or Capture activation while pending: the action remains disabled and does not create duplicate requests; pinned in Task 3.

---

### Task 1: Journal summary and separate editing

**Files:**
- Create: `front-end/src/journal/journal_summary.jsx`
- Create: `front-end/src/journal/journal_summary.test.js`
- Modify: `front-end/src/journal/journal.jsx`
- Modify: `front-end/src/journal/journal.test.js`
- Modify: `front-end/src/journal/main.jsx`
- Modify: `front-end/src/journal/main.test.js`
- Modify: `front-end/src/journal/edit_journal.jsx`
- Modify: `front-end/src/journal/edit_journal.test.js`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: `journal_usage[journal.id]` shaped as `{ historical?: Array<{ value, timestamp, comment? }> }`; existing `Chart`, `EntryForm`, `JournalForm`, `Collapsible`, and `ControllerSummary`.
- Produces: default connected `JournalSummary({ journal })`; named `RawJournalSummary({ journal, readings })`; `Journal({ config })` as view-only summary/chart/Add Entry content; `RawJournalMain.handleUpdate(id, values)`; editor `onCancel()` support.

- [ ] **Step 1: Write failing `JournalSummary` tests**

Add tests named `orders the latest three entries without mutating usage`, `preserves zero values and omits blank comments`, and `handles missing or malformed usage`. Assert Details shows unit/description; entries are newest-first and limited to three; each label is uniquely numbered; values include the API timestamp, value, and unit; comments appear only when non-empty; and undefined, null, non-array `historical`, or a missing unit never throws.

- [ ] **Step 2: Write failing Journal row/editor tests**

Extend `main.test.js` to assert each row has `separateEdit`, `overflowActions`, `Actions for <name>`, a standard name/unit title, view-only `Journal` first, and `JournalForm` last. Assert submitting the final form calls `update(id, { name, description, unit })`. Extend `journal.test.js` to prove summary, chart, and Add Entry remain in view while update-form dispatches are gone. Extend `edit_journal.test.js` to prove a secondary `type="button"` Cancel invokes `onCancel` without submitting and the old edit-time usage fetch is removed.

- [ ] **Step 3: Run focused Journal tests and verify RED**

Run: `rtk yarn jest front-end/src/journal/journal_summary.test.js front-end/src/journal/main.test.js front-end/src/journal/journal.test.js front-end/src/journal/edit_journal.test.js --runInBand`

Expected: FAIL because `journal_summary.jsx`, separate row props, main-owned updates, and Cancel do not exist.

- [ ] **Step 4: Implement `RawJournalSummary({ journal, readings })` and connected `JournalSummary({ journal })`**

Render `ControllerSummary` Details and Recent entries sections. Normalize `readings?.historical` to an array, copy before sorting by `ParseTimestamp(timestamp)` descending, retain stable source order for equally valid/invalid timestamps, slice three, preserve numeric zero, and format uniquely numbered entry labels with timestamp/value/unit/comment in the value. Use translated fallbacks for missing unit, description, and entries.

- [ ] **Step 5: Separate Journal view and edit responsibilities**

Make `Journal({ config })` render `JournalSummary`, `Chart`, and Add Entry only; keep `recordJournal` plus usage refresh unchanged. In `main.jsx`, add `handleUpdate(id, values)`, standard title markup, accessible actions, `Journal` as the first child, and `JournalForm data={journal}` as the final child with an ID-bound submit callback. In `edit_journal.jsx`, remove its usage-fetch effect and add Cancel before Save using `reefpi-controller-form__actions`.

- [ ] **Step 6: Synchronize Journal translations and verify GREEN**

Add English keys for actions, details, recent entries, numbered entry, no entries, and not-configured fallbacks, then run `rtk yarn translations:sync`.

Run: `rtk yarn jest front-end/src/journal/journal_summary.test.js front-end/src/journal/main.test.js front-end/src/journal/journal.test.js front-end/src/journal/edit_journal.test.js --runInBand`

Expected: all focused Journal suites PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 7: Commit**

Run: `rtk git add front-end/src/journal front-end/assets/translations`

Run: `rtk git commit -m "[Codex design] Separate Journal summary and editing"`

### Task 2: Camera request lifecycle state

**Files:**
- Modify: `front-end/src/redux/actions/camera.js`
- Modify: `front-end/src/redux/actions/camera.test.js`
- Modify: `front-end/src/redux/state.js`
- Modify: `front-end/src/redux/reducer.js`
- Modify: `front-end/src/redux/reducer.test.js`

**Interfaces:**
- Consumes: existing `getAction`/`postAction` thunks, whose resolved dispatch action identifies success without changing shared transport.
- Produces: Camera state fields `imagesStatus`, `imagesError`, `captureStatus`, `captureError`; lifecycle creators `imagesLoading()`, `imagesFailed()`, `captureLoading()`, `captureSucceeded()`, `captureFailed()`; `listImages()` and `takeImage()` wrapper thunks returning their final dispatched result.

- [ ] **Step 1: Write failing action tests**

Assert `listImages()` dispatches loading then `IMAGES_LOADED` on success and loading then failure on HTTP or network failure. Assert `takeImage()` dispatches capture loading, shoots once, refreshes images and latest on success, then succeeds only after both refreshes succeed. Assert either refresh failure produces capture failure and repeated thunk dispatches do not mutate prior payload objects.

- [ ] **Step 2: Write failing state/reducer tests**

Assert initial Camera statuses are `idle` with null errors. Assert loading/failure/success transitions preserve existing images/config/latest, `IMAGES_LOADED` sets `imagesStatus: 'ready'`, capture transitions do not alter gallery data, and all updates leave the prior nested Camera object unchanged.

- [ ] **Step 3: Run focused Redux tests and verify RED**

Run: `rtk yarn jest front-end/src/redux/actions/camera.test.js front-end/src/redux/reducer.test.js --runInBand`

Expected: FAIL because Camera lifecycle creators, wrapper thunks, and state fields do not exist.

- [ ] **Step 4: Implement Camera lifecycle actions and wrapper thunks**

Wrap only Camera image/capture requests. Classify a request as successful only when its resolved action has the expected success type; dispatch the matching failure otherwise. `takeImage()` must keep capture pending through `/shoot`, `listImages()`, and `getLatestImage()`, then dispatch success only when all three phases succeed. Preserve existing exported config/latest/image action creators and endpoints.

- [ ] **Step 5: Implement initial state and reducer transitions**

Add the four fields to `createInitialState().camera`. Handle image and capture lifecycle types with `updateCamera`, preserving cached data and immutability. Store a generic truthy error marker; translated user copy remains a presentation concern.

- [ ] **Step 6: Run focused Redux tests and verify GREEN**

Run: `rtk yarn jest front-end/src/redux/actions/camera.test.js front-end/src/redux/reducer.test.js --runInBand`

Expected: both suites PASS, including HTTP/network and partial-refresh failures.

- [ ] **Step 7: Commit**

Run: `rtk git add front-end/src/redux/actions/camera.js front-end/src/redux/actions/camera.test.js front-end/src/redux/state.js front-end/src/redux/reducer.js front-end/src/redux/reducer.test.js`

Run: `rtk git commit -m "[Codex design] Track Camera request states"`

### Task 3: Camera action bar, state surfaces, and token classes

**Files:**
- Modify: `front-end/src/camera/main.jsx`
- Modify: `front-end/src/camera/capture.jsx`
- Modify: `front-end/src/camera/config.jsx`
- Modify: `front-end/src/camera/camera.test.js`
- Modify: `front-end/assets/sass/_core-pages.scss`
- Modify: `front-end/assets/translations/en.csv`
- Modify mechanically: `front-end/assets/translations/{de,es,fa,fr,hi,it,nl,pt,pt-BR,zh}.csv`

**Interfaces:**
- Consumes: Task 2 Camera state fields and thunks.
- Produces: `RawCapture({ status, error, onCapture })` as an action/status control; `RawCamera` gallery-state renderer and retry handlers; `reefpi-camera*` route classes and stable test IDs for actions/states.

- [ ] **Step 1: Write failing Camera component tests**

Assert idle/loading with no images renders a polite loading state; ready empty renders translated `EmptyState`; ready with images renders `Gallery`; error without images renders alert + Retry; error with cached images retains `Gallery` and shows the alert. Assert Capture ready/pending/error labels, pending disablement, retry callback, and no duplicate callback when disabled. Assert latest image has an alt label and token class. Assert `main.jsx`, `capture.jsx`, and `config.jsx` contain no `style={{` or local style objects after implementation.

- [ ] **Step 2: Run Camera component tests and verify RED**

Run: `rtk yarn jest front-end/src/camera/camera.test.js --runInBand`

Expected: FAIL because lifecycle presentation, action/status props, classes, and accessible image copy do not exist.

- [ ] **Step 3: Implement Camera action and gallery states**

Connect `RawCamera` to Task 2 state fields plus `latest`; fetch config, images, and latest on mount. Put Configure and `Capture` in one action bar. Render cached gallery independently from request feedback, provide list Retry through `listImages`, and render the latest preview only for a present image name. Refactor `Capture` to call its supplied capture callback and render ready/pending/error status without owning fetch-on-mount behavior.

- [ ] **Step 4: Replace Camera inline layout with route classes**

Add token-only classes for route grid, actions, configuration, gallery/state panel, latest preview, responsive image, and error/status copy in `_core-pages.scss`. Replace every Camera inline layout/image style in `main.jsx`, `capture.jsx`, and `config.jsx`; retain existing form controls and payload logic.

- [ ] **Step 5: Synchronize Camera translations and verify GREEN**

Add English keys for loading images, image-load error, image retry, capture pending/error/retry, and latest-image alt text, then run `rtk yarn translations:sync`.

Run: `rtk yarn jest front-end/src/camera/camera.test.js front-end/src/redux/actions/camera.test.js front-end/src/redux/reducer.test.js --runInBand`

Expected: all Camera component and state suites PASS.

Run: `rtk yarn translations:chk`

Expected: `Everything is synchronized`.

- [ ] **Step 6: Commit**

Run: `rtk git add front-end/src/camera front-end/assets/sass/_core-pages.scss front-end/assets/translations`

Run: `rtk git commit -m "[Codex design] Clarify Camera actions and request states"`

### Task 4: Browser flows and responsive evidence

**Files:**
- Modify: `front-end/e2e/pages/cameraPage.js`
- Modify: `front-end/e2e/pages/journalPage.js`
- Modify: `front-end/e2e/specs/modules-misc.spec.js`
- Create: `front-end/e2e/specs/camera-journal-responsive.spec.js`

**Interfaces:**
- Consumes: accessible Journal action labels and Camera test IDs/status copy from Tasks 1–3.
- Produces: page-object helpers for Journal summary/edit/cancel and Camera list/capture failure/retry; theme/width regression coverage.

- [ ] **Step 1: Extend page-object fixtures and flow helpers**

Give Journal fixtures usage data with four entries and update support; add helpers that open a summary, assert the newest three, open Edit from `Actions for <name>`, and Cancel. Give Camera fixtures configurable one-shot image/capture failures and successful retry responses; add helpers for gallery state, Capture, and retry assertions.

- [ ] **Step 2: Extend `modules-misc.spec.js`**

Cover the Journal summary/edit/cancel flow; Camera initial loading-to-empty flow; image-list failure with Retry; and capture failure with Retry followed by refreshed list/latest image. Preserve console/fatal-error assertions.

- [ ] **Step 3: Add theme × width regression coverage**

In `camera-journal-responsive.spec.js`, loop light/dark/actinic/classic across 1440×900 and 390×844. For both routes assert no horizontal overflow; for Journal assert summary/action tap targets and separate editor; for Camera assert Configure/Capture/Retry tap targets, gallery/state readability, and responsive latest image.

- [ ] **Step 4: Build the current UI and run focused Playwright coverage**

Run: `rtk /home/ranjib/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node /usr/share/yarn/bin/yarn.js build`

Run: `rtk /home/ranjib/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node node_modules/playwright/cli.js test --project=smoke-chromium front-end/e2e/specs/modules-misc.spec.js front-end/e2e/specs/camera-journal-responsive.spec.js`

Expected: all selected flows PASS with zero fatal/console errors and no overflow.

- [ ] **Step 5: Commit**

Run: `rtk git add front-end/e2e/pages/cameraPage.js front-end/e2e/pages/journalPage.js front-end/e2e/specs/modules-misc.spec.js front-end/e2e/specs/camera-journal-responsive.spec.js`

Run: `rtk git commit -m "[Codex design] Cover Camera and Journal flows"`

### Task 5: Full verification and delivery

**Files:**
- Verify only; modify production or test files only for demonstrated failures.

**Interfaces:**
- Consumes: complete Tasks 1–4.
- Produces: a clean, reviewed `codex/3310-camera-journal` branch and one non-draft PR closing #3310.

- [ ] **Step 1: Run focused and static gates**

Run the focused Journal, Camera, Redux, and browser commands from Tasks 1–4, then run separately: `rtk yarn js-lint`; `rtk yarn translations:chk`; bundled-Node production build; and `rtk git diff --check origin/main...HEAD`.

Expected: all commands exit 0; build emits at most pre-existing Sass deprecation warnings.

- [ ] **Step 2: Run complete automated coverage**

Run: `rtk yarn test`

Run: `rtk make api-doc`

Run: `rtk /home/ranjib/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node node_modules/playwright/cli.js test --project=smoke-chromium`

Expected: every Jest suite and every smoke-chromium test passes.

- [ ] **Step 3: Review the whole branch**

Review `origin/main...HEAD` against the spec and Review Focus. Confirm no backend/API/payload/hardware changes, no raw colors or Camera inline styles, no disabled-form Journal summary, no stale Journal edit/delete selectors, no unrelated files, and all new copy is synchronized. Record that the final review is a structured self-review because Native execution prohibits delegated reviewers.

- [ ] **Step 4: Push and open the PR**

Push `codex/3310-camera-journal` and open a non-draft `[Codex design]` PR against `main` that closes #3310, lists exact verification results, explains the Camera lifecycle state boundary, and notes that Journal recent entries use only API-provided historical data.
