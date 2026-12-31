package tasmota

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/reef-pi/reef-pi/hal"
)

// maxOutput is the highest output number accepted. Tasmota documents relay
// indexes as 1..32 (PulseTime<x>, MAX_RELAYS_SET).
const maxOutput = 32

// parseOutputs parses an output configuration string and returns a sorted slice of output numbers.
// Supported formats:
// - "1" -> [1]
// - "1,2,3" -> [1, 2, 3]
// - "1-3" -> [1, 2, 3]
// - "1-3,5,7-9" -> [1, 2, 3, 5, 7, 8, 9]
// - "0" -> [0], which addresses every output of the device (Power0)
// Returns error for invalid formats, negative numbers, numbers above maxOutput,
// duplicates, reversed ranges, or output 0 combined with other outputs.
func parseOutputs(config string) ([]int, error) {
	if config == "" {
		return nil, errors.New("output configuration cannot be empty")
	}

	outputMap := make(map[int]bool)
	var outputs []int

	// Split by comma
	parts := strings.Split(config, ",")

	for _, part := range parts {
		part = strings.TrimSpace(part)

		if strings.Contains(part, "-") {
			// Handle range format (e.g., "1-3")
			rangeParts := strings.Split(part, "-")
			if len(rangeParts) != 2 {
				return nil, fmt.Errorf("invalid range format: %s", part)
			}

			start, err := strconv.Atoi(strings.TrimSpace(rangeParts[0]))
			if err != nil {
				return nil, fmt.Errorf("invalid start number in range '%s': %v", part, err)
			}

			end, err := strconv.Atoi(strings.TrimSpace(rangeParts[1]))
			if err != nil {
				return nil, fmt.Errorf("invalid end number in range '%s': %v", part, err)
			}

			if start < 0 || end < 0 {
				return nil, fmt.Errorf("output numbers must be non-negative, got range '%s'", part)
			}

			if start > end {
				return nil, fmt.Errorf("invalid range '%s': start (%d) is greater than end (%d)", part, start, end)
			}

			// Checked before expanding the range, so a mistyped range such as
			// "1-1000000" is rejected without allocating a pin per number.
			if end > maxOutput {
				return nil, fmt.Errorf("output numbers must be at most %d, got range '%s'", maxOutput, part)
			}

			for i := start; i <= end; i++ {
				if outputMap[i] {
					return nil, fmt.Errorf("duplicate output number: %d", i)
				}
				outputMap[i] = true
				outputs = append(outputs, i)
			}
		} else {
			// Handle single number format
			num, err := strconv.Atoi(part)
			if err != nil {
				return nil, fmt.Errorf("invalid output number '%s': %v", part, err)
			}

			if num < 0 {
				return nil, fmt.Errorf("output numbers must be non-negative, got %d", num)
			}

			if num > maxOutput {
				return nil, fmt.Errorf("output numbers must be at most %d, got %d", maxOutput, num)
			}

			if outputMap[num] {
				return nil, fmt.Errorf("duplicate output number: %d", num)
			}

			outputMap[num] = true
			outputs = append(outputs, num)
		}
	}

	if len(outputs) == 0 {
		return nil, errors.New("no valid output numbers found")
	}

	// Output 0 sends Power0 and Dimmer, which act on every output of the
	// device, so it cannot be one pin among others.
	if outputMap[0] && len(outputs) > 1 {
		return nil, errors.New("output 0 addresses every output and cannot be combined with other outputs")
	}

	// Sort outputs for consistent ordering
	sort.Ints(outputs)

	return outputs, nil
}

// outputString normalizes the output parameter to its string configuration.
// Strings are returned as is; integers (including the float64 values produced
// when the parameters are decoded from JSON) are converted to their decimal form.
func outputString(v interface{}) (string, bool) {
	if s, ok := v.(string); ok {
		return s, true
	}
	if i, ok := hal.ConvertToInt(v); ok {
		return strconv.Itoa(i), true
	}
	return "", false
}

