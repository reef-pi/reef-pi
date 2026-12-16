# Redesign translations (#3316) design

## Intent

Complete the localization work introduced by the Aquatic Precision redesign so non-English users do not fall back to English for the redesigned shell, configuration, dashboard, and module journeys. The change should also make regressions visible to maintainers without turning the repository's older untranslated strings into a new blocking requirement.

## Goals

- Translate all 301 keys added since the Aquatic Precision redesign began into German, Spanish, Persian, French, Hindi, Italian, Dutch, Brazilian Portuguese, European Portuguese, and Simplified Chinese.
- Preserve reef-pi terminology, interpolation variables such as `{{name}}`, units, and punctuation semantics.
- Make the redesigned-key completeness requirement executable in CI.
- Report remaining legacy empty translations without failing CI.
- Keep the document `lang` and `dir` attributes synchronized with i18next; Persian is right-to-left and every other supported locale is left-to-right.
- Verify representative redesigned screens at 390 px and 320 px with long German copy and Persian RTL copy, with no horizontal document overflow.

## Non-goals

- Translating pre-redesign legacy gaps.
- Adding locales, changing locale selection, or changing fallback behavior.
- Reworking page layouts, navigation, API behavior, hardware semantics, or visual tokens.
- Claiming native-speaker sign-off. The PR supplies a complete reviewed draft and explicitly invites community/maintainer language review.

## Constraints

- One PR for issue #3316, with `[Codex design]` commit prefixes.
- Keep CSV keys synchronized with `en.csv`; do not rename existing keys.
- Do not alter `{{...}}` interpolation identifiers.
- Do not introduce dependencies or raw color values.
- Preserve the user's untracked `.codex/config.toml`.

## Approaches considered

1. **Complete all supported locales in one PR — selected.** This matches the tracker’s one-PR-per-issue rule, makes the acceptance boundary testable, and avoids leaving redesigned experiences partially translated. The tradeoff is a large data diff that needs language review.
2. **Translate only German, Spanish, French, and Chinese.** This is easier to review but leaves #3316 incomplete and continues English fallback in six supported locales.
3. **Add reporting without translations.** This improves visibility but does not fix the user-facing problem.

## Design

Commit a manifest containing the 301 redesign keys. Extend the existing translation checker so every manifest key must have a non-empty value in each non-English CSV and every translated value must preserve the English interpolation-variable set. Add a non-blocking report command that prints total empty-string counts for each locale, including legacy gaps.

Synchronize HTML language metadata from i18next at initialization and after `languageChanged`: use the resolved locale for `lang`, `rtl` for Persian, and `ltr` otherwise. Add focused unit coverage for initialization, locale changes, and regional locale codes.

Add a Playwright localization regression covering representative configuration and module pages in German and Persian at 390 px and 320 px. It asserts the locale metadata, visible translated copy, and absence of horizontal document overflow. Any translation-specific wrapping defect found by this test will receive the smallest token-based CSS correction in the owning stylesheet.

## Acceptance

- `npm run translations:chk` passes with all 301 manifest keys populated in all 10 locale files and no interpolation mismatch.
- `npm run translations:report` exits successfully and reports remaining legacy gaps.
- Jest proves `lang`/`dir` synchronization.
- The localization Playwright spec passes at both target widths for German and Persian.
- StandardJS, translation checks, focused Jest, the focused Playwright spec, and the production frontend build pass.
