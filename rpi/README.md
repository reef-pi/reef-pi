# Raspberry Pi hardware

The [board driver](hal/) implements the shared [hardware interfaces](../hal/).
Lower-level access goes through the kernel's character devices and sysfs:

- [gpiochip](gpiochip/) finds the 40-pin header's GPIO chip by label, on Pi 1 to 5.
- [I²C](i2c/) talks to `/dev/i2c-N`; use the [mock I²C bus](i2c/mock.go) for tests without a board.
- [PWM](pwm/) drives the on-board PWM through `/sys/class/pwm`.

Direct register access through `/dev/gpiomem` is not used: it gives no
interrupts, races the kernel, and the Pi 5's RP1 chip has a different layout.
