# Raspberry Pi frontend performance

## Environment

| Property | Value |
| --- | --- |
| Raspberry Pi | Raspberry Pi 3 Model A Plus Rev 1.0 |
| Architecture | armv7l |
| Browser host | workstation |
| Client OS | Linux 6.8.0-151-generic x86_64 |
| Chrome | 159.0.8154.6 |
| Connection | Linux Chromium to the Pi over LAN (Pi wlan0), SSH sampler |

## Artifacts

| Variant | Ref | SHA |
| --- | --- | --- |
| Baseline | 6.0 | e5269b69298e1ddb001c854a60c0627ca92ad144 |
| Candidate | 3213b55b128e3bd991691b8cadf74aaf20a30d6f | 3213b55b128e3bd991691b8cadf74aaf20a30d6f |

## Comparison

| Metric | Kind | Baseline median | Baseline p95 | Baseline MAD | Candidate median | Candidate p95 | Candidate MAD | Delta | Delta % | Material | Disposition |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| bundle:css:gzip | bytes | 119810.00 | 119810.00 | 0.00 | 13966.00 | 13966.00 | 0.00 | -105844.00 | -88.34% | no | not required |
| bundle:css:raw | bytes | 519247.00 | 519247.00 | 0.00 | 97032.00 | 97032.00 | 0.00 | -422215.00 | -81.31% | no | not required |
| bundle:fonts:gzip | bytes | 0.00 | 0.00 | 0.00 | 82686.00 | 82686.00 | 0.00 | 82686.00 | n/a | yes | split: Track the added asset cost separately in the frontend size review. (artifacts/baseline.json and artifacts/candidate.json) |
| bundle:fonts:raw | bytes | 0.00 | 0.00 | 0.00 | 82584.00 | 82584.00 | 0.00 | 82584.00 | n/a | yes | split: Track the added asset cost separately in the frontend size review. (artifacts/baseline.json and artifacts/candidate.json) |
| bundle:js:gzip | bytes | 3850981.00 | 3850981.00 | 0.00 | 474139.00 | 474139.00 | 0.00 | -3376842.00 | -87.69% | no | not required |
| bundle:js:raw | bytes | 13904306.00 | 13904306.00 | 0.00 | 1814421.00 | 1814421.00 | 0.00 | -12089885.00 | -86.95% | no | not required |
| cold-load | timing | 1214.60 | 1301.78 | 27.70 | 281.98 | 323.40 | 9.16 | -932.61 | -76.78% | no | not required |
| polling:cpu-mean | cpu | 0.05 | 0.05 | 0.00 | 0.06 | 0.06 | 0.00 | 0.01 | 12.31% | yes | split: Repeat with a longer polling window. The relative threshold was crossed at less than 0.1% mean normalized CPU for both variants. (sampler/ CSV files for five alternating pairs) |
| polling:cpu-peak | cpu | 0.24 | 0.24 | 0.00 | 0.24 | 0.48 | 0.00 | -0.00 | -0.96% | no | not required |
| polling:rss-mean | rss | 19092.00 | 19820.00 | 516.00 | 18968.00 | 20388.00 | 196.00 | -124.00 | -0.65% | no | not required |
| polling:rss-peak | rss | 19092.00 | 19820.00 | 516.00 | 18968.00 | 20388.00 | 196.00 | -124.00 | -0.65% | no | not required |
| route-sequence | timing | 357.14 | 368.24 | 10.08 | 596.65 | 622.05 | 21.63 | 239.52 | 67.07% | yes | split: Profile the slower in-app navigation separately using the same seeded route sequence. (rounds/ JSON files for five alternating pairs) |
| route:ato | timing | 30.94 | 31.84 | 0.89 | 60.90 | 62.19 | 0.71 | 29.95 | 96.80% | no | not required |
| route:configuration-settings | timing | 35.19 | 49.19 | 1.25 | 68.51 | 69.49 | 0.65 | 33.32 | 94.68% | no | not required |
| route:dashboard | timing | 59.05 | 61.44 | 2.39 | 42.66 | 43.43 | 0.61 | -16.39 | -27.75% | no | not required |
| route:doser | timing | 30.71 | 31.35 | 0.64 | 65.05 | 65.58 | 0.53 | 34.34 | 111.82% | no | not required |
| route:equipment | timing | 36.24 | 50.07 | 2.38 | 62.76 | 70.77 | 4.63 | 26.52 | 73.18% | no | not required |
| route:lighting | timing | 28.68 | 29.47 | 0.59 | 63.10 | 64.97 | 1.26 | 34.42 | 120.02% | no | not required |
| route:macro | timing | 33.43 | 33.70 | 0.22 | 66.52 | 67.46 | 0.88 | 33.09 | 98.99% | no | not required |
| route:ph | timing | 29.63 | 33.58 | 0.62 | 64.30 | 65.18 | 0.88 | 34.67 | 117.02% | no | not required |
| route:temperature | timing | 41.31 | 42.20 | 0.89 | 64.53 | 70.61 | 2.12 | 23.22 | 56.20% | no | not required |
| route:timers | timing | 30.30 | 32.71 | 0.47 | 64.35 | 67.07 | 1.86 | 34.04 | 112.34% | no | not required |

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
