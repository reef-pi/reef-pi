# Raspberry Pi frontend performance

## Environment

| Property | Value |
| --- | --- |
| Raspberry Pi | Raspberry Pi 3 Model A Plus Rev 1.0 |
| Architecture | aarch64 |
| Browser host | Linux workstation, 1280 × 720 CSS px |
| Client OS | Linux 7.0.0-48-generic x86_64 |
| Chrome | 159.0.8154.6 |
| Connection | Wi-Fi LAN via SSH loopback forward, separate Pi process sampler |

## Artifacts

| Variant | Ref | SHA |
| --- | --- | --- |
| Baseline | 6.0 | e5269b69298e1ddb001c854a60c0627ca92ad144 |
| Candidate | 0405cb589b8b31aeb2154b2c7675ee1cb1db8032 | 0405cb589b8b31aeb2154b2c7675ee1cb1db8032 |

## Comparison

| Metric | Kind | Baseline median | Baseline p95 | Baseline MAD | Candidate median | Candidate p95 | Candidate MAD | Delta | Delta % | Material | Disposition |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| bundle:css:gzip | bytes | 119810.00 | 119810.00 | 0.00 | 14066.00 | 14066.00 | 0.00 | -105744.00 | -88.26% | no | not required |
| bundle:css:raw | bytes | 519247.00 | 519247.00 | 0.00 | 97982.00 | 97982.00 | 0.00 | -421265.00 | -81.13% | no | not required |
| bundle:fonts:gzip | bytes | 0.00 | 0.00 | 0.00 | 82686.00 | 82686.00 | 0.00 | 82686.00 | n/a | yes | accepted: Offline typography is intentional. The fonts already use Unicode subsets. Only the Latin Manrope subset was requested during cold startup. (artifacts/candidate.json and candidate coldLoad.resources) |
| bundle:fonts:raw | bytes | 0.00 | 0.00 | 0.00 | 82584.00 | 82584.00 | 0.00 | 82584.00 | n/a | yes | accepted: Keep the four variable font subsets for offline use. The entire asset inventory is smaller than 6.0 even with these files. (artifacts/baseline.json and artifacts/candidate.json) |
| bundle:js:gzip | bytes | 3850981.00 | 3850981.00 | 0.00 | 488317.00 | 488317.00 | 0.00 | -3362664.00 | -87.32% | no | not required |
| bundle:js:raw | bytes | 13904306.00 | 13904306.00 | 0.00 | 1859732.00 | 1859732.00 | 0.00 | -12044574.00 | -86.62% | no | not required |
| cold-load | timing | 1291.11 | 1874.74 | 90.38 | 377.07 | 391.26 | 9.39 | -914.04 | -70.80% | no | not required |
| polling:cpu-mean | cpu | 0.09 | 0.09 | 0.00 | 0.13 | 0.14 | 0.00 | 0.05 | 52.71% | yes | split: Both medians are below 0.15% normalized CPU. Development temperature simulation refreshes equipment every five seconds alongside the saved panel. Share the equipment poll with the panel while preserving freshness when the temperature tile is absent. (sampler/*.csv and rounds/*.json polling.resources) |
| polling:cpu-peak | cpu | 1.19 | 1.44 | 0.23 | 1.44 | 1.68 | 0.24 | 0.25 | 21.15% | yes | split: Compare the peak again after consolidating duplicate equipment GETs. One-second samples on a four-core Pi are quantized by process ticks. (sampler/*.csv and rounds/*.json polling.resources) |
| polling:rss-mean | rss | 21552.55 | 21613.90 | 61.35 | 21850.00 | 21899.32 | 49.32 | 297.45 | 1.38% | no | not required |
| polling:rss-peak | rss | 21716.00 | 21756.00 | 28.00 | 22040.00 | 22156.00 | 80.00 | 324.00 | 1.49% | no | not required |
| route-sequence | timing | 346.84 | 378.39 | 18.44 | 491.74 | 522.89 | 3.66 | 144.90 | 41.78% | yes | split: The desktop sequence remains slower. Profile shell render commits and defer chart work outside the active route. The compact drawer fix addresses a separate delay. (rounds/*.json aggregate.durationMs and profiles/) |
| route:ato | timing | 31.42 | 31.70 | 0.11 | 62.27 | 64.22 | 1.18 | 30.85 | 98.19% | no | not required |
| route:configuration-settings | timing | 34.15 | 34.73 | 0.34 | 66.52 | 68.07 | 1.55 | 32.37 | 94.79% | no | not required |
| route:dashboard | timing | 29.51 | 30.90 | 0.22 | 42.37 | 43.72 | 1.34 | 12.86 | 43.58% | no | not required |
| route:doser | timing | 31.67 | 32.03 | 0.36 | 48.53 | 57.57 | 0.49 | 16.86 | 53.26% | no | not required |
| route:equipment | timing | 41.21 | 48.61 | 3.23 | 64.13 | 66.73 | 1.85 | 22.92 | 55.61% | no | not required |
| route:lighting | timing | 29.95 | 30.76 | 0.03 | 61.52 | 61.90 | 0.32 | 31.58 | 105.44% | no | not required |
| route:macro | timing | 32.64 | 33.34 | 0.27 | 49.86 | 50.76 | 0.50 | 17.22 | 52.74% | no | not required |
| route:ph | timing | 31.44 | 33.22 | 0.07 | 48.88 | 49.14 | 0.26 | 17.44 | 55.47% | no | not required |
| route:temperature | timing | 32.80 | 38.26 | 1.50 | 62.90 | 65.24 | 2.34 | 30.10 | 91.75% | no | not required |
| route:timers | timing | 31.89 | 32.96 | 0.10 | 47.60 | 49.58 | 0.41 | 15.71 | 49.26% | no | not required |

## Raw evidence

- [artifacts/baseline.json](artifacts/baseline.json)
- [artifacts/candidate.json](artifacts/candidate.json)
- [dispositions.json](dispositions.json)
- [environment.json](environment.json)
- [rounds/baseline-1.json](rounds/baseline-1.json)
- [rounds/baseline-2.json](rounds/baseline-2.json)
- [rounds/baseline-3.json](rounds/baseline-3.json)
- [rounds/baseline-4.json](rounds/baseline-4.json)
- [rounds/baseline-5.json](rounds/baseline-5.json)
- [rounds/candidate-1.json](rounds/candidate-1.json)
- [rounds/candidate-2.json](rounds/candidate-2.json)
- [rounds/candidate-3.json](rounds/candidate-3.json)
- [rounds/candidate-4.json](rounds/candidate-4.json)
- [rounds/candidate-5.json](rounds/candidate-5.json)
- [sampler/baseline-1.csv](sampler/baseline-1.csv)
- [sampler/baseline-2.csv](sampler/baseline-2.csv)
- [sampler/baseline-3.csv](sampler/baseline-3.csv)
- [sampler/baseline-4.csv](sampler/baseline-4.csv)
- [sampler/baseline-5.csv](sampler/baseline-5.csv)
- [sampler/candidate-1.csv](sampler/candidate-1.csv)
- [sampler/candidate-2.csv](sampler/candidate-2.csv)
- [sampler/candidate-3.csv](sampler/candidate-3.csv)
- [sampler/candidate-4.csv](sampler/candidate-4.csv)
- [sampler/candidate-5.csv](sampler/candidate-5.csv)

## Invalid rounds

None.
