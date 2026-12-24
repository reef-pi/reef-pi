# Flow meter driver

`flow-meter` reads pulse output (hall effect) water flow meters wired to
Raspberry Pi GPIO pins. It replaces the separate pulse counting service and
`file-analog` set up from the Reef2Reef "Flow Meter Addon for reef-pi" guide.

Each meter becomes an analog input whose value is the flow rate in liters per
minute, averaged over the window. Use it from the pH tab like any other
analog sensor, for charts, alerts and control.

## Parameters

| Parameter | Example | Meaning |
| --- | --- | --- |
| GPIO Pins | `17,27` | BCM GPIO numbers, one per meter (2 to 27). |
| Calibration Factor | `7.5,4.5` | The meter's F number: pulses per second (Hz) at 1 L/min. Give one value for all meters or one per pin. |
| Window Seconds | `5` | How many seconds of pulses each reading averages (1 to 300). |
| Pull Up | off | Turn on the Pi's internal pull-up for open collector sensors with no pull-up of their own. |
| Dev Mode | off | Do not touch GPIO; meters read 0. |

Saving the driver creates one analog input per pin. A pin used by a flow meter
can't also be an inlet or used by the `rpi` driver.

## Wiring

Most meters run on 5 V and their signal is 5 V too. The Pi's GPIO pins take
3.3 V, so put a voltage divider or a level shifter on the signal wire. Connect
the meter's ground to the Pi's ground.

## Using it in the pH tab

- **Units:** readings are L/min. To show gallons per hour, set the probe's
  transformer to `v * 15.8503`.
- **Low flow alert:** enable notifications with the minimum just below normal
  flow and the maximum well above it. A stopped pump, or an unplugged meter,
  reads 0 and raises the low alert.
- **Failsafe:** enable control and pick equipment or a macro as the "up"
  action. It runs while flow is below the minimum, so a macro can switch off a
  heater or skimmer when the return pump stops.
- **Calibration:** if a bucket test disagrees with the reading, calibrate the
  probe with the measured value.
