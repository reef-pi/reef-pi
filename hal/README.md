# Hardware abstraction layer

The [driver interfaces](driver.go) describe device capabilities and configuration.
The controller uses [digital pins](digital.go), [analog inputs](analog.go) and
[PWM channels](pwm.go) without depending on board-specific code.

See [drivers](../drivers/) for implementations or use the no-op factory in tests.

```go
import "github.com/reef-pi/reef-pi/hal"

func example() error {
    d, err := hal.NoopFactory().NewDriver(map[string]interface{}{"Sample Parameter": "test"}, nil)
    if err != nil {
        return err
    }
    return d.Close()
}
```
