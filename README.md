# reef-pi

An open source reef tank controller based on Raspberry Pi

[![GitHub release](https://img.shields.io/github/release/reef-pi/reef-pi.svg)](https://github.com/reef-pi/reef-pi/releases)
![Build Status(backend)](https://github.com/reef-pi/reef-pi/actions/workflows/go.yml/badge.svg?branch=main)
![Build Status(frontend)](https://github.com/reef-pi/reef-pi/actions/workflows/jest.yml/badge.svg?branch=main)
![Build Status(smoke)](https://github.com/reef-pi/reef-pi/actions/workflows/smoke_.yml/badge.svg?branch=main)
![Build Status(package)](https://github.com/reef-pi/reef-pi/actions/workflows/deb.yml/badge.svg?branch=main)

[![Coverage Status](https://coveralls.io/repos/github/reef-pi/reef-pi/badge.svg?branch=main)](https://coveralls.io/github/reef-pi/reef-pi?branch=main)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://github.com/reef-pi/reef-pi/blob/main/LICENSE.txt)
[![GoDoc](https://godoc.org/github.com/reef-pi/reef-pi?status.svg)](https://godoc.org/github.com/reef-pi/reef-pi)

## Introduction

[reef-pi](http://reef-pi.com) is an opensource [reef tank](https://en.wikipedia.org/wiki/Reef_aquarium) controller based on  [Raspberry Pi](https://www.raspberrypi.org/). This is the software repository for reef-pi. If you are trying to build a physical controller to automate your reef tank, use reef-pi [website](http://reef-pi.com). If you are new to reef keeping and want to know about the hobby use one of the online forums such as [reef2reef](https://www.reef2reef.com/) or [nano-reef](https://www.nano-reef.com/)(for smaller reef tanks).


reef-pi is an [award winning](https://makerfaire.com/maker/entry/60569/), modular, do it yourself (DIY) project that aims to provide a hackable, affordable reef tank automation platform using easy to learn electronics. Apart from Raspberry Pi, reef-pi uses a handful of additional electronics boards from [adafruit](https://www.adafruit.com/), a open hardware, community-focused electronics company. reef-pi is under active development. Follow reef2reef [thread](http://www.reef2reef.com/threads/reef-pi-an-open-source-raspberry-pi-based-reef-tank-controller.289256/) if you want to stay up to date with reef-pi development. Use the build guides on reef-pi [website](http://reef-pi.com)


## Features

- Web browser based user interface
- On-demand & timer based control of equipment
- Sunrise to sunset LED lighting automation
- Temperature monitoring and control
- pH monitoring
- Dosing pump (peristaltic pumps) control
- Auto Top off
- Email alerts, charts, and dashboard capabilities. [Adafruit.io](https://io.adafruit.com/) based telemetry for monitoring.
- On-demand or automatic tank photo capture with google drive upload using pi camera

## MQTT inlet telemetry

When MQTT telemetry is enabled, reef-pi publishes inlet state as
`{prefix}/inlet_<inlet-name>_state` (with the name normalized to lowercase
underscores). State is sampled once per second and published initially and
whenever it changes. ATO controllers continue publishing their existing
`{prefix}/ato_<ato-name>_state` topic for compatibility.

## mDNS discovery

reef-pi announces itself on the local network through avahi-daemon, so
clients such as Home Assistant can find it without its IP address. It
publishes the `_reef-pi._tcp` service, and `_http._tcp` (or `_https._tcp`
with HTTPS on), under the controller's name, on the API server's port, with
these TXT records:

| Key | Value |
|---|---|
| `path` | `/` |
| `https` | `1` with HTTPS on, otherwise `0` |
| `version` | reef-pi version |
| `id` | stable id of the controller, derived from `/etc/machine-id` without revealing it |

If another device already uses the name, avahi picks another one, such as
`reef-pi #2`. Nothing is announced when the API server listens on loopback
only, or when avahi-daemon is not running; turn it off with *Announce on the
local network (mDNS)* in Settings. Check it with
`avahi-browse --resolve --terminate _reef-pi._tcp`.

## Author
 -[Ranjib Dey](https://ranjib.github.io/)

## Snapshot Builds

After every change published to the `main` branch, the [deb workflow](https://github.com/reef-pi/reef-pi/actions/workflows/deb.yml) automatically builds and uploads Debian packages as GitHub Actions artifacts. These snapshot builds are available for 30 days.

To download a snapshot build:

1. Go to the [deb workflow runs](https://github.com/reef-pi/reef-pi/actions/workflows/deb.yml).
2. Click on the latest successful run on the `main` branch.
3. Scroll down to the **Artifacts** section at the bottom of the run page.
4. Download the package for your target platform:
   - `x86-debian-package` — for x86 machines
   - `pi0-debian-package` — for Raspberry Pi Zero
   - `pi3-debian-package` — for Raspberry Pi 3 (and compatible boards)

Each artifact is a `.zip` file containing the `.deb` package. Extract the archive and install the package with:

```sh
dpkg -i reef-pi-*.deb
```

## Development

To ensure a good development process please follow the Code Of Conduct and the Pull Request Template. To setup your development environment please read [this document](https://reef-pi.github.io/additional-documentation/development/).

### Hardware packages

The controller and hardware packages share the root Go module. Run `make test` for
the full suite or `go test ./hal/... ./drivers/... ./rpi/...` for hardware tests.

- [hal](hal/) defines the interfaces that the controller uses for device I/O.
- [drivers](drivers/) implements support for peripheral devices.
- [rpi](rpi/) provides Raspberry Pi GPIO, I²C, PWM and the board driver.

For external Go projects, insert `reef-pi/` before the package name in each
former import path. For example, use `github.com/reef-pi/reef-pi/rpi/i2c`.
Update all three package families together so driver interfaces use the same types.

## Internationalization

If you want to edit or provide translations to the project, please follow the [guide for internationalization](i18n.md).

Currently available languages (but not completed):

- English
- French
- Italian
- German
- Hindi
- Persian
- Spanish

## Acknowledgments

reef-pi would not be possible without these awesome things:

  - [Raspberry Pi Foundation](https://www.raspberrypi.org/)
  - [Adafruit.com](https://www.adafruit.com/) for all peripheral boards, tutorials.
  - [go](https://golang.org/), the programming language that powers reef-pi non-ui parts.
  - [react](https://reactjs.org/), a javascript framework used by reef-pi user interface.
  - [github](https://github.com/), the social coding platform that provide reef-pi code, website and release package hosting.
  - [embd](http://embd.kidoman.io/), go based IoT library used by reef-pi.
  - [reef2reef](https://www.reef2reef.com/), worlds largets reef tank user forum where reef-pi's original discussion thread is hosted.
  - [travis ci](https://travis-ci.org/) for continuous integration service
