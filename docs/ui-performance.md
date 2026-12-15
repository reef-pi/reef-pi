# UI performance evidence

This document separates reproducible shipped-asset evidence from measurements that require a representative Raspberry Pi and a phone over LAN. Static byte totals do not establish first-load, route-change, CPU, memory, or perceived-speed results.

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

Run this only when a representative device and phone-over-LAN test environment are available. Do not change controller configuration or activate equipment during the run.

### Fixed test matrix

- Device: Raspberry Pi 3 class, with Pi Zero 2 W as a separate row if available; record model, revision, OS image, storage, power supply, and temperature.
- Software: one installed package per trial, recording the package SHA-256, commit, lockfile SHA-256, and server configuration. Compare the pre-redesign release and current package in separate clean trials.
- Phone: one physical phone, one browser version, one private profile, and a fixed viewport of 390 × 844 CSS pixels. Record device model, browser version, DPR, and orientation.
- Network: same access point and band for every trial; record whether the Pi is wired or wireless and keep the phone stationary.
- Routes: sign-in, dashboard, configuration, and one representative equipment page. Use the same seeded controller state for both packages.

### Cold-load trials

1. Reboot the Pi and wait for the controller service to report ready.
2. On the phone, create a fresh private browser context or clear the site data. Do not use a development server.
3. Load the sign-in route and record DNS, connection, request, response, DOM-content-loaded, load, and first-contentful-paint timings when the browser exposes them. Also record the time until the dashboard is visibly usable after authentication.
4. Repeat five times, starting each trial with a fresh browser context. Record every sample; report median and p95, not only the best run.

### Repeat and route-change trials

1. Keep one browser context and authenticated session open after a cold trial.
2. Navigate through dashboard → configuration → equipment → dashboard ten times in the same order.
3. Record each route-change duration and note failed requests, console errors, blank states, or re-authentication.
4. Report median, p95, and the full sample count. Do not combine cold and warm samples.

### CPU and memory trials

Run the sampler on the Pi for the full browser sequence, using the service's main PID:

```bash
pid="$(systemctl show -p MainPID --value reef-pi)"
date -Is > benchmark-metadata.txt
systemctl status --no-pager reef-pi >> benchmark-metadata.txt
free -h > memory-before.txt
pidstat -u -r -p "$pid" 1 1 > reef-pi-pidstat.txt &
sampler_pid=$!
```

Run the phone sequence in the same shell session, then stop the sampler:

```bash
kill "$sampler_pid"
wait "$sampler_pid" || true
free -h > memory-after.txt
```

The first command captures the idle baseline as `memory-before.txt`; the second captures the post-sequence sample as `memory-after.txt`. If `pidstat` is unavailable, record that fact rather than installing tooling mid-trial. Report controller CPU, RSS, and swap before, during, and after the browser sequence. A service restart or reboot is a trial boundary.

### Evidence package

Keep one machine-readable result per trial containing the package identity, device/browser/network metadata, viewport, raw timing samples, CPU/RSS samples, errors, and the exact commands used. Real Pi/phone timings and resource measurements remain unmeasured until this protocol is run.
