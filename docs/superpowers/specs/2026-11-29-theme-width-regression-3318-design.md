# Theme × Width Regression Coverage for #3318

## Intent

Issue #3318 closes the remaining responsive-regression gap left by the Aquatic Precision redesign. The browser suite must prove that the redesigned pH, Dosers, Timers, and Macros experiences remain usable in every supported theme and at the four widths named by the issue, including the multi-step calibration states that are most likely to overflow on a phone.

The suite is protection for controller users working on a phone beside a tank: controls must stay reachable, dialogs must fit, and no test may start real dosing hardware.

## Goals

- Cover `light`, `dark`, `actinic`, and `classic` themes.
- Cover 1440, 768, 390, and 320 pixel widths.
- Exercise the seeded summary and separate edit views for pH, Dosers, Timers, and Macros.
- Exercise the pH calibration dialog with a deterministic intercepted reading.
- Exercise Doser calibration run, measurement, save failure, and retry/saved states with intercepted endpoints.
- Assert no document-level horizontal overflow in every covered state.
- Assert representative mobile actions are at least 44 by 44 pixels.
- Assert the browser's reduced-motion preference is active and the shell disables its transition and drawer animation under that preference.
- Keep the suite in the existing `smoke-chromium` CI project.

## Non-goals

- No visual snapshot or pixel-diff baseline.
- No broad redesign of the four modules.
- No live hardware or driver calibration request.
- No expansion to modules already covered by `lighting-responsive`, `camera-journal-responsive`, `configuration-subpages-responsive`, `integrations-responsive`, dashboard, or Temperature/ATO suites.
- No decision on issue #3322 (whether enabled dosing pumps should be blocked from calibration).
- No attempt to consolidate every older responsive spec into the new helper in this PR.

## Anti-goals

- A matrix that merely visits routes without proving the intended summary, edit, and calibration state is ready.
- A Doser test capable of reaching the backend pump driver when a route matcher changes.
- Repeating expensive state transitions for every matrix cell when one deterministic state setup can prove the behavior safely and focused matrix cases can prove layout.
- Assertions tied to incidental CSS source text instead of rendered browser behavior.

## Constraints

- One PR for #3318 with `[Codex design]` commit prefixes.
- New implementation work starts on `codex/3318-theme-width-regression`.
- Use the existing seeded smoke configuration and Playwright page objects where they express user-visible behavior.
- Preserve the design-system requirements: token-backed styling, 44px minimum targets, no new raw hex values, and all four themes.
- Use the issue's exact target widths: 1440, 768, 390, and 320.
- Doser `POST /api/doser/pumps/{id}/calibrate` and `POST /api/doser/pumps/{id}/calibrate/save` requests must always be fulfilled by the browser fixture and counted; the real controller endpoint must never receive them.

## Approaches considered

### Chosen: two focused suites plus a shared responsive assertion helper

Create one pH/Dosers suite and one Timers/Macros suite. A small fixture exports the canonical themes, viewports, overflow check, tap-target check, and rendered reduced-motion check. This keeps calibration-heavy failures separate from list/editor failures while preventing the new matrix contract from drifting between files.

### Rejected: one monolithic remaining-modules suite

One file would minimize configuration changes, but it would mix hardware-safety fixtures and state-machine failures with straightforward list/editor layout checks. Failures would be slower to localize and the file would be needlessly large.

### Rejected: add cases to existing CRUD and responsive suites

Folding pH into Temperature/ATO and scattering Doser, Timer, and Macro checks through CRUD specs would reuse setup, but it would hide the complete #3318 matrix and make calibration interception easy to miss. CRUD tests also have a different purpose: persistence round trips rather than theme/width layout contracts.

## Test architecture

### Shared responsive helper

Add `front-end/e2e/fixtures/responsiveAssertions.js` with:

