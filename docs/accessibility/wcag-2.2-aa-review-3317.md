# WCAG 2.2 AA review evidence for issue #3317

Date: 2026-11-29

This review records automated and manual evidence for the seven seeded reef-pi guide journeys at a 390×844 Chromium viewport. It complements the four-theme axe matrix; it is not a claim of complete WCAG 2.2 conformance or a certification of every reef-pi workflow, browser, assistive technology, localization, or hardware state.

## Method

- A keyboard-only Playwright journey used `Tab`, `Shift+Tab`, `Enter`, `Space`, and `Escape`; it did not use pointer activation for the behavior under review.
- Automated assertions checked reachability, selected focus-order transitions, focus restoration, primary target dimensions of at least 44×44 CSS pixels, and zero computed animation/transition duration under `prefers-reduced-motion: reduce` for the opened drawer, menus, and dialogs.
- The reviewer observed the Chromium run for visible focus movement and checked the resulting accessible snapshots when a journey failed.
- The companion axe run scans 124 seeded route/state/theme contexts. Axe and these journeys cover only the states represented by their fixtures.

Evidence commands:

```text
node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/keyboard-guides.spec.js --project=a11y-chromium --workers=1
node node_modules/@playwright/test/cli.js test front-end/e2e/specs/accessibility/keyboard-guides.spec.js front-end/e2e/specs/accessibility/a11y.spec.js --project=a11y-chromium
yarn jest --runInBand --findRelatedTests front-end/design-system/ui_kits/reef-pi-app/primitives/Interaction.jsx front-end/src/ui_components/collapsible.jsx
```

## Journey evidence

| Guide | Route/state | Keyboard reachability | Focus order | Visible focus / return | Target size | Reduced motion | Evidence | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Unauthenticated sign-in → dashboard mobile shell → navigation drawer → configuration | Automated: username, password, submit, More, and Configuration are reached and activated by keyboard. | Automated: sign-in controls and drawer route are traversed in the expected order. | Manual observation: focus indication followed the active controls; automated URL assertion proves navigation completed. | Automated: sign-in submit is at least 44×44. | Automated: drawer animation and transition durations are zero. | Keyboard suite, Guide 1 | pass |
| 2 | `/equipment` → Return actions → Delete confirmation → cancel with Escape | Automated: menu opens with Space; Delete opens with Enter; dialog actions are reachable. | Automated: confirm receives initial focus and Shift+Tab reaches Cancel. | Automated: Escape closes the dialog and restores focus to the Equipment actions trigger. The menu selection order was fixed so the dialog captures the persistent trigger, not the removed menu item. | Automated: Cancel and actions trigger are at least 44×44. | Automated: confirmation dialog durations are zero. | Keyboard suite, Guide 2; Interaction regression test | fixed |
| 3 | `/temperature` → Biocube29 Temperature actions → edit → cancel | Automated: menu, Edit, form fields, and Cancel are keyboard reachable. | Automated: Name is followed by Sensor; traversal reaches Cancel. | Automated: cancelling with Space restores focus to the remounted controller actions trigger. Shared inline-edit restoration was added. | Automated: Cancel is at least 44×44. | Automated: actions-menu durations are zero. | Keyboard suite, Guide 3; Collapsible regression test | fixed |
| 4 | `/ato` → Biocube29 ATO actions → edit → cancel | Automated: menu, Edit, form fields, and Cancel are keyboard reachable. | Automated: Name is followed by Inlet; traversal reaches Cancel. | Automated: cancelling with Enter restores focus to the controller actions trigger through the shared inline-edit contract. | Automated: Cancel is at least 44×44. | Automated: actions-menu durations are zero. | Keyboard suite, Guide 4; Collapsible regression test | fixed |
| 5 | `/lighting` → Kessil A360 actions → edit/profile → cancel | Automated: menu, Edit, profile selector, and Cancel are keyboard reachable. | Automated: traversal reaches the profile selector and then Cancel. | Automated: cancelling with Enter restores focus to the controller actions trigger through the shared inline-edit contract. | Automated: Cancel is at least 44×44. | Automated: actions-menu durations are zero. | Keyboard suite, Guide 5; Collapsible regression test | fixed |
| 6 | `/ph` → calibration dialog → Escape | Automated: calibration trigger and dialog actions are keyboard reachable. | Automated: initial Cancel focus, Shift+Tab to the final action, and Tab wrap back to Cancel. | Automated: Escape closes the dialog and returns focus to the calibration trigger. | Automated: Cancel is at least 44×44. | Automated: calibration-dialog durations are zero. | Keyboard suite, Guide 6 | pass |
| 7 | `/doser` → pump calibration dialog → Escape | Automated: calibration trigger, speed input, and Close are keyboard reachable. | Automated: Speed receives initial focus and Shift+Tab wraps to Close. | Automated: Escape closes the dialog and returns focus to the calibration trigger. | Automated: Close and calibration trigger are at least 44×44. | Automated: calibration-dialog durations are zero. | Keyboard suite, Guide 7 | pass |

## Findings and limits

Two related focus-management defects were remediated: modal actions opened from a menu now capture the persistent menu trigger for return focus, and cancelled inline controller edits restore focus after their actions trigger is remounted. No target-size or reduced-motion defect was observed in these seven journeys.

The review does not exercise every validation error, translated label length, screen-reader/browser pairing, high-contrast mode, zoom/reflow boundary, real sensor state, or hardware command. Destructive confirmations are opened and cancelled only; the test never confirms a hardware-affecting action. No reviewed row is deferred, so no follow-up issue is required by this review.
