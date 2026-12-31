# Observed equipment state

## Problem

`equipment.Equipment.On` is persisted commanded state. `Outlets.Configure` writes a HAL digital output, and the HAL output interface exposes `LastState() (bool, error)`. Drivers that ask the device (Tasmota, ESPHome, WLED) return its answer; the others return the state they last wrote with `hal.ErrStateNotReported`. Neither is proof that a relay switched or a device is drawing power. Presenting any of those values as physical activity would overstate what reef-pi knows.

The backend needs to expose commanded, driver-reported, and independently observed state without collapsing them into one boolean.

## Decision

Add a read-only state resource for equipment. Keep the existing `on` property unchanged for compatibility and describe it explicitly as commanded state.

`GET /api/equipment/{id}/state` returns:

```json
{
  "equipment_id": "1",
  "commanded_on": true,
  "reported": {
    "state": "on",
    "source": "driver_latch",
    "sampled_at": "2026-11-30T08:00:00Z"
  },
  "observed": {
    "state": "unknown",
    "source": "none",
    "sampled_at": null
  }
}
```

`state` is `on`, `off`, or `unknown`. `reported` describes the output driver's view. `observed` is reserved for an independent feedback signal and must be `unknown` when no such signal exists. The API must never copy commanded or driver-latch state into `observed`.

The list and detail equipment responses may later embed this same object as an additive `state` property, but the dedicated endpoint is the first implementation so read failures do not break configuration reads.

## Feedback configuration

Add optional equipment configuration fields only when feedback implementation begins:

```yaml
feedback_inlet: string | null
feedback_reverse: boolean
feedback_stale_after_seconds: integer
```

An inlet-backed feedback signal is the first supported physical observation. `feedback_reverse` normalizes normally-closed sensors. `feedback_stale_after_seconds` controls when the last successful sample becomes `unknown`; it does not preserve a stale `on` or `off` claim.

Drivers report what the device answers through `DigitalOutputPin.LastState()`. The equipment controller reads it about once a minute and returns it as `reported`, beside `commanded_on` (#3560). It never changes `on` or switches the device back; a disagreement reported by the device is logged under Errors once. A device's answer is still not promoted to physical observation.

## Controller boundary

Add an equipment state service behind the equipment controller:

- read `Equipment.On` for commanded state;
- resolve the outlet and call `LastState()` for driver-reported state;
- read the configured feedback inlet for observed state;
- normalize outlet and feedback polarity;
- timestamp each successful sample independently;
- return partial state with `unknown` for an unavailable source instead of failing the whole response.

Telemetry may emit commanded, reported, and observed series under distinct metric names. Existing `equipment/<name>-state` retains its current commanded meaning until a separately announced deprecation.

## Storage and migration

Feedback configuration is additive to the existing `equipment` records. Go zero values mean no feedback is configured, so old records require no rewrite.

Live samples are not persisted to the equipment record. The controller keeps the last sample of each equipment in memory, taken by its periodic read, and the endpoint returns it without touching hardware. A command drops the sample, so `reported` is `unknown` until the next read. Historical values belong in telemetry, not configuration storage.

On upgrade:

1. old equipment JSON unmarshals with empty feedback fields;
2. commanded state continues to come from `on`;
3. driver-reported state is available when the outlet resolves;
4. observed state is `unknown` until feedback is configured and sampled successfully.

## Errors and safety

- Missing equipment returns `404`.
- A missing outlet, unavailable driver, or failed feedback read returns `200` with the affected source set to `unknown` and a machine-readable source error; it does not invent a value.
- State reads never write hardware.
- A disagreement between commanded, reported, and observed values is returned verbatim and can emit an alert; the backend does not auto-correct hardware from a read request.

## Implementation acceptance

- OpenAPI distinguishes commanded, reported, and observed values.
- Tests prove that `LastState()` cannot populate `observed`.
- Reverse outlet and reverse feedback configurations normalize correctly.
- Read failures degrade only the affected source to `unknown`.
- Existing equipment JSON and clients remain compatible.