type httpDriver struct {
	meta     hal.Metadata
	address  string
	outputs  []int
	pins     []hal.DigitalOutputPin
	channels []hal.PWMChannel
}

// pinDriver represents a digital output pin on a Tasmota device.
// index is the position of the pin within the driver (what reef-pi uses to
// address it) and number is the Tasmota output (PowerN) it controls.
type pinDriver struct {
	driver *httpDriver
	index  int
	number int
}

// channelDriver represents a PWM channel on a Tasmota device.
// index is the position of the channel within the driver (what reef-pi uses
// to address it) and number is the Tasmota output (PowerN) it controls.
type channelDriver struct {
	driver *httpDriver
	index  int
	number int
}

func (m *httpDriver) Close() error {
	return nil
}

func (m *httpDriver) Metadata() hal.Metadata {
	return m.meta
}

func (m *httpDriver) Name() string {
	return "Tasmota"
}

func (m *httpDriver) Number() int {
	return 0
}

func (m *httpDriver) Pins(capability hal.Capability) ([]hal.Pin, error) {
	switch capability {
	case hal.DigitalOutput:
		pins := make([]hal.Pin, len(m.pins))
		for i, p := range m.pins {
			pins[i] = p
		}
		return pins, nil
	case hal.PWM:
		pins := make([]hal.Pin, len(m.channels))
		for i, c := range m.channels {
			pins[i] = c
		}
		return pins, nil
	default:
		return nil, fmt.Errorf("unsupported capability:%s", capability.String())
	}
}

func (m *httpDriver) PWMChannels() []hal.PWMChannel {
	return m.channels
}

func (m *httpDriver) PWMChannel(index int) (hal.PWMChannel, error) {
	if index < 0 || index >= len(m.channels) {
		return nil, fmt.Errorf("PWM channel index %d out of range (0-%d)", index, len(m.channels)-1)
	}
	return m.channels[index], nil
}

func (m *httpDriver) doRequest(url string) (*http.Response, error) {
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	c := http.Client{
		Timeout: 5 * time.Second,
	}
	return c.Do(req)
}

// readBody reads a response body. The caller owns the body and closes it.
func (m *httpDriver) readBody(body io.Reader) ([]byte, error) {
	msg, err := io.ReadAll(body)
	if err != nil {
		return nil, err
	}
	return msg, nil
}

func (m *httpDriver) DigitalOutputPins() []hal.DigitalOutputPin {
	return m.pins
}

func (m *httpDriver) DigitalOutputPin(index int) (hal.DigitalOutputPin, error) {
	if index < 0 || index >= len(m.pins) {
		return nil, fmt.Errorf("digital output pin index %d out of range (0-%d)", index, len(m.pins)-1)
	}
	return m.pins[index], nil
}

// pinDriver methods

func (p *pinDriver) Close() error {
	return nil
}

func (p *pinDriver) Name() string {
	return "Tasmota"
}

func (p *pinDriver) Number() int {
	return p.index
}

func (p *pinDriver) Write(b bool) error {
	const baseUri = "http://%s/cm?cmnd=Power%d%%20%t"
	uri := fmt.Sprintf(baseUri, p.driver.address, p.number, b)
	resp, err := p.driver.doRequest(uri)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 200 {
		return nil
	}
	body, err := p.driver.readBody(resp.Body)
	if err != nil {
		return err
	}
	return fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(body))
}

var _ hal.DeviceStateReader = (*pinDriver)(nil)
var _ hal.DeviceStateReader = (*channelDriver)(nil)

// ReadsDeviceState marks that LastState asks the device (hal.DeviceStateReader).
func (*pinDriver) ReadsDeviceState() {}

func (p *pinDriver) LastState() (bool, error) {
	const urlBase = "http://%s/cm?cmnd=Power%d"
	uri := fmt.Sprintf(urlBase, p.driver.address, p.number)
	resp, err := p.driver.doRequest(uri)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	body, err := p.driver.readBody(resp.Body)
	if err != nil {
		return false, err
	}
	if resp.StatusCode != 200 {
		return false, fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(body))
	}
	return powerState(body, p.number)
}

