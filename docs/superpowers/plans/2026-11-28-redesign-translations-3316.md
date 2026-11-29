# Redesign Translations (#3316) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Populate every Aquatic Precision redesign key in all supported non-English locales and prevent completeness, interpolation, RTL, and narrow-layout regressions.

**Architecture:** Keep translations in the existing CSV resource pipeline. Add a committed redesign-key manifest and extend the current checker with pure audit helpers, a blocking redesign/interpolation audit, and a non-blocking legacy-gap report. Synchronize HTML locale metadata from the existing i18next instance and cover representative German and Persian pages in Playwright.

**Tech Stack:** Node.js 22, CommonJS translation tooling, csv-parse/csv-stringify, i18next, Jest/jsdom, Playwright, CSV locale resources.

**Spec:** `docs/superpowers/specs/2026-11-28-redesign-translations-3316-design.md`

## Global Constraints

- One PR for GitHub issue #3316; every commit starts with `[Codex design]`.
- Populate the 301 keys introduced after parent commit `a49f0355bf2807441ee1021cf4dc6635aac287e8` in all 10 non-English CSV files.
- Preserve every English `{{interpolation}}` identifier exactly in each translation.
- Keep `reef-pi`, ATO, pH, PWM, GPIO, MQTT, units, and protocol names technically accurate.
- Do not add dependencies, backend changes, hardware behavior changes, raw color literals, or unrelated layout redesigns.
- Preserve `.codex/config.toml` untracked and unstaged.
- Language review remains explicit in the PR; automated checks prove structure and completeness, not native fluency.

## Review Focus

- English strings with multiple or repeated interpolation variables must produce the identical unique variable set in every locale; Task 1 tests this.
- Commas, quotes, ellipses, and non-Latin text must remain valid CSV round trips; Tasks 1 and 2 parse every file and rerun synchronization checks.
- A regional language code such as `fa-IR` or `pt-BR` must choose direction from its base language while preserving the resolved code in `lang`; Task 3 tests both.
- Switching from Persian back to a left-to-right locale must restore `dir="ltr"`; Task 3 tests the transition, not only initial state.
- Long German and Persian RTL content at 390 px and 320 px must not widen the document; Task 4 checks both locales, widths, and representative redesigned routes.

---

### Task 1: Make redesign translation completeness auditable

**Files:**
- Create: `build/translations/redesign-keys.json`
- Create: `build/translations/csv-sync.test.js`
- Modify: `build/translations/csv-sync.js`
- Modify: `package.json`
- Modify: `.github/workflows/frontend-checks.yml`
- Include: `docs/superpowers/specs/2026-11-28-redesign-translations-3316-design.md`
- Include: `docs/superpowers/plans/2026-11-28-redesign-translations-3316.md`

**Interfaces:**
- Produces: `extractInterpolationKeys(value: string): string[]`, returning sorted unique placeholder names.
- Produces: `auditDialect(referenceRecords, dialectRecords, requiredKeys): { missingKeys, emptyRequiredKeys, placeholderMismatches, emptyCount }`.
- Produces: `reportTranslationFiles(referenceRecords): object`, used by the CLI `report` command and always exiting zero.
- Produces: `build/translations/redesign-keys.json`, a sorted unique array of the 301 post-`a49f0355` English keys.
- Consumes: existing `{ Key, Translation }` records parsed by `csv-parse/sync`.

- [ ] **Step 1: Write failing unit tests for the audit helpers and manifest**

Add tests that assert:

- `extractInterpolationKeys('Actions for {{name}} after {{seconds}} s for {{name}}')` returns `['name', 'seconds']`.
- `auditDialect` reports a missing CSV key separately from a present required key with an empty value.
- A translated value missing or renaming an English placeholder is reported with the key and both placeholder sets.
- Legacy empty values count toward `emptyCount` but do not enter `emptyRequiredKeys` unless the key is in the manifest.
- The manifest has exactly 301 unique sorted keys and every key exists in `en.csv`.

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `npm run jest -- build/translations/csv-sync.test.js --runInBand`

Expected: FAIL because the manifest and exported audit helpers do not exist.

- [ ] **Step 3: Add the 301-key manifest**

Derive the keys by comparing `front-end/assets/translations/en.csv` with `a49f0355bf2807441ee1021cf4dc6635aac287e8:front-end/assets/translations/en.csv`. Commit only the sorted unique key array; translation values remain owned by the CSV files.

