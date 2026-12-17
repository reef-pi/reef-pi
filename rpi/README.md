# Raspberry Pi hardware

The [board driver](hal/) implements the shared [hardware interfaces](../hal/).
The [GPIO](gpio/), [I²C](i2c/) and [PWM](pwm/) packages provide lower-level access.
Use the [mock I²C bus](i2c/mock.go) for tests without a board.