- `THEMES`: `light`, `dark`, `actinic`, `classic`.
- `VIEWPORTS`: 1440×900, 768×900, 390×844, 320×700.
- `expectNoHorizontalOverflow(page, width)`: poll rendered document dimensions and require `clientWidth === scrollWidth === width`.
- `expectMinTapTarget(locator)`: require a rendered box at least 44×44.
- `expectReducedMotion(page)`: require `matchMedia('(prefers-reduced-motion: reduce)')` and rendered shell motion suppression (`transition-duration: 0s` for the content panel and `animation-name: none` for the mobile drawer when present).
- `setTheme(page, theme)`: store the theme and navigate/reload in the same way the current shell expects, including the light theme's absent `data-theme` attribute.

The helper remains test infrastructure. Its behavior is exercised through the real Playwright suites rather than through source-text or mocked unit tests.

### pH and Dosers

Add `front-end/e2e/specs/ph-doser-responsive.spec.js`.

The suite seeds the full smoke configuration once per test, enables reduced motion, and installs calibration routes before visiting module pages.

For pH it will:

1. Open `Biocube29 pH` and verify the read-only `Probe & sampling`, `Chart & alerts`, and `Control` sections.
2. Open the action menu and enter the separate editor, proving its identifying form controls are visible and the page does not overflow.
3. Return to the summary and open calibration.
4. Fulfill the periodic read endpoint with a stable numeric pH value and fulfill calibration-point POSTs locally.
5. Verify the dialog, current reading, midpoint step, representative 44px actions, and no overflow.

For Dosers it will:

1. Open `Two Part - CaCO3` and verify the read-only `Pump` and `Dosing` sections.
2. Open the separate editor and verify identifying fields and no overflow.
3. Open calibration while keeping the seeded schedule-on notice visible; this deliberately preserves #3322's current behavior.
4. Intercept every run and save request before navigation. The fixture records method, URL, and payload and supplies a controlled sequence: accepted run, failed save, successful retry.
5. Verify the rendered `running/started`, measurement, failed, and saved states, including retryability and no overflow. It also asserts the intercepted request counts and payloads so a driver request cannot silently escape the fixture.

The full theme × width loop covers summary, edit, and calibration layout for both modules. The state-transition test runs once at a mobile width because the same React state machine is theme-independent; its final and failure layouts are still checked for overflow and target size.

### Timers and Macros

Add `front-end/e2e/specs/timers-macros-responsive.spec.js`.

For every theme and target width the suite will:

- Open the seeded `Nightly Skimmer Run` Timer summary, verify schedule/target content, action and enable controls, open the separate editor, and check overflow in both states.
- Open the seeded `Feed Start` Macro summary, verify sequence content and run/action controls, open the separate editor, and check overflow in both states.
- Apply 44px assertions to representative interactive controls at 390 and 320 widths.
- Run the shared reduced-motion assertion at mobile width.

The suite does not execute the macro or mutate timer state; existing CRUD coverage owns persistence and run semantics.

## CI integration

Add both spec basenames to the `smoke-chromium` `testMatch` in `playwright.config.js`. No new workflow is required because Frontend Smoke already runs that project. Focused commands will target each file during development, followed by the full smoke project and existing front-end gates before shipment.

## Failure handling

- A readiness assertion must fail with the missing screen/state name rather than timing out on a generic selector.
- Calibration interceptors reject unexpected methods and record payloads for explicit assertions.
- Console or page errors observed while traversing these states fail the owning suite.
- If coverage exposes a genuine responsive defect, add a failing browser assertion first, then make the smallest token-backed CSS or component correction in the same PR and rerun the complete matrix.

## Success criteria

- Both new Playwright specs pass locally in Chromium.
- All 4 themes × 4 widths pass for all four modules and their required states.
- Doser run/save network assertions prove zero requests reached the real calibration endpoints.
- Mobile controls sampled by the suites are at least 44×44.
- Reduced-motion assertions pass against rendered styles.
- `smoke-chromium`, Jest/Standard, Sass lint, token/contrast checks, build, and relevant Go gates remain green.
