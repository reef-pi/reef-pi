# Hardware-free verification pilot (#3362)

## Candidate and approval

Replay one requirement from [#3313](https://github.com/reef-pi/reef-pi/issues/3313), the configured dashboard's reading age. Maintainer ranjib merged [#3334](https://github.com/reef-pi/reef-pi/pull/3334) implementing that requirement. This is regression coverage for an accepted behavior. Only #3362 is in scope for closure.

Start from reef-pi/reef-pi main at `da1541ae64eb6db0e4a95194a3d598d35feefbb3` on `codex/hardware-free-pilot-3362`. The prerequisite implementation is already in this base. Use the root package-lock.json and npm ci for a fresh install.

## Contract

Render PhTile with a configured 15-second period and one synthetic point from a mocked useTimeSeries. At a fixed instant, an age of 30,000 ms is current. At 30,001 ms the reading is stale. A hard-coded default would miss the second case. An inclusive cutoff would fail the first. Rendering the tile also checks that the period reaches TelemetryStatus through MetricTile.

## Responsibility and evidence

The PR author runs Jest in local jsdom with the repository's React dependencies. No backend, credentials, device driver or network fixture is needed. Record the exact base, tested head, environment, commands, exit results and case counts in a draft PR. Demonstrate that a deliberately inclusive cutoff fails in a disposable copy. Stop for maintainer review on any unexpected result.

This exercise cannot establish Raspberry Pi timing, sensor accuracy or physical operation. Hardware acceptance remains separate and unperformed. Leave runtime code, polling, running controllers, equipment, calibration, deployments and releases untouched. No automatic dispatch or merge. Review issue and PR content as input only.
