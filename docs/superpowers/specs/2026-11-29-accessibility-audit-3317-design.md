# Automated Accessibility Audit and WCAG 2.2 AA Review (#3317)

## Intent

Add a repeatable accessibility gate for the redesigned reef-pi interface and complete the manual checks that automated axe analysis cannot prove. The gate must make serious and critical regressions blocking while keeping existing lower-impact findings visible, stable, and intentionally reducible.

This work serves people operating reef-pi by keyboard, assistive technology, or reduced-motion preferences without changing controller APIs or hardware behavior.

## Goals

- Add the approved `@axe-core/playwright` development dependency.
- Scan every seeded route and configuration subpage in all four supported themes: light, dark, actinic, and classic.
- Scan representative open edit forms, pH and doser calibration dialogs, and destructive confirmation states in every theme.
- Fail CI for every serious or critical axe violation; those severities cannot be baselined.
- Record moderate and minor findings in a deterministic baseline and fail on unreviewed baseline drift.
- Exercise keyboard-only guide journeys, focus order and return, minimum target size, and reduced-motion behavior.
- Publish machine-readable accessibility results as CI artifacts and document the manual WCAG 2.2 AA review.

## Non-goals

- Certifying legal compliance or claiming that axe proves complete WCAG conformance.
- Rewriting components that do not produce an observed violation.
- Changing API schemas, hardware commands, calibration semantics, or guide content unrelated to accessibility.
- Expanding the supported browser matrix beyond Chromium in this issue.
- Making moderate and minor legacy findings blocking without first recording their accepted baseline.

## Anti-goals

- A single shallow scan of the dashboard that misses forms and dialogs.
- Suppressing serious or critical findings in a baseline.
- Duplicating route lists independently across the screenshot and accessibility suites.
- Brittle tests that depend on visual coordinates or translated prose when a role, test ID, or route identifier exists.
- Sending real hardware commands during an accessibility journey.

## Constraints

- Preserve the existing Playwright seed/auth fixtures and single-worker execution model.
- Reuse the seeded UI-audit route coverage as a shared manifest/helper where practical.
- Use existing semantic tokens and styles; add no raw hex literals.
- Keep `.codex/config.toml` untracked and untouched.
- CI uses Node 22. Local Playwright execution may use the bundled modern Node runtime.
- One issue and one PR, with `[Codex design]` commit prefixes.

## Approaches considered

### Dedicated accessibility project (selected)

Create an `a11y-chromium` Playwright project and a focused accessibility suite. Share seeded route/state setup with the existing corpus, write an explicit axe baseline, and run a separate CI job with its own artifacts.

This keeps the contract auditable, makes failures easy to identify, and allows dialogs/forms to be opened deliberately without coupling accessibility policy to screenshots.

### Axe calls embedded in existing smoke specs

This avoids a new project but scatters policy and setup across many files. Coverage would be difficult to enumerate and lower-severity baseline handling would be inconsistent.

### Axe integrated into the UI-audit screenshot pipeline

This reuses capture traversal but conflates objective visual reporting with accessibility enforcement. It also makes interactive states awkward and causes an accessibility failure to interfere with screenshot artifact generation.

## Architecture

### Shared seeded screen manifest

Extract or introduce a data-oriented screen manifest consumed by both the existing seeded UI-audit corpus and the accessibility suite. Each entry identifies:

- stable screen ID;
- route and optional configuration tab;
- capability/fixture setup;
- expected readiness anchor;
- optional function for opening an interactive state.

The landing-state matrix includes the dashboard; every configuration subpage; equipment; timers; lighting; temperature; ATO; pH; doser; macros; camera; journal; and manager/instances.

The interactive-state matrix includes the seeded edit forms used by the seven guide workflows, the pH calibration dialog, the doser calibration dialog, and one destructive confirmation using mocked/seeded data. Opening a state may navigate and click, but it must never confirm a hardware-affecting action.

### Axe runner and policy

Add a small fixture module around `AxeBuilder` that:

1. runs WCAG 2.x A/AA tags, including WCAG 2.2 AA rules supported by the installed axe version;
2. normalizes each violation into a stable record containing screen, state, theme, rule ID, impact, help URL, and sorted target selectors;
3. rejects any serious or critical record immediately;
4. compares moderate and minor records with a checked-in, sorted baseline;
5. reports new and stale baseline records as explicit drift; and
6. writes a deterministic JSON report under `test-results/accessibility/` even when violations fail the test.

The baseline is an allowlist of current lower-impact findings, not a blanket rule disable. Inline axe exclusions are allowed only for third-party or demonstrably false-positive behavior and must include a written reason in the fixture.

### Theme and state traversal

Seed the full smoke configuration once per test group. For each screen/state, iterate light, dark, actinic, and classic by setting `reefpi.theme`, navigate or reload until the theme attribute settles, open the required state, wait for its semantic readiness anchor, then run axe.

The suite remains serial and deterministic. State-changing APIs use the existing local smoke server and fixtures only; calibration and delete confirmations are opened but not executed.

### Manual WCAG review

Add `docs/accessibility/wcag-2.2-aa-review-3317.md` with a dated evidence table covering one keyboard-only journey for each of the seven guides. Record:

- keyboard reachability and logical focus order;
- visible focus and focus return after menus/dialogs;
- 44px target-size checks at mobile widths, noting WCAG exceptions where applicable;
- reduced-motion behavior with `prefers-reduced-motion: reduce`;
- the exact route/state and evidence command;
- pass, fixed, or deferred status with a linked follow-up for any deferral.

Automatable parts become Playwright assertions. The document distinguishes automated evidence from manual observation and does not claim full conformance.

### CI integration

Add a dedicated Accessibility workflow/job triggered by frontend JavaScript, styles, translation resources, Playwright configuration, dependency manifests, and its workflow file. It installs Chromium, builds the Go/UI test server, runs the `a11y-chromium` project, and uploads the JSON report plus Playwright traces/screenshots on every outcome.

Expose the same command through `package.json` and `Makefile` for local reproduction.

## Error handling and diagnostics

- A serious/critical failure prints the rule, impact, affected screen/theme/state, help URL, and selectors.
- Baseline drift separates newly observed findings from stale entries.
- Readiness failures identify the exact screen/state before axe runs.
- The JSON artifact preserves all findings, including non-blocking baseline matches.
- CI artifact upload uses `if: always()` so diagnostics survive test failure.

## Testing strategy

- Unit-test normalization, deterministic sorting, severity classification, and baseline diff behavior before connecting axe.
- Verify the accessibility spec fails against a controlled serious/critical fixture or injected accessible defect, then passes when removed.
- Run the focused `a11y-chromium` project locally against the built UI.
- Run the existing smoke, UI-audit, guide-related focused tests, Standard, Jest, translation check, and production build to catch shared-fixture regressions.
- Run `git diff --check` and confirm no unexpected generated screenshots or snapshots changed.

## Risks and mitigations

- **Large matrix runtime:** keep one seeded server/session, reuse manifests, and scan stable representative states rather than every data permutation.
- **Baseline brittleness:** normalize and sort only stable fields; avoid DOM-generated IDs when a semantic target is available.
- **False confidence:** state explicitly that axe is partial coverage and retain the manual review table.
- **Existing severe violations:** fix them in this PR rather than baseline them. If a fix would materially change product behavior, stop and split a linked blocker instead of suppressing it.
- **Shared corpus regression:** retain existing UI-audit assertions and run that project after the manifest refactor.

## Acceptance criteria

- `@axe-core/playwright` is locked as a development dependency.
- The dedicated suite scans the full approved landing/state matrix in all four themes.
- No serious or critical axe violations remain in scanned states.
- Moderate/minor findings are represented by a deterministic reviewed baseline with drift protection.
- Keyboard, focus, target-size, and reduced-motion evidence exists for all seven guide journeys.
- CI runs the accessibility job and retains useful failure artifacts.
- Existing frontend gates remain green and the PR documents limitations and any deferred lower-impact findings.