- [ ] **Step 4: Refactor `csv-sync.js` into testable helpers without changing `sync` behavior**

Guard CLI execution with `if (require.main === module)`, export the three interfaces above, and make `chk` fail for missing keys, manifest keys with empty values, or placeholder mismatches in any non-empty translation. Keep existing key synchronization behavior intact.

- [ ] **Step 5: Add the non-blocking report command and CI visibility**

Add `translations:report` to `package.json`, accept `report` in the CLI, include `**/*.csv` in frontend-check workflow path filters, and run the report after `translations:chk`. The report prints `<locale>: <empty>/<total> untranslated` and exits zero.

- [ ] **Step 6: Run tests and observe the intended data failure**

Run: `npm run jest -- build/translations/csv-sync.test.js --runInBand`

Expected: PASS.

Run: `npm run translations:chk`

Expected: FAIL, reporting 301 required empty keys for each of the 10 non-English locales. This is the red test for Task 2.

- [ ] **Step 7: Commit the audit contract and approved documents**

```bash
git add build/translations/redesign-keys.json build/translations/csv-sync.js build/translations/csv-sync.test.js package.json .github/workflows/frontend-checks.yml docs/superpowers/specs/2026-11-28-redesign-translations-3316-design.md docs/superpowers/plans/2026-11-28-redesign-translations-3316.md
git commit -m "[Codex design] Audit redesign translation completeness"
```

### Task 2: Translate all redesigned copy

**Files:**
- Modify: `front-end/assets/translations/de.csv`
- Modify: `front-end/assets/translations/es.csv`
- Modify: `front-end/assets/translations/fa.csv`
- Modify: `front-end/assets/translations/fr.csv`
- Modify: `front-end/assets/translations/hi.csv`
- Modify: `front-end/assets/translations/it.csv`
- Modify: `front-end/assets/translations/nl.csv`
- Modify: `front-end/assets/translations/pt-BR.csv`
- Modify: `front-end/assets/translations/pt.csv`
- Modify: `front-end/assets/translations/zh.csv`

**Interfaces:**
- Consumes: the 301 required keys and structural audit from Task 1.
- Produces: non-empty localized values for all 3,010 required locale/key pairs.

- [ ] **Step 1: Fill the redesign manifest keys in every locale CSV**

Translate object-first UI copy consistently with each file's existing terminology. Keep technical product names and interpolation identifiers unchanged. Use locale-appropriate punctuation and natural sentence case; distinguish Brazilian and European Portuguese rather than copying one dialect wholesale.

- [ ] **Step 2: Run the blocking structural audit**

Run: `npm run translations:chk`

Expected: PASS with no missing keys, empty redesign values, or interpolation mismatches.

- [ ] **Step 3: Run the non-blocking legacy report**

Run: `npm run translations:report`

Expected: exit 0; each locale has exactly 301 fewer empty entries than its branch baseline, while older untranslated keys remain reported.

- [ ] **Step 4: Verify synchronization is a no-op**

Run: `npm run translations:sync`

Expected: `git diff --check` passes and the sync command does not erase any translation. Review the resulting diff to ensure changes are limited to expected CSV normalization.

- [ ] **Step 5: Commit locale data**

```bash
git add front-end/assets/translations/de.csv front-end/assets/translations/es.csv front-end/assets/translations/fa.csv front-end/assets/translations/fr.csv front-end/assets/translations/hi.csv front-end/assets/translations/it.csv front-end/assets/translations/nl.csv front-end/assets/translations/pt-BR.csv front-end/assets/translations/pt.csv front-end/assets/translations/zh.csv
git commit -m "[Codex design] Translate redesigned experiences"
```

### Task 3: Synchronize HTML language and writing direction

**Files:**
- Modify: `front-end/src/utils/i18n.js`
- Modify: `front-end/src/utils/i18n.test.js`

**Interfaces:**
- Produces: `languageDirection(language: string): 'rtl' | 'ltr'`.
- Produces: `syncDocumentLanguage(language: string, root?: HTMLElement): void`.
- Consumes: i18next's initial resolved language and `languageChanged` events.

- [ ] **Step 1: Write failing locale metadata tests**

Add tests asserting `fa` and `fa-IR` return `rtl`, `de` and `pt-BR` return `ltr`, synchronization sets both `lang` and `dir`, and changing the live i18next language from Persian to German restores `ltr`.

- [ ] **Step 2: Run the focused Jest test and verify it fails**

Run: `npm run jest -- front-end/src/utils/i18n.test.js --runInBand`

