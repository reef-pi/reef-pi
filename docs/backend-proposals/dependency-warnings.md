# Dependency warnings before mutation

## Problem

Most modules already implement `InUse(depType, id)`, but the result is an untyped list of display names. Callers must know which loaded subsystems to query, disabled capabilities may not be loaded, and a name is not enough to navigate to or safely mutate the dependent resource.

Dependency information must be a backend read model. The UI must not reconstruct relationships from module payloads.

## Decision

Add a dependency index service that returns structured inbound references for any supported resource. Initial scanners cover equipment/outlets used by timers, macros, ATO, temperature, pH, and dosers, then expand by resource type.

`GET /api/dependencies/{resource_type}/{resource_id}?operation=delete` returns:

```json
{
  "target": {"type": "equipment", "id": "1", "name": "Return Pump"},
  "operation": "delete",
  "revision": "sha256:...",
  "dependencies": [
    {
      "type": "timer",
      "id": "4",
      "name": "Night cycle",
      "relationship": "target",
      "severity": "blocking"
    }
  ]
}
```

Supported operations begin with `delete`, `disable`, and `detach`. `severity` is `blocking` or `warning` and is assigned by backend policy, not the UI.

## Mutation policy

- Delete returns `409 Conflict` with the same structured dependency payload when blocking references exist.
- Disable may proceed only when the module's policy marks every dependency as a warning. Safety-controller references are blocking until their owning configuration is disabled or detached.
- The first implementation provides no generic `force=true`. Destructive bypasses require a separate maintainer decision.
- Mutations accept an optional `dependency_revision`. If supplied and the graph changed, return `409` so a confirmation cannot approve a stale impact set.
- Existing clients that do not preflight still receive a complete `409` response and can recover safely.

## Index architecture

Define a small backend model:

```text
ResourceRef { type, id, name }
Dependency { source ResourceRef, target ResourceRef, relationship, severity }
DependencyReport { target, operation, revision, dependencies }
```

Use pure, module-owned scanners over stored configuration rather than relying only on loaded subsystem instances. This ensures references remain visible when a capability is disabled. Each scanner knows its own schema and emits typed edges; the central service only aggregates, sorts, deduplicates, and hashes them.

The existing `InUse` methods remain during migration. Implementation tests compare their supported relationships with the new scanner output before API mutations switch to the index.

Initial relationship inventory:

| Source | Target | Relationship |
|---|---|---|
| Timer | equipment, macro, ATO, camera, doser, lighting, pH, temperature | `target` |
| Macro step | equipment, macro, ATO, doser, pH, temperature, timer | `step` |
| ATO | equipment or macro; inlet | `pump`, `sensor` |
| Temperature | heater/cooler equipment; sensor | `heater`, `cooler`, `sensor` |
| pH | upper/lower equipment or macro; analog input | `upper_control`, `lower_control`, `sensor` |
| Doser | jack | `jack` |
| Equipment | outlet | `outlet` |

## Storage and migration

The dependency graph is derived from authoritative module records and is not stored as a second database. Reports are computed on demand; a bounded cache may be added only with invalidation on every relevant repository mutation.

No database migration is required. The API revision is a deterministic hash of the sorted target and dependency tuples, not a persisted revision counter.

## Errors and security

- Unknown resource types return `400`; missing targets return `404`.
- A malformed record in one scanner fails the report with `500` and blocks destructive mutation. Partial dependency data must not be presented as complete.
- Responses include identifiers and names already available to the authenticated local user and never include secrets or full configuration payloads.
- Dependency reports and rejected mutations emit audit events once the audit service exists.

## Implementation acceptance

- Disabled modules still contribute dependencies from storage.
- Reports are stable, sorted, deduplicated, and carry a deterministic revision.
- Delete and safety-sensitive disable operations cannot bypass blocking references.
- Tests cover every relationship in the inventory, stale revisions, malformed stored data, and concurrent graph changes.
- OpenAPI exposes the structured `409` response for protected mutations.
