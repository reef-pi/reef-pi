# Peripheral drivers

These packages implement the [hardware interfaces](../hal/). See the
[controller factory registry](../controller/device_manager/drivers/factories.go)
for the drivers available in reef-pi.

## Currently available drivers

- Kasa hs300, hs303, hs103, hs110 smart switches and power strips
- Digital Loggers [web power switch](https://dlidirect.com/products/new-pro-switch)
- Tasmota based smart outlets
- reef-pi open source ph_board: ADS1115 based pH circuits
- PCA9685 PWM driver
- ADS1x15 Analog to digital converter
- Atlas Scientific ezo ph circuit
- Blue acro pico-board: ATSAMD10 pH adapter for the blueAcro Pico board
- ESP32, Shelly and SHT3x devices
- File-backed I/O and HT16K33 displays
- Pulse output (hall effect) water flow meters on Raspberry Pi GPIO: see [flowmeter](flowmeter/README.md)

## Optional MP3 driver

Build with `go build -tags mp3 ./drivers/mp3`. On Debian, install
`libasound2-dev` first. The controller does not register this driver,
so normal builds and tests do not need ALSA development headers.

## License

Copyright:: Copyright (c) 2025 Ranjib Dey.
License:: Apache License, Version 2.0

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
