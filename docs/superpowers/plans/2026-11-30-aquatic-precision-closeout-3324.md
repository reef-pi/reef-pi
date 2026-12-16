# Aquatic Precision Closeout Implementation Plan

> **For agentic workers:** Execute this plan from current `main`. Preserve the one-issue/one-PR boundary and do not absorb #3319, #3322, or #3323.

**Goal:** Close tracking issue #3324 with a durable, evidence-backed record of the shipped Aquatic Precision UI program while preserving hardware-, policy-, and backend-dependent follow-ups.

**Architecture:** Documentation-only closeout. A design decision defines the scope boundary, a completion report maps issues to merged PRs and repository evidence, and the design-system index makes the report discoverable.

**Tech Stack:** Markdown, GitHub issue/PR metadata, repository validation scripts.

**Spec:** `docs/superpowers/specs/2026-11-30-aquatic-precision-closeout-3324-design.md`

## Constraints

- Start from the latest `main` on `codex/3324-aquatic-precision-closeout`.
- One PR closes #3324; commits use `[Codex design]`.
- No runtime, token, UI, translation, or screenshot changes.
- Do not claim Pi performance results without representative hardware.
- Do not make the #3322 calibration policy decision.
- Do not implement or approve #3323 backend scope.

## Task 1: Reconcile tracker state

- [ ] Query issues #3307–#3324 and confirm the current open/closed state.
- [ ] Map each completed child to its merged pull request.
- [ ] Confirm #3319, #3322, and #3323 remain independently open.
- [ ] Confirm the guide-refresh PR is merged before recording the program boundary.

## Task 2: Record the closeout

- [ ] Write `docs/aquatic-precision-closeout.md` with the shipped-slice ledger.
- [ ] Document accessibility, responsive, localization, guide, and CI evidence.
- [ ] Record the three open follow-ups and why they are not redesign blockers.
- [ ] Link the report from `front-end/design-system/README.md`.

## Task 3: Validate the documentation

- [ ] Verify every local Markdown path exists.
- [ ] Verify every referenced GitHub issue and PR resolves.
- [ ] Verify the tracker ledger matches GitHub state.
- [ ] Run `git diff --check` and a repository Markdown-link check.
- [ ] Confirm the diff contains documentation only.

## Task 4: Ship

- [ ] Commit with `[Codex design]`.
- [ ] Push the feature branch and open a PR against `main` with `Closes #3324`.
- [ ] Attach the PR and monitor the full required check matrix.