// channelDriver methods

func (c *channelDriver) Close() error {
	return nil
}

func (c *channelDriver) Name() string {
	return "Tasmota"
}

func (c *channelDriver) Number() int {
	return c.index
}

// dimmerCommand returns the Tasmota command that sets the value of this channel.
// A driver with a single output (or output 0, which addresses every output)
// keeps using the device wide Dimmer command, so existing single channel lights
// behave as before. With several outputs each channel is set independently with
// Channel<x>, which follows the Power<x> numbering when SetOption68 is enabled.
func (c *channelDriver) dimmerCommand(value float64) string {
	if len(c.driver.channels) > 1 && c.number > 0 {
		return fmt.Sprintf("Channel%d%%20%.0f", c.number, value)
	}
	return fmt.Sprintf("Dimmer%%20%.0f", value)
}

// Set sets the channel to value percent. Values outside 0..100 are clamped,
// since Tasmota's Dimmer and Channel commands only take 0..100.
func (c *channelDriver) Set(value float64) error {
	if math.IsNaN(value) {
		return errors.New("PWM value is not a number")
	}
	value = math.Max(0, math.Min(100, value))
	uri := fmt.Sprintf("http://%s/cm?cmnd=%s", c.driver.address, c.dimmerCommand(value))
	resp, err := c.driver.doRequest(uri)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 200 {
		return nil
	}
	body, err := c.driver.readBody(resp.Body)
	if err != nil {
		return err
	}
	return fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(body))
}

func (c *channelDriver) Write(b bool) error {
	const baseUri = "http://%s/cm?cmnd=Power%d%%20%t"
	uri := fmt.Sprintf(baseUri, c.driver.address, c.number, b)
	resp, err := c.driver.doRequest(uri)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 200 {
		return nil
	}
	body, err := c.driver.readBody(resp.Body)
	if err != nil {
		return err
	}
	return fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(body))
}

// ReadsDeviceState marks that LastState asks the device (hal.DeviceStateReader).
func (*channelDriver) ReadsDeviceState() {}

func (c *channelDriver) LastState() (bool, error) {
	const urlBase = "http://%s/cm?cmnd=Power%d"
	uri := fmt.Sprintf(urlBase, c.driver.address, c.number)
	resp, err := c.driver.doRequest(uri)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	body, err := c.driver.readBody(resp.Body)
	if err != nil {
		return false, err
	}
	if resp.StatusCode != 200 {
		return false, fmt.Errorf("HTTP Code:%d. Body:%v", resp.StatusCode, string(body))
	}
	return powerState(body, c.number)
}

// powerState reads the answer to a PowerN query, such as {"POWER1":"ON"}. A
// device with a single output answers with POWER instead. Power0 addresses
// every output, so it is on or off only when all of them agree.
func powerState(body []byte, number int) (bool, error) {
	var result map[string]interface{}
	if err := json.Unmarshal(body, &result); err != nil {
		return false, fmt.Errorf("invalid Power%d response %q: %w", number, string(body), err)
	}
	keys := []string{fmt.Sprintf("POWER%d", number), "POWER"}
	if number == 0 {
		keys = keys[1:]
		for k := range result {
			if strings.HasPrefix(k, "POWER") && k != "POWER" {
				keys = append(keys, k)
			}
		}
	}
	found := false
	on := false
	for _, k := range keys {
		v, ok := result[k]
		if !ok {
			continue
		}
		var state bool
		switch v {
		case "ON":
			state = true
		case "OFF":
			state = false
		default:
			return false, fmt.Errorf("%s reports unknown state %v", k, v)
		}
		if number != 0 {
			return state, nil
		}
		if found && state != on {
			return false, fmt.Errorf("Power0 outputs differ: %s", string(body))
		}
		found, on = true, state
	}
	if !found {
		return false, fmt.Errorf("no POWER state in Power%d response %q", number, string(body))
	}
	return on, nil
}

