# Configuration Sub-pages #3311 Design

## Intent

Complete the remaining configuration surfaces from the Aquatic Precision redesign so Errors, Admin, About, and the embedded Display controls match the hierarchy, responsive behavior, and action trust established by Settings. Preserve every existing route and backend endpoint while making consequential actions understandable before, during, and after a request.

## Goals

- Present controller errors as a readable time, module, and message list with a useful empty state.
- Confirm clearing all errors and announce its pending, success, or failure result.
- Group administrative actions by purpose and state their consequences before confirmation.
- Give reload, reboot, power-off, database import, and upgrade actions explicit pending and result feedback.
- Present product and controller information with the existing `ControllerSummary` vocabulary.
- Make Display controls responsive, token-driven, and honest about request state.
- Remove inline layout styles from the touched configuration surfaces, including the remaining Settings helpers.
- Keep all new user-facing copy sentence case and translatable.

## Non-goals

- No backend, API, persistence, authentication, or hardware behavior changes.
- No changes to Connectors, Drivers, Telemetry, or Instances; those belong to issue #3312.
- No new generic async-action framework or design-system primitive.
- No reorganization of the Settings information architecture completed in #3292.
- No translation of new English keys into every locale; that is tracked by #3316.
- No feature flag; issue #3311 does not request one and these routes already ship by default.

## Constraints

- Use existing semantic `--reefpi-*` tokens and shared primitives; add no raw color literals.
- Preserve the current configuration routes and Redux action endpoints.
- Maintain 44px minimum targets, visible focus, semantic headings, associated labels, polite status announcements, and no horizontal overflow at 390px.
- Use borders and surface tokens rather than shadows. The navbar remains the only gradient.
- Treat a cancelled confirmation as a neutral outcome, not an error.
- The existing request helpers resolve successful dispatches with an action and handled failures with `undefined`; local status handling must account for that contract without changing the shared request layer.

## Approaches considered

### Cosmetic-only cleanup

Replace inline styles with classes and rearrange the current controls. This is the smallest diff, but it does not meet the issue's required pending/result/error states and leaves destructive operations with generic confirmation copy.

### New shared async-action abstraction

Create a reusable action-card or mutation-state component and migrate each page to it. This could reduce local repetition, but four heterogeneous legacy surfaces do not yet establish a stable abstraction. It would expand the issue into shared infrastructure and make the review harder.

### Cohesive native configuration refactor — selected

Keep the existing class components, Redux actions, shared buttons, confirmation dialog, empty state, and summary component. Add narrowly scoped page classes and component-local request state. This satisfies the trust and responsive requirements while keeping the change bounded to issue #3311.

## Design

### Errors

- Render a `reefpi-core-page` section with a clear heading, record count, and action area.
- Use semantic list markup with stable column labels for time, module, and message on wide screens; stack each record into a readable card-like row at mobile width.
- Derive a human-readable module label from the existing error ID. Recognize known prefixes such as alert, ATO, temperature, pH, camera, telemetry, driver, and health; fall back to a sentence-cased source ID rather than hiding unknown data.
- Preserve repeat counts and alert distinction as token-based badges.
- Replace the unlabeled `X` with a clearly named dismiss action whose accessible label includes the module.
- When the list is empty, show the shared empty-state treatment with localized copy and no enabled clear action.
- “Clear all” opens the existing Dialog-backed confirmation with specific title, consequence, and action label. While clearing, disable repeated submission and announce progress. On success, announce completion; on handled failure, retain the list and announce failure.

### Admin

- Organize controls into bordered sections: Account, Controller service, System power, Database, and Software update.
- Keep sign out as an account action. Explain that reload restarts the reef-pi service, reboot restarts the host, and power off shuts the host down.
- Give each consequential action an action-specific confirmation title, description, and confirm label. Cancellation closes cleanly and restores focus.
- Track one active administrative mutation at a time. Disable mutation controls during it, change the active label to a pending form, and expose a polite, atomic status message.
- Interpret the existing dispatch promise result: a dispatched success action produces success feedback; `undefined` produces inline failure feedback while the existing global error reporting remains intact.
- Keep database export as a direct download link. Present database import as a labeled file control plus explicit import action, include the selected filename, and warn that the current database will be replaced.
- Preserve software upgrade and version validation. Give installation the same confirmation and result treatment as the other mutations.

### About

- Replace the bespoke centered card and lists with `ControllerSummary`.
- Use two sections: Product for version, website, GitHub, and copyright; Controller status for current time, uptime, IP address, and Raspberry Pi model.
- Preserve links and the existing 30-minute refresh timer. Missing values use the summary component's em dash fallback.

### Display and Settings style cleanup

- Render Display as a compact advanced-settings panel with an explicit current state, a primary on/off action, a labeled brightness slider, and its numeric value.
- Forward the current `on` value through `mapDispatchToProps`; the present wrapper drops the argument and can always choose the enable endpoint.
- Wait for a toggle request before refreshing display state. Disable repeated toggles while pending and announce success or failure.
- Keep brightness responsive while the range moves and announce its request result without changing the endpoint or range.
- Replace Display inline styles with configuration classes.
- Replace the remaining Settings address/protocol and health-notification inline layout styles with classes. Preserve the completed Settings grouping and save behavior.

### Styling and responsive behavior

- Add configuration-specific classes to `_core-pages.scss` beside the existing Settings and ControllerSummary rules.
- Use token-backed spacing, borders, surfaces, status colors, radii, and typography only.
- At 390px, stack error metadata, action groups, database controls, and display controls into a single column with full-width or naturally wrapping actions.
- Keep long messages, source IDs, filenames, URLs, and version strings wrapping within the viewport.

### Internationalization

- Add English keys for headings, descriptions, confirmations, empty states, pending/success/failure messages, module/source labels, and accessible action names.
- Add matching blank entries to the other locale CSV files so the existing fallback and translation checks remain valid.
- Normalize touched English labels such as “Power off” and “Sign out” to sentence case.

## Error handling

- Component-local status is the source of immediate pending/result feedback; existing global alerts remain available for request errors.
- A handled Redux request failure must not be announced as success.
- Confirmation rejection is caught and ignored as cancellation.
- Missing error IDs, information fields, display configuration, selected files, or version values render safely and do not trigger requests.
- Components must avoid state updates after unmount when an administrative request outlives the route.

## Verification

- Add focused Jest coverage for module derivation, error empty/clear states, action-specific confirmations, cancellation, pending/success/failure behavior, About summary structure, Display argument forwarding, and responsive class structure.
- Extend `configuration-tabs.spec.js` to exercise readable Errors, grouped Admin, About summary content, and the configuration routes without console or HTTP errors.
- Verify the four supported themes at 1440px and 390px, including 44px controls, focus visibility, status announcements, wrapping, and `scrollWidth === clientWidth`.
- Run focused configuration tests, the complete Jest suite, frontend lint/build, translations, token/contrast/font policies, the focused Playwright spec, and the full smoke suite.

