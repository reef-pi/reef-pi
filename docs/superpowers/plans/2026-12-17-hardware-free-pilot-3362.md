# Dashboard verification pilot implementation plan

**Goal** — Exercise the accepted freshness rule for #3362 and supply reproducible review evidence.

**Architecture** — Use the existing dashboard tile suite's fixed clock and mocked time series. Check rendered status through PhTile without starting a server.

**Tech stack** — Node.js, npm, Jest, jsdom and React static rendering.

## 1. Establish the baseline

- [ ] Confirm the exact base in the [spec](../specs/2026-12-17-hardware-free-pilot-3362-design.md) and record Node and npm versions.
- [ ] Run the suite below on the base and require a clean pass.

```sh
npm run jest -- --runInBand --runTestsByPath front-end/design-system/ui_kits/reef-pi-app/dashboard/dashboard_tiles.test.js
```

## 2. Exercise the boundary

- [ ] In the suite above add two it.each cases for ages 30000 and 30001 ms. Mock one point at Date.now() minus the age, render PhTile with period 15 and assert the telemetry status is current and stale respectively.
- [ ] In a temporary export of the base, overlay the test and change only the comparison in the adjacent TelemetryStatus.jsx from > to >=. Run the suite and require only the equality case to fail.
- [ ] Run the unchanged production code with the new tests. Require both cases and the entire suite to pass. Run StandardJS on the test file.

## 3. Submit for review

- [ ] Commit the test, verify the diff against the pinned base and repeat the suite at the recorded head.
- [ ] Push only the feature branch. Open a draft PR with the spec's evidence, simulation limits and a link to #3362. Leave merge to a maintainer.