type factory struct {
	meta       hal.Metadata
	parameters []hal.ConfigParameter
}

var pwmDriverFactory *factory
var once sync.Once

const address = "Address"
const output = "Output"

// defaultOutput is the Output used when a driver has none configured.
const defaultOutput = "1"

func HttpDriverFactory() hal.DriverFactory {

	once.Do(func() {
		pwmDriverFactory = &factory{
			meta: hal.Metadata{
				Name:         "Tasmota Http",
				Description:  "Tasmota Http Driver",
				Capabilities: []hal.Capability{hal.PWM, hal.DigitalOutput},
			},
			parameters: []hal.ConfigParameter{
				{
					Name:    address,
					Type:    hal.String,
					Order:   0,
					Default: "192.168.1.4",
				},
				{
					Name:    output,
					Type:    hal.String,
					Order:   1,
					Default: defaultOutput,
				},
			},
		}
	})

	return pwmDriverFactory
}

func (f *factory) GetParameters() []hal.ConfigParameter {
	return f.parameters
}

func (f *factory) ValidateParameters(parameters map[string]interface{}) (bool, map[string][]string) {
	var failures = make(map[string][]string)

	if v, ok := parameters[address]; ok {
		val, ok := v.(string)
		if !ok {
			failure := fmt.Sprint(address, " is not a string. ", v, " was received.")
			failures[address] = append(failures[address], failure)
		} else if len(val) <= 0 {
			failure := fmt.Sprint(address, " empty values are not allowed.")
			failures[address] = append(failures[address], failure)
		} else if len(val) >= 256 {
			failure := fmt.Sprint(address, " size should be lower than 255 characters. ", val, " was received.")
			failures[address] = append(failures[address], failure)
		}
	} else {
		failure := fmt.Sprint(address, " is a required parameter, but was not received.")
		failures[address] = append(failures[address], failure)
	}

	// A missing Output takes the same default NewDriver uses. Drivers saved
	// before the parameter existed (reef-pi 6 and older) only hold an
	// address, and must still validate so they can be edited and saved.
	if v := parameters[output]; v != nil {
		// Accept both string and integer for backward compatibility
		outputConfig, ok := outputString(v)
		if !ok {
			failure := fmt.Sprint(output, " must be string or integer. ", v, " was received.")
			failures[output] = append(failures[output], failure)
		} else if _, err := parseOutputs(outputConfig); err != nil {
			// An empty configuration is rejected here too, as NewDriver does.
			failure := fmt.Sprint(output, " configuration is invalid: ", err.Error())
			failures[output] = append(failures[output], failure)
		}
	}

	return len(failures) == 0, failures
}

func (f *factory) Metadata() hal.Metadata {
	return f.meta
}

func (f *factory) NewDriver(parameters map[string]interface{}, hardwareResources interface{}) (hal.Driver, error) {
	if parameters[output] == nil {
		parameters[output] = defaultOutput
	}

	// Convert output to string for consistent processing
	outputStr, ok := outputString(parameters[output])
	if !ok {
		return nil, fmt.Errorf("output must be int or string, got %T", parameters[output])
	}
	parameters[output] = outputStr

	if valid, failures := f.ValidateParameters(parameters); !valid {
		return nil, errors.New(hal.ToErrorString(failures))
	}

	// Parse output configuration
	outputs, err := parseOutputs(outputStr)
	if err != nil {
		return nil, fmt.Errorf("invalid output configuration: %v", err)
	}

	// Create driver
	driver := &httpDriver{
		meta:     f.meta,
		address:  parameters[address].(string),
		outputs:  outputs,
		pins:     []hal.DigitalOutputPin{},
		channels: []hal.PWMChannel{},
	}

	// Create pin and channel objects for each output
	for i, outNum := range outputs {
		driver.pins = append(driver.pins, &pinDriver{
			driver: driver,
			index:  i,
			number: outNum,
		})
		driver.channels = append(driver.channels, &channelDriver{
			driver: driver,
			index:  i,
			number: outNum,
		})
	}

	return driver, nil
}
