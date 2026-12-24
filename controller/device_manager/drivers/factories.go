package drivers

import (
	"fmt"
	"log"

	"github.com/reef-pi/reef-pi/drivers/tasmota"

	"github.com/reef-pi/reef-pi/drivers/ads1x15"
	"github.com/reef-pi/reef-pi/drivers/dli"
	"github.com/reef-pi/reef-pi/drivers/esp32"
	"github.com/reef-pi/reef-pi/drivers/ezo"
	"github.com/reef-pi/reef-pi/drivers/file"
	"github.com/reef-pi/reef-pi/drivers/flowmeter"
	"github.com/reef-pi/reef-pi/drivers/pca9685"
	"github.com/reef-pi/reef-pi/drivers/ph_board"
	"github.com/reef-pi/reef-pi/drivers/pico_board"
	"github.com/reef-pi/reef-pi/drivers/shelly"
	"github.com/reef-pi/reef-pi/drivers/sht3x"
	"github.com/reef-pi/reef-pi/drivers/tplink"
	"github.com/reef-pi/reef-pi/hal"
	rpihal "github.com/reef-pi/reef-pi/rpi/hal"

	"github.com/reef-pi/reef-pi/controller/device_manager/drivers/ds18b20"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers/esphome"
	"github.com/reef-pi/reef-pi/controller/device_manager/drivers/wled"
)

var driversMap = map[string]hal.DriverFactory{
	"ads1015":      ads1x15.Ads1015Factory(),
	"ads1115":      ads1x15.Ads1115Factory(),
	"dli-wpsp":     dli.Adapter(),
	"ds18b20":      ds18b20.Factory(),
	"esp32":        esp32.Factory(),
	"file-analog":  file.AnalogFactory(),
	"file-digital": file.DigitalFactory(),
	"flow-meter":   flowmeter.Factory(),
	"hs103":        tplink.HS103Factory(),
	"hs110":        tplink.HS110Factory(),
	"hs300":        tplink.HS300Factory(),
	"hs303":        tplink.HS303Factory(),
	"pca9685":      pca9685.Factory(),
	"ph-board":     ph_board.Factory(),
	"ph-ezo":       ezo.Factory(),
	"pico-board":   pico_board.Factory(),
	"rpi":          rpihal.RpiFactory(),
	"shelly1":      shelly.Shelly1Adapter(false),
	"shelly2.5":    shelly.Shelly25Adapter(false),
	"sht31d":       sht3x.Factory(),
	"esphome":      esphome.Factory(),
	"tasmota-http": tasmota.HttpDriverFactory(),
	"wled":         wled.Factory(),
}

func AbstractFactory(t string) (hal.DriverFactory, error) {
	f, ok := driversMap[t]
	if !ok {
		return nil, fmt.Errorf("Unknown driver type:%s", t)
	}
	return f, nil
}

func (d *Drivers) builtInDriver() Driver {
	hz := d.pwmFrequency
	if hz <= 0 {
		hz = 150
	}
	config := []byte(fmt.Sprintf(`{"frequency":%d,"Dev Mode":%t}`, hz, d.devMode))
	return Driver{
		Name: "Raspberry Pi", ID: _rpi, Type: _rpi,
		Config: config, Parameters: parseParams(config),
	}
}

func (d *Drivers) loadRpi() error {
	factory, err := AbstractFactory(_rpi)
	if err != nil {
		return err
	}
	return d.register(d.builtInDriver(), factory)
}

func (d *Drivers) loadAll() error {
	if d.isRaspberryPi {
		if err := d.loadRpi(); err != nil {
			d.t.LogError("driver-subsystem", "Failed load raspberry pi driver. Error:"+err.Error())
			log.Println("driver-subsystem: Failed load raspberry pi driver. Error:", err.Error())
		}
	}

	ds, err := d.List()
	if err != nil {
		log.Println("driver-subsystem: Failed load raspberry pi driver. Error:", err.Error())
		return err
	}

	for _, d1 := range ds {
		f, err := AbstractFactory(d1.Type)
		if err != nil {
			log.Println("ERROR: Failed to detect loader for driver type: ", d1.Type, " Error: ", err)
			d.t.LogError("driver-subsystem", "failed to detect loader for: "+d1.Type+" Error: "+err.Error())
			continue
		}
		if err := d.register(d1, f); err != nil {
			log.Println("ERROR: Failed to initialize driver: ", d1.Name, " Error:", err)
			d.t.LogError("driver-subsystem", "failed to initialize driver: "+d1.Name+" Error: "+err.Error())
		}
	}
	return nil
}

func (d *Drivers) register(d1 Driver, f hal.DriverFactory) error {
	d.Lock()
	defer d.Unlock()

	if d1.Parameters == nil {
		d1.Parameters = parseParams(d1.Config)
	}

	// Check the id before building the driver: a driver that is built and
	// then dropped would keep its GPIO lines or bus handles claimed.
	if d1.ID == "" {
		return fmt.Errorf("Empty id, Name:%s", d1.Name)
	}
	if alt, ok := d.drivers[d1.ID]; ok {
		return fmt.Errorf("driver id already taken by %s", alt.Metadata().Name)
	}
	r, err := f.NewDriver(d1.Parameters, d.bus)
	if err != nil {
		return err
	}
	log.Println("driver-subsystem: registering driver id:", d1.ID, "Name:", d1.Name)
	d.drivers[d1.ID] = r
	return nil
}
