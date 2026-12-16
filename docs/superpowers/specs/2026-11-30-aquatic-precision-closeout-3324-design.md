# Aquatic Precision Closeout Design for #3324

## Intent

Issue #3324 is the program tracker created after the Aquatic Precision redesign contract was split into independently shippable pull requests. The implementation, localization, accessibility, responsive-regression, and guide-refresh work is now merged. The tracker needs a durable, evidence-backed closeout rather than another UI change.

## Goals

- Reconcile every item in #3324 with the merged pull request that delivered it.
- Record the verification artifacts that protect the redesigned UI on `main`.
- Make the boundary between completed redesign work and independent follow-ups explicit.
- Close #3324 through one documentation PR without changing controller behavior.
- Keep the result discoverable from the design-system documentation.

## Non-goals

- Do not fabricate Raspberry Pi measurements for #3319; that issue requires a representative device.
- Do not decide the enabled-pump calibration policy in #3322 through a tracking-issue closeout.
- Do not implement the backend/API proposal in #3323 without separate approval and issue scope.
- Do not reopen or duplicate already-merged redesign slices.
- Do not change UI code, tokens, translations, screenshots, or runtime behavior.

## Decision

Close #3324 as the Aquatic Precision UI program tracker after this report merges. Keep #3319, #3322, and #3323 open as independent follow-ups:

- #3319 is release-performance verification that depends on Pi Zero 2 W / Pi 3 class hardware and a phone-over-LAN test environment.
- #3322 is an explicit product and safety-policy decision. Current enabled-pump calibration behavior remains covered and unchanged.
- #3323 is a backend capability proposal whose observed state, timed overrides, dependency warnings, and audit trail require API and persistence design beyond the UI program.

Those issues are not unfinished UI-redesign acceptance criteria. Preserving them as separate issues keeps the one-issue/one-PR boundary and prevents a documentation closeout from granting product or backend authority.

## Evidence model

The closeout report uses four classes of evidence:

1. **Merged delivery:** the pull request that closed each implementation issue.
2. **Repository artifacts:** accessibility review, responsive fixtures, translation reports, and the regenerated guide corpus.
3. **Automated enforcement:** the Frontend Checks, Frontend Smoke, Accessibility, UI Audit, integration, packaging, and CodeQL workflows.
4. **Explicit residual risk:** remaining follow-ups are named with their dependency and owner decision, not hidden in prose.

## Deliverables

- `docs/aquatic-precision-closeout.md`: durable completion report and issue/PR ledger.
- `docs/superpowers/plans/2026-11-30-aquatic-precision-closeout-3324.md`: reproducible closeout procedure.
- `front-end/design-system/README.md`: link to the closeout report.

## Success criteria

- Every completed #3324 checklist item maps to a closed issue and merged PR.
- The report states what is verified and where the evidence lives.
- #3319, #3322, and #3323 remain open and are described accurately.
- Markdown links and referenced repository paths validate.
- The PR closes only #3324.
