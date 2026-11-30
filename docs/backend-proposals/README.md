# Backend support proposals from #3323

Issue [#3323](https://github.com/reef-pi/reef-pi/issues/3323) separates four backend capabilities from the Aquatic Precision UI program. This package approves their architecture for independently scoped implementation; it does not add API fields, storage buckets, controller behavior, or UI.

## Decision

Proceed with all four capabilities as separate implementation issues and pull requests:

1. [Observed equipment state](observed-equipment-state.md)
2. [Timed manual overrides](timed-manual-overrides.md)
3. [Dependency warnings](dependency-warnings.md)
4. [Audit trail](audit-trail.md)

Each note fixes the initial API contract, storage boundary, compatibility behavior, migration, and safety invariants. Implementation may refine field names through OpenAPI review, but must not weaken the invariants without a new maintainer decision.

## Shared constraints

- OpenAPI is the source of truth. Generated server code is regenerated; it is never edited by hand.
- Existing clients continue to work. New response fields and endpoints are additive, and the existing equipment `on` field keeps its current commanded-state meaning during the compatibility window.
- Hardware writes continue through the equipment controller and connector/HAL layers. No API handler writes pins directly.
- New persistent data uses dedicated BoltDB buckets. Missing buckets and missing additive fields are valid pre-upgrade state and are initialized without rewriting existing entities.
- Safety actions must remain available when telemetry or audit persistence is degraded.
- No UI work starts until the corresponding backend implementation is merged and its OpenAPI contract is stable.
- Each implementation includes repository, controller, API, restart/recovery, and failure-path tests.

## Recommended implementation order

1. **Audit trail foundation.** Gives later state changes and overrides an event record.
2. **Dependency warnings.** Independent read model that can protect later mutations.
3. **Observed equipment state.** Adds an honest state model without changing control arbitration.
4. **Timed manual overrides.** Lands last because it requires a single command arbiter and consumes audit/state concepts.

Create one GitHub issue and one PR for each numbered capability. Closing #3323 means the proposal is resolved, not that the four capabilities are already implemented.