Expected: FAIL because the helpers are not exported and document metadata is not synchronized.

- [ ] **Step 3: Implement document locale synchronization**

Use the locale segment before `-` to select direction, preserve the resolved language string for `lang`, guard document access for non-browser use, attach synchronization before initialization can emit `languageChanged`, and keep the existing fallback/resources configuration unchanged.

- [ ] **Step 4: Run focused and adjacent tests**

Run: `npm run jest -- front-end/src/utils/i18n.test.js front-end/src/configuration/settings_schema.test.js --runInBand`

Expected: PASS.

- [ ] **Step 5: Commit locale metadata behavior**

```bash
git add front-end/src/utils/i18n.js front-end/src/utils/i18n.test.js
git commit -m "[Codex design] Apply locale writing direction"
```

### Task 4: Cover German and Persian narrow layouts

**Files:**
- Create: `front-end/e2e/specs/localization-responsive.spec.js`
- Modify: `playwright.config.js`
- Modify only if the red test exposes overflow: the owning stylesheet under `front-end/assets/sass/`

**Interfaces:**
- Consumes: translated `configuration:section_appearance`, `ph:empty_title`, HTML `lang`, and HTML `dir` from Tasks 2 and 3.
- Produces: smoke-project coverage for German/Persian at 390×844 and 320×700.

- [ ] **Step 1: Add the localization-responsive Playwright test**

For German and Persian, set `i18nextLng` before application startup, visit `/configuration` and `/ph`, and at both widths assert:

- German renders `Erscheinungsbild` and `Noch keine pH-Sonden`, with `lang="de"` and `dir="ltr"`.
- Persian renders `ظاهر` and `هنوز هیچ پروب pH پیکربندی نشده است`, with `lang="fa"` and `dir="rtl"`.
- `document.documentElement.scrollWidth` equals `clientWidth` on both routes.

Add `localization-responsive` to the `smoke-chromium` project matcher.

- [ ] **Step 2: Run the focused browser test**

Run: `npx playwright test front-end/e2e/specs/localization-responsive.spec.js --project=smoke-chromium`

Expected: PASS. If it fails on overflow, first capture the overflowing selector, then apply the smallest wrapping/min-width correction in that selector's existing Sass owner and rerun until green.

- [ ] **Step 3: Run StandardJS on the new and modified JavaScript**

Run: `npx standard build/translations/csv-sync.js build/translations/csv-sync.test.js front-end/src/utils/i18n.js front-end/src/utils/i18n.test.js front-end/e2e/specs/localization-responsive.spec.js playwright.config.js`

Expected: PASS.

- [ ] **Step 4: Commit responsive verification**

```bash
git add front-end/e2e/specs/localization-responsive.spec.js playwright.config.js front-end/assets/sass
git commit -m "[Codex design] Verify localized narrow layouts"
```

### Task 5: Verify and ship the PR

**Files:**
- Review: all branch changes against `origin/main`
- Do not stage: `.codex/config.toml`

**Interfaces:**
- Consumes: all prior task outputs.
- Produces: a pushed branch and PR that closes #3316 and explicitly requests community language review.

- [ ] **Step 1: Run focused verification**

Run, independently:

- `npm run translations:chk`
- `npm run translations:report`
- `npm run jest -- build/translations/csv-sync.test.js front-end/src/utils/i18n.test.js --runInBand`
- `npx playwright test front-end/e2e/specs/localization-responsive.spec.js --project=smoke-chromium`
- `npm run build`
- `git diff --check origin/main...HEAD`

Expected: every command passes; the report alone may list legacy gaps while exiting zero.

- [ ] **Step 2: Run full frontend gates**

Run: `make standard`

Run: `npm run jest-update-snapshot -- --runInBand`

Expected: PASS with no unrelated snapshot changes.

- [ ] **Step 3: Review branch hygiene and scope**

Confirm every commit begins with `[Codex design]`, only issue #3316 files are changed, all 10 locale diffs contain the 301 required values, and `.codex/config.toml` remains untracked.

- [ ] **Step 4: Push and open the PR**

Push `codex/3316-translate-redesign-keys` and create a PR that closes #3316. Include translation counts, checks run, German/Persian width evidence, remaining legacy-gap counts, and a prominent request for native/community review of all 10 locale drafts.

- [ ] **Step 5: Inspect CI and update the branch if necessary**

Run: `gh pr checks --watch`

Expected: all required checks pass before handoff.
