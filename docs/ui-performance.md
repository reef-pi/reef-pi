# UI performance evidence

This document separates reproducible shipped-asset evidence from measurements that require a representative Raspberry Pi and a browser client on the LAN. Static byte totals do not establish first-load, route-change, CPU, memory, or perceived-speed results.

## Reproducible asset inventory

`front-end/scripts/ui-asset-inventory.mjs` walks an extracted UI tree, hashes each regular file with a streaming read, and reports exact raw bytes by JavaScript, CSS, fonts, source maps, and other files. It does not execute or import anything from the scanned tree. Symlinks are ignored.

Extract packages without installing them:

```bash
unzip -q pi3-debian-package.zip -d artifact
dpkg-deb -x artifact/reef-pi-*.deb extracted
npm run --silent ui-asset-inventory -- extracted/var/lib/reef-pi/ui \
  --entry assets/js/home.t2o36-sR.js --pretty > current-assets.json
```

For the 6.0 release package, use its entry file instead:

```bash
dpkg-deb -x reef-pi-6.0-pi3.deb release
npm run --silent ui-asset-inventory -- release/var/lib/reef-pi/ui \
  --entry assets/js/main.23cb95d87067f28068f8.js --pretty > release-assets.json
```

The inventory is intended for extracted package contents, not a development server or an unbuilt source tree. The `rawJsCssFontsBytes` field is the sum of JavaScript, CSS, and font bytes; source maps remain a separate total.

## Static comparison recorded for #3319 / #3362

The inputs are public and independently identifiable:

| Input | Identity | JavaScript | CSS | Fonts | Raw JS/CSS/fonts | Source maps |
|---|---|---:|---:|---:|---:|---:|
| 6.0 Pi 3 release | `reef-pi-6.0-pi3.deb`, SHA-256 `5b2f0337c1445cda14c4fa38e37fd1097d779614b76239e743b781818f806c0a` | 2 / 13,882,480 B | 1 / 518,636 B | 0 / 0 B | **14,401,116 B** | 0 / 0 B |
| `main` package | commit `9025666af878cf14e984fd4466350961216c6058`, Actions run `47747856312`, artifact `16028378571` (ZIP SHA-256 `4291f571e6b3e72409087578d8a4f48a351b37e19142873ff4407343636d4c7b`), package SHA-256 `b7b28a6d53333c14a164d0531b5f47506e58041b53cf13bcc5965a1820d6a64d` | 3 / 1,814,477 B | 2 / 97,032 B | 4 / 82,584 B | **1,994,093 B** | 0 / 0 B |

The current package's app entry is `assets/js/home.t2o36-sR.js` at 675,785 bytes. The release app entry is `assets/js/main.23cb95d87067f28068f8.js` at 1,688,108 bytes. The two packages use different bundlers and chunk layouts, so entry-file comparisons are descriptive rather than causal. The raw static total is a byte delta only; it is not a speedup claim.

## On-device benchmark protocol

The automated benchmark compares two pinned UI builds on one disposable Raspberry Pi daemon. A Linux or macOS Chromium client collects dashboard and route timings. A sampler on the Pi records the daemon's CPU counters and resident memory during a fixed polling interval. The package inventories above describe a separate pair of artifacts.

- [Run the benchmark and reproduce the report](performance/README.md)
- [Read the Pi 3 Model A+ and Linux Chromium measurements](performance/results/3319/linux-pi3a/report.md)
- [Read the Trixie Pi 3 A+ repeat, polling corrections and compact drawer comparison](performance/results/3319/linux-pi3a-trixie/README.md)
