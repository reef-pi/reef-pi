# Audit trail for commands and configuration

## Problem

reef-pi logs operational messages and stores controller errors, but it has no queryable record that answers who requested a manual command, what configuration changed, whether it succeeded, or which automation caused an equipment transition. Ordinary process logs are not a durable audit API and may contain unstructured or sensitive text.

## Decision

Add an append-only audit service for security- and control-relevant events. The initial event set covers:

- manual equipment commands;
- timed override create, replace, cancel, and expiry;
- automatic equipment intents suppressed by an override;
- configuration create, update, and delete;
- dependency-blocked mutations;
- authentication success/failure without credentials or session tokens.

Audit is a backend service used by controllers and API handlers. UI console logging and telemetry are not audit sources.

## Event model

```json
{
  "id": "1842",
  "occurred_at": "2026-11-30T08:00:00.123Z",
  "actor": {"type": "session", "id": "reef-pi"},
  "origin": "api",
  "action": "equipment.control",
  "resource": {"type": "equipment", "id": "1", "name": "Return Pump"},
  "request_id": "01J...",
  "outcome": "succeeded",
  "changes": [
    {"field": "commanded_on", "before": false, "after": true}
  ],
  "error_code": null
}
```

`actor.type` is `session`, `subsystem`, or `system`. Automated callers use stable identities such as `subsystem:ato` or `subsystem:timer`. `origin` is `api`, `automation`, `startup`, or `recovery`. `outcome` is `attempted`, `succeeded`, `failed`, or `blocked`.

Store field-level changes for an allowlisted set of non-secret fields. Never store passwords, credential hashes, cookies, tokens, complete request bodies, or connector secrets. Values too large for the event limit are represented as `changed: true` without content.

## API contract

`GET /api/audit-events` supports:

- `limit` from 1 through 200, default 50;
- opaque `cursor` pagination, newest first;
- `resource_type` and `resource_id` together;
- `action`, `outcome`, `since`, and `until` filters.

Response:

```json
{
  "events": [],
  "next_cursor": null
}
```

There is no public create, update, or delete endpoint. Export can be added later as a streamed read endpoint after storage measurements on Raspberry Pi hardware.

## Storage and retention

Create an `audit_events` BoltDB bucket. Use its monotonically increasing sequence as the event ID and key so newest-first cursor scans do not require a secondary index. Store compact JSON values and RFC 3339 UTC timestamps.

Default retention is the newest 10,000 events or 30 days, whichever is smaller. Prune in bounded batches after startup and once per day; pruning must not delay hardware control. Retention becomes configurable only after Pi storage and query benchmarks justify it.

Migration creates the bucket and starts with an empty trail. Existing logs are not backfilled because their actor, schema, and redaction guarantees are insufficient.

## Write semantics and failure behavior

- Emit an `attempted` event before a manual command when possible, then a terminal event with the same `request_id`.
- A failed audit write never prevents an emergency off command or controller recovery action.
- For configuration changes, validate first, mutate second, then append the terminal event. Until the storage layer supports multi-bucket transactions, audit is durable but not transactionally atomic with module repositories.
- Audit write failures go to the existing controller error path with a stable error code and are never recursively audited.
- API responses for audited mutations include an additive request ID so operators can correlate a reported gap.

## Integration boundary

Pass actor and request IDs explicitly from authenticated API middleware into command/configuration services. Do not use package globals. Internal automation supplies a typed system actor. Repositories remain unaware of HTTP sessions; controllers decide the semantic action and redacted change set.

The audit service owns serialization, retention, filtering, and redaction enforcement. Callers cannot submit arbitrary maps as changes.

## Implementation acceptance

- Sequence IDs and cursor pagination remain stable across restart.
- Retention pruning is bounded and tested with more than 10,000 events.
- Redaction tests prove sensitive fields and raw request bodies cannot enter storage.
- Manual, automated, blocked, failed, startup, and recovery events carry distinct actors and origins.
- Audit storage failure cannot block equipment-off or recovery paths.
- The API has no mutation endpoint and requires the existing authenticated session.
