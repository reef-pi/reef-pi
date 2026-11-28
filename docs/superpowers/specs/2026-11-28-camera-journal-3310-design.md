# Camera and Journal consistency — design

## Intent

Resolve GitHub issue #3310 by bringing Camera and Journal onto the Aquatic Precision view/edit and async-state patterns. Journal records should be scannable without exposing disabled form controls, while Camera actions and request states should be explicit and usable on every supported width and theme.

## Goals

- Give every saved journal a read-only summary with unit, description, and up to three latest API-provided entries.
- Preserve the journal chart and Add Entry flow as operational view-mode controls.
- Move Journal Edit and Delete into an accessible `Actions for <name>` menu.
- Open the existing journal form only for Edit, with Cancel and Save actions.
- Present Camera Configure and Capture as a consistent action area.
- Show explicit loading, ready/empty, and error-with-retry states for the Camera image list.
- Show pending and error-with-retry feedback for Camera capture, and refresh both the image list and latest preview after success.
- Replace Camera's inline layout/image styles with token-based route classes.
- Extend unit and browser coverage without changing backend endpoints or payloads.

## Non-goals and anti-goals

- Do not change Camera or Journal backend APIs, schemas, storage, polling intervals, or hardware behavior.
- Do not redesign journal entry creation, the journal chart, Camera configuration fields, gallery navigation, or motion streaming.
- Do not infer journal data that is absent from the usage response.
- Do not add a generic request-state framework or redesign global API error handling.
- Do not rework the translated Camera and Journal empty-state copy already delivered by #3327.
- Do not add a feature flag; this is an incremental route consistency change.

## Constraints

- Use existing `ControllerSummary`, `Collapsible`, `List`, `Button`, form primitives, and `var(--reefpi-*)` tokens.
- Keep all interactive targets at least 44px and retain keyboard-visible actions.
- Preserve light, dark, actinic, and classic theme behavior at desktop and mobile widths.
- Keep the current Redux API transport and global alert behavior intact.
- One issue, one feature branch, and one `[Codex design]` PR.

## Approaches considered

1. **Camera Redux request lifecycle state — selected.** Add Camera-specific loading/error/success actions and reducer fields around the existing thunks. This makes list and capture state deterministic across `RawCamera` and `Capture`, supports retry without request inference in render code, and is directly testable.
2. **Component-local request state — rejected.** It is a smaller diff, but Camera requests already flow through Redux; duplicating lifecycle state in class components would make route state and store state disagree and would infer failures from thunk return values in multiple places.
3. **Generic async-page abstraction — rejected.** A reusable hook or transport-wide lifecycle layer could help later routes, but it expands #3310 into global API infrastructure and risks unrelated request behavior.

## Journal design

Each journal row uses the standard controller title and displays the journal name with its unit as secondary text. Opening the row in view mode shows:

- A `ControllerSummary` Details section containing Unit and Description.
- A Recent entries section sourced only from `journal_usage[id].historical`, sorted newest first and limited to three. Each item shows its existing timestamp and API-provided value plus unit; a non-empty comment is appended. While usage has not arrived or contains no entries, the section renders a stable translated empty value rather than inventing history.
- The existing chart and Add Entry control below the summary. These remain operational controls, not part of record editing.

`JournalSummary` reads usage from Redux. The existing connected chart remains responsible for fetching and polling that usage while the row is open, so the summary updates from the same data without a duplicate request loop.

Edit and Delete live in `Actions for <name>`. Edit replaces the view with the existing `JournalForm` as the final `Collapsible` child. The form gains a secondary Cancel button before Save; Cancel performs no submission and returns to the summary. Main owns the existing update payload so the endpoint contract remains unchanged.

## Camera design

The Camera route keeps the shell's existing page title. A route-level action bar places Configure and Capture together using design-system buttons. Configure toggles the existing configuration form. Capture becomes a focused action control with these states:

- Ready: primary Take photo action.
- Pending: disabled action with translated capture-in-progress text and polite status semantics.
- Error: translated inline error plus a Retry action that repeats capture.

Camera Redux state gains image-list and capture request status/error fields. Existing Camera thunks dispatch lifecycle actions around the same endpoints. Loading or failed requests retain any already loaded images; a first-load failure shows an error panel with Retry, while a refresh failure keeps the gallery visible and exposes the error without replacing usable data. A successful capture refreshes `/api/camera/images` and `/api/camera/latest` before returning the capture control to ready.

The gallery region renders one of four explicit states: loading, error with Retry, translated empty state, or `Gallery`. The latest image preview, when provided by the API, remains visible in its own responsive region. Motion rendering and configuration payloads stay unchanged.

Camera layout moves to `reefpi-camera*` classes in `_core-pages.scss`: action bar, configuration panel, state panel, gallery, latest preview, and responsive image. Every new color, border, spacing, and radius comes from `var(--reefpi-*)`; no raw color literals are added.

## Error and accessibility behavior

- Loading and capture-pending copy uses `role="status"` with polite live announcements.
- Request failures use `role="alert"`; Retry is a real 44px design-system button.
- The Journal actions menu is labeled `Actions for <name>` and remains keyboard operable through the existing `Menu` primitive.
- Cancel is `type="button"`; Save retains the existing Formik submission path.
- Error details remain concise and translated. Global API alerts are not removed or replaced.

## Testing and evidence

- Journal Jest coverage proves summary ordering/limit, zero values, comments, missing usage, separate view/edit wiring, preserved chart/Add Entry controls, and Cancel behavior.
- Camera action/reducer tests prove loading, success, failure, retry, and post-capture image/latest refresh behavior.
- Camera component tests prove explicit loading/error/empty/gallery states and removal of inline route styles.
- `modules-misc.spec.js` and page objects cover Journal summary/edit/cancel and Camera loading/error/retry/capture flows.
- Responsive browser coverage checks both routes at 1440px and 390px in light, dark, actinic, and classic themes with no horizontal overflow and 44px action targets.
- Focused tests, lint, translation synchronization, production build, full Jest, full smoke, and `git diff --check` are required before delivery.

## Builder-readiness check

Native self-check found the design implementable with current interfaces. `Collapsible` already supports a read-only child followed by a final edit form; Journal usage already lives at `journal_usage[id]`; Camera Redux thunks return dispatch results that can be classified by Camera-specific wrapper thunks without changing the shared transport. No backend, migration, feature-flag, or unresolved product decision is required.
