# Aquatic Precision UI program closeout

Issue [#3324](https://github.com/reef-pi/reef-pi/issues/3324) tracked the remaining work after the Aquatic Precision design contract was split into atomic pull requests. The UI redesign program is complete on `main` after [PR #3339](https://github.com/reef-pi/reef-pi/pull/3339). Hardware performance measurement and two product/backend proposals remain intentionally separate.

## Shipped implementation

| Area | Issue | Merged delivery |
|---|---:|---:|
| Foundation, themes, type, shell, and navigation | [#3289](https://github.com/reef-pi/reef-pi/issues/3289) | [#3291](https://github.com/reef-pi/reef-pi/pull/3291) |
| Configuration, Equipment, and core Dashboard workflow | [#3289](https://github.com/reef-pi/reef-pi/issues/3289) | [#3292](https://github.com/reef-pi/reef-pi/pull/3292) |
| Temperature and ATO controller journeys | [#3293](https://github.com/reef-pi/reef-pi/issues/3293) | [#3294](https://github.com/reef-pi/reef-pi/pull/3294) |
| Lighting channel and profile editor | [#3299](https://github.com/reef-pi/reef-pi/issues/3299) | [#3300](https://github.com/reef-pi/reef-pi/pull/3300) |
| pH probe journey and guided calibration | [#3301](https://github.com/reef-pi/reef-pi/issues/3301) | [#3302](https://github.com/reef-pi/reef-pi/pull/3302) |
| Dosing pump calibration | [#3303](https://github.com/reef-pi/reef-pi/issues/3303) | [#3304](https://github.com/reef-pi/reef-pi/pull/3304) |
| Dosing pump summary and separate edit | [#3305](https://github.com/reef-pi/reef-pi/issues/3305) | [#3306](https://github.com/reef-pi/reef-pi/pull/3306) |
| Timers summary and separate edit | [#3307](https://github.com/reef-pi/reef-pi/issues/3307) | [#3328](https://github.com/reef-pi/reef-pi/pull/3328) |
| Macros summary and separate edit | [#3308](https://github.com/reef-pi/reef-pi/issues/3308) | [#3329](https://github.com/reef-pi/reef-pi/pull/3329) |
| Lighting summary and separate edit | [#3309](https://github.com/reef-pi/reef-pi/issues/3309) | [#3330](https://github.com/reef-pi/reef-pi/pull/3330) |
| Camera and Journal pages | [#3310](https://github.com/reef-pi/reef-pi/issues/3310) | [#3331](https://github.com/reef-pi/reef-pi/pull/3331) |
| Errors, Admin, About, and Display | [#3311](https://github.com/reef-pi/reef-pi/issues/3311) | [#3332](https://github.com/reef-pi/reef-pi/pull/3332) |
| Connectors, Drivers, Telemetry, and Instances | [#3312](https://github.com/reef-pi/reef-pi/issues/3312) | [#3333](https://github.com/reef-pi/reef-pi/pull/3333) |
| Configured Dashboard telemetry states | [#3313](https://github.com/reef-pi/reef-pi/issues/3313) | [#3334](https://github.com/reef-pi/reef-pi/pull/3334) |
| Shared Dialog replacement | [#3314](https://github.com/reef-pi/reef-pi/issues/3314) | [#3326](https://github.com/reef-pi/reef-pi/pull/3326) |
| Translatable empty and page states | [#3315](https://github.com/reef-pi/reef-pi/issues/3315) | [#3327](https://github.com/reef-pi/reef-pi/pull/3327) |
| Redesign translations and RTL behavior | [#3316](https://github.com/reef-pi/reef-pi/issues/3316) | [#3335](https://github.com/reef-pi/reef-pi/pull/3335) |
| Automated accessibility and WCAG review | [#3317](https://github.com/reef-pi/reef-pi/issues/3317) | [#3336](https://github.com/reef-pi/reef-pi/pull/3336) |
| Theme and width regression coverage | [#3318](https://github.com/reef-pi/reef-pi/issues/3318) | [#3337](https://github.com/reef-pi/reef-pi/pull/3337) |
| Guide screenshot regeneration | [#3320](https://github.com/reef-pi/reef-pi/issues/3320) | [#3339](https://github.com/reef-pi/reef-pi/pull/3339) |
| StandardJS drift and CI enforcement | [#3321](https://github.com/reef-pi/reef-pi/issues/3321) | [#3325](https://github.com/reef-pi/reef-pi/pull/3325) |

## Verification in the repository

- **Accessibility:** the dedicated Accessibility workflow runs axe against the seeded screen/state catalog. The human WCAG 2.2 AA review is recorded in [`docs/accessibility/wcag-2.2-aa-review-3317.md`](accessibility/wcag-2.2-aa-review-3317.md).
- **Responsive behavior:** Playwright covers light, dark, actinic, and classic themes at 1440, 768, 390, and 320 pixels. The remaining-module contract lives in `front-end/e2e/specs/ph-doser-responsive.spec.js` and `front-end/e2e/specs/timers-macros-responsive.spec.js`; module-specific suites cover the other redesigned routes.
- **Hardware safety in tests:** Doser calibration run/save endpoints are intercepted in responsive coverage so browser verification cannot activate a pump. The current enabled-pump policy is preserved for #3322.
- **Localization:** every Aquatic Precision redesign key is present across supported locales, interpolation placeholders are checked, Persian uses RTL document direction, and German/Persian narrow layouts are exercised. `npm run translations:report` keeps older catalog gaps visible without making them a redesign blocker.
- **Guide evidence:** 90 desktop/mobile PNGs across Guides 1–7 were regenerated from the manual Guide Screenshots workflow and visually reviewed in #3339.
- **Design-system policy:** token parity, contrast, font policy, Bootstrap-exit enforcement, tap targets, and responsive overflow are covered by repository scripts and browser tests.
- **CI boundary:** Frontend Checks, Frontend Smoke, Frontend Integration Smoke, Accessibility, UI Audit, package builds, Go checks, and CodeQL were green on the final guide-refresh PR.

## Independent follow-ups

| Issue | Why it remains separate | Next step |
|---|---|---|
| [#3319](https://github.com/reef-pi/reef-pi/issues/3319) Measure performance on a Raspberry Pi | The [static package comparison](ui-performance.md) and [native Pi 3 A+ measurements](performance/results/3319/linux-pi3a/report.md) cover asset size, first load, route changes, CPU, and resident memory. | Use the [benchmark protocol](performance/README.md) to repeat the comparison on additional Raspberry Pi models or macOS clients. |
| [#3322](https://github.com/reef-pi/reef-pi/issues/3322) Block calibration while a dosing pump is enabled? | This changes a safety workflow and needs an explicit product decision. | Maintainer decision on block vs warning vs unchanged behavior. |
| [#3323](https://github.com/reef-pi/reef-pi/issues/3323) Backend support proposal | Observed state, timed overrides, dependency warnings, and audit history require API, persistence, and controller semantics. | [Approved architecture package](backend-proposals/README.md); implementation remains four independent issues/PRs. |

These follow-ups are not hidden acceptance gaps in the shipped UI. Their hardware evidence, product choice, backend design, and implementation can be reviewed on their own merits.

## Closure

The Aquatic Precision UI program delivered the planned shell, route hierarchy, controller summaries, separate edit flows, async and telemetry states, localization, accessibility enforcement, responsive regression coverage, and current guide evidence. Tracking issue #3324 is closed; #3319 and #3322 continue independently, while #3323 is resolved by the linked architecture package and its implementation remains separately scoped.
