# Timed manual equipment overrides

## Problem

A timed override is not a delayed second toggle. Timers, macros, ATO, temperature, and pH can all call `Subsystem.On` while a manual command is active. If those paths continue writing the outlet directly, automation can cancel the override early. If they are ignored, expiry cannot reliably restore the latest automatic intent.

The current equipment `on` field combines persisted desired state with the last output command. Timed overrides therefore require one arbitration path before an API can promise “return to automatic.”

## Decision

Introduce a command arbiter inside the equipment controller. Every equipment output request—API control, timer, macro, ATO, temperature, pH, startup synchronization, and override expiry—passes through it. No caller writes the outlet directly.

The arbiter tracks two intents per equipment item:

- `automatic_on`: the latest non-manual intent, updated even while an override is active;
- an optional manual override with `on`, `started_at`, and `expires_at`.

Effective output is the active override value when one exists; otherwise it is `automatic_on`. Expiry removes the override and reconciles the outlet to the latest automatic intent in the same serialized operation.

## API contract

Create or replace an override:

`PUT /api/equipment/{id}/override`

```json
{
  "on": true,
  "duration_seconds": 900
}
```

Cancel an override early:

`DELETE /api/equipment/{id}/override`

Read current arbitration state:

`GET /api/equipment/{id}/override`

```json
{
  "active": true,
  "on": true,
  "started_at": "2026-11-30T08:00:00Z",
  "expires_at": "2026-11-30T08:15:00Z",
  "automatic_on": false,
  "effective_on": true
}
```

`duration_seconds` is an integer from 60 through 86400. A second `PUT` atomically replaces the existing override and its expiry. `DELETE` is idempotent. The ordinary `/control` endpoint remains an untimed manual command for compatibility: it cancels any active override and applies the requested state immediately.

## Concurrency and lifecycle

- Serialize intent updates, override changes, expiry, persistence, and hardware reconciliation per equipment ID.
- Use a controller-owned scheduler with one cancellable expiry task per active override; do not start an untracked goroutine per request.
- Automation during an override updates `automatic_on` and emits an audit event but does not change effective output.
- On restart, load active overrides before subsystem workers start. Resume unexpired overrides and immediately expire elapsed ones into their stored automatic intent.
- When equipment is deleted, cancel its expiry task and delete its override record.
- A wall-clock jump is handled by comparing persisted UTC instants on every reconciliation; the scheduler is only a wake-up mechanism.

## Storage and migration

Create an `equipment_overrides` bucket keyed by equipment ID:

```json
{
  "equipment_id": "1",
  "on": true,
  "automatic_on": false,
  "started_at": "2026-11-30T08:00:00Z",
  "expires_at": "2026-11-30T08:15:00Z",
  "actor": "session:reef-pi"
}
```

Keep the existing persisted `Equipment.On` as the effective commanded state so existing clients retain its current meaning. When an override starts, seed `automatic_on` from `Equipment.On`; while the override is active, automatic requests update the override record's `automatic_on` without changing `Equipment.On` or the outlet. Expiry or cancellation applies `automatic_on` and updates `Equipment.On` through the normal reconciliation path.

Migration creates the bucket and treats every existing equipment `on` value as its initial automatic intent. No override is synthesized. Missing buckets mean no active overrides.

## Failure behavior

- Persist the override before reporting success. If persistence fails, do not claim the override is active.
- Turning equipment off remains possible when audit persistence fails.
- If the hardware write fails after persistence, retain the desired arbitration state, return an error, emit a controller error, and retry only through the existing explicit retry/reconciliation policy.
- Expiry reconciliation failure clears the expired override, records the failure, and leaves the commanded automatic intent visible; it must not extend the override silently.

## Implementation acceptance

- All equipment writers use the arbiter.
- Automation cannot change effective output during an active override but does update the post-expiry intent.
- Replacement, cancellation, restart recovery, deletion, and clock-skew cases are covered.
- API and repository tests cover duration bounds and idempotency.
- Override create, replace, cancel, expire, and suppressed automatic intents emit audit events.
