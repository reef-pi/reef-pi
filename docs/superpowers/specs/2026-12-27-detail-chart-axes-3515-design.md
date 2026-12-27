# Detail Chart Axes Design

## Intent

ATO, temperature, and pH detail summaries must explain their readings without requiring hover. Users need to see the selected time extent, local time progression, and measurement range at a glance while working beside a tank on desktop or phone.

## Goals

- Keep the existing five range choices and existing retained data; make each selected window visibly distinct by plotting against its full requested time domain.
- Add readable local-time X ticks and true-data Y ticks with the correct unit: seconds for ATO pump usage, the configured temperature unit, and the configured pH unit.
- Show an explicit `Showing …` extent and a full weekday/date/time tooltip using the browser's existing local timezone convention.
- Preserve sparse, single-point, constant, malformed, missing, and empty-series behavior without forcing zero into a measurement domain or inventing readings.
- Preserve keyboard, pointer, touch, responsive, theme, and dashboard behavior.

## Non-goals and anti-goals

- No dashboard chart changes, backend/API changes, retention changes, controller-setting changes, or new chart dependency.
- No broader visual redesign, new palette, new font, raw color literal, or feature flag.
- Do not interpolate missing readings or imply that an axis tick is a recorded observation.

## Constraints

- Use `var(--reefpi-*)` tokens and existing Manrope/JetBrains Mono typography.
- Maintain at least 44px range targets and visible keyboard focus.
- Preserve recent raw samples over overlapping hourly rollups; use rollups only to extend the long-range history.
- Treat the current Mac dev-daemon startup crash as an environment limitation, not a reason to alter backend scope.

## Approaches considered

1. **Detail-only wrapper around existing primitives (selected).** A shared detail-chart component owns range state, full-window domain, visible extent, filtering, empty messaging, and opt-in axes on `Sparkline`. Default `Sparkline` rendering remains byte-for-byte in the dashboard path. This is the narrowest change and reuses the existing keyboard/pointer behavior.
2. **Replace detail summaries with Recharts.** Rejected because it duplicates the current component stack and would require rebuilding keyboard/touch semantics while increasing dashboard-adjacent regression risk.
3. **Turn axes on for every Sparkline.** Rejected because dashboard widgets intentionally remain compact and are explicitly out of scope.

## Design

- Add pure time-series helpers for the five ranges, full local tooltip text, responsive tick labels, explicit extent text, and safe filtering.
- Add a reusable `DetailChart` that renders the existing `RangeSelector`, a live textual extent, and an axes-enabled `Sparkline`. The chart always uses `[now - selected range, now]` for X, so sparse data cannot make 1h and 30d look identical.
- Extend `Sparkline` only through optional props: axes, X domain, unit, and accessible label. Axis-off behavior remains unchanged.
- Y ticks derive only from finite displayed values. Nonconstant data shows min/mid/max; constant or single-point data shows the observed value once, centered visually.
- Short windows show local time and surface a date at transitions; 7d/30d ticks show weekday/date. Tooltips show weekday, full date, local time, value, and unit.
- Merge pH hourly history with recent samples using the same overlap rule already used by temperature; ATO and temperature keep their existing retrieval semantics.
- Empty windows retain the range selector and extent, then show the route's existing empty copy. Missing/malformed points never reach the SVG.

## Verification

- Unit tests cover all five ranges, day/month transitions, full tooltip content, single/constant/sparse/malformed/empty data, units, focus, touch, and unchanged axis-off markup.
- Route tests cover ATO, temperature, and pH wiring plus pH rollup merging.
- Browser regressions cover desktop/mobile/landscape, range selection, keyboard focus, touch-sized targets, overflow, themes, and the absence of axes on dashboard sparklines.
- Synthetic before/after screenshots document the component at desktop and mobile sizes. Live tank/Pi verification is intentionally excluded.
