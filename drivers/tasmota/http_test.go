package tasmota

import (
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

// mockTasmotaServer creates a mock Tasmota device server for testing
func mockTasmotaServer(t *testing.T) *httptest.Server {
	// In-memory store for device state
	powerStates := make(map[int]bool)
	dimmerStates := make(map[int]float64)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cmnd := r.URL.Query().Get("cmnd")
		if cmnd == "" {
			http.Error(w, "Missing cmnd parameter", http.StatusBadRequest)
			return
		}

		// Parse command - format: "Command<n> value" or "Command value"
		response := make(map[string]interface{})

		// Handle Power commands
		if len(cmnd) >= 5 && cmnd[:5] == "Power" {
			// Extract output number and value
			var outputNum int
			var value string

			// Check if it's Power<n> or just Power
			if len(cmnd) > 5 && cmnd[5] >= '0' && cmnd[5] <= '9' {
				// Power<n> format
				fmt.Sscanf(cmnd[5:], "%d", &outputNum)
				// Find where the number ends
				i := 5
				for i < len(cmnd) && cmnd[i] >= '0' && cmnd[i] <= '9' {
					i++
				}
				if i < len(cmnd) && cmnd[i] == ' ' {
					value = cmnd[i+1:]
				}
			} else if len(cmnd) > 6 && cmnd[5] == ' ' {
				// Power value format
				outputNum = 1
				value = cmnd[6:]
			} else {
				// Query format
				outputNum = 1
				value = ""
			}

			// Handle Power command
			if value == "" {
				// Query
				state, ok := powerStates[outputNum]
				if !ok {
					state = false
				}
				stateStr := "OFF"
				if state {
					stateStr = "ON"
				}
				if outputNum == 0 || outputNum == 1 {
					response["POWER"] = stateStr
				}
				if outputNum != 1 {
					response[fmt.Sprintf("POWER%d", outputNum)] = stateStr
				}
			} else if value == "1" || value == "ON" || value == "on" || value == "true" || value == "True" {
				powerStates[outputNum] = true
				stateStr := "ON"
				if outputNum == 0 || outputNum == 1 {
					response["POWER"] = stateStr
				}
				if outputNum != 1 {
					response[fmt.Sprintf("POWER%d", outputNum)] = stateStr
				}
			} else if value == "0" || value == "OFF" || value == "off" || value == "false" || value == "False" {
				powerStates[outputNum] = false
				stateStr := "OFF"
				if outputNum == 0 || outputNum == 1 {
					response["POWER"] = stateStr
				}
				if outputNum != 1 {
					response[fmt.Sprintf("POWER%d", outputNum)] = stateStr
				}
			}
		} else if len(cmnd) > 7 && cmnd[:7] == "Channel" {
			// Handle Channel<n> command (independent PWM channels, SetOption68 1)
			var channelNum int
			var value float64
			n, _ := fmt.Sscanf(cmnd[7:], "%d %f", &channelNum, &value)
			if n == 2 {
				dimmerStates[channelNum] = value
				powerStates[channelNum] = value > 0
			}
			response[fmt.Sprintf("Channel%d", channelNum)] = int(dimmerStates[channelNum])
		} else if len(cmnd) >= 6 && cmnd[:6] == "Dimmer" {
			// Handle Dimmer command
			var value float64
			if len(cmnd) > 7 && cmnd[6] == ' ' {
				fmt.Sscanf(cmnd[7:], "%f", &value)
				dimmerStates[0] = value
				if value > 0 {
					powerStates[0] = true
					response["POWER"] = "ON"
				} else {
					powerStates[0] = false
					response["POWER"] = "OFF"
				}
				response["Dimmer"] = int(value)
			} else {
				// Query
				value, ok := dimmerStates[0]
				if !ok {
					value = 0
				}
				response["Dimmer"] = int(value)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(response)
	}))

	return server
}

func TestHttpDriver_AsDigitalOut(t *testing.T) {

	server := mockTasmotaServer(t)
	defer server.Close()

	// Extract host:port from server URL
	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": address,
		"Output":  "2",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal(err)
	}

	meta := d.Metadata()
	if len(meta.Capabilities) != 2 {
		t.Error("Expected 2 capabilities, found:", len(meta.Capabilities))
	}

	o, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Error("Failed to type driver to Digital output driver")
	}

	if len(o.DigitalOutputPins()) != 1 {
		t.Error("Expected a single digital output pin, found:", len(o.DigitalOutputPins()))
	}

	p, err := o.DigitalOutputPin(0)
	if err != nil || p == nil {
		t.Error("Expected a digital output pin")
	}

	if p.Name() != "Tasmota" {
		t.Error("Expected Tasmota name, found: ", p.Name())
	}

	if p.Number() != 0 {
		t.Error("Expected number 0, found: ", p.Number())
	}

	// Test with mock server
	err = p.Write(true)
	if err != nil {
		t.Error("Expected write true in the digital output, error: ", err.Error())
	}

	if !reported(t, p) {
		t.Error("Expected last state is true")
	}

	err = p.Write(false)
	if err != nil {
		t.Error("Expected write false in the digital output, error: ", err.Error())
	}

	if reported(t, p) {
		t.Error("Expected last state is false")
	}

}

func TestHttpDriver_AsPWMDriver(t *testing.T) {

	server := mockTasmotaServer(t)
	defer server.Close()

	// Extract host:port from server URL
	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": address,
		"Output":  "0",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal(err)
	}

	meta := d.Metadata()
	if len(meta.Capabilities) != 2 {
		t.Error("Expected 2 capabilities, found:", len(meta.Capabilities))
	}

	pwm, ok := d.(hal.PWMDriver)
	if !ok {
		t.Error("Failed to type driver to PWM driver")
	}

	if len(pwm.PWMChannels()) != 1 {
		t.Error("Expected a single pwm channel, found:", len(pwm.PWMChannels()))
	}

	p, err := pwm.PWMChannel(0)
	if err != nil {
		t.Error("Expected a pwm pin")
	}

	if p.Name() != "Tasmota" {
		t.Error("Expected Tasmota name, found: ", p.Name())
	}

	if p.Number() != 0 {
		t.Error("Expected number 0, found: ", p.Number())
	}

	// Test with mock server
	err = p.Set(100)
	if err != nil {
		t.Error("Expected to set 100 in the pwm output, error: ", err.Error())
	}

	if !reported(t, p) {
		t.Error("Expected last state is true")
	}

	err = p.Set(0)
	if err != nil {
		t.Error("Expected to set 0 in the pwm output, error: ", err.Error())
	}

	if reported(t, p) {
		t.Error("Expected last state is false")
	}

}

func TestParseOutputs_SingleOutput(t *testing.T) {
	outputs, err := parseOutputs("1")
	if err != nil {
		t.Fatal("Unexpected error:", err)
	}
	if len(outputs) != 1 || outputs[0] != 1 {
		t.Errorf("Expected [1], got %v", outputs)
	}
}

func TestParseOutputs_DiscreteOutputs(t *testing.T) {
	outputs, err := parseOutputs("1,2,3")
	if err != nil {
		t.Fatal("Unexpected error:", err)
	}
	if len(outputs) != 3 || outputs[0] != 1 || outputs[1] != 2 || outputs[2] != 3 {
		t.Errorf("Expected [1, 2, 3], got %v", outputs)
	}
}

func TestParseOutputs_Range(t *testing.T) {
	outputs, err := parseOutputs("1-3")
	if err != nil {
		t.Fatal("Unexpected error:", err)
	}
	if len(outputs) != 3 || outputs[0] != 1 || outputs[1] != 2 || outputs[2] != 3 {
		t.Errorf("Expected [1, 2, 3], got %v", outputs)
	}
}

func TestParseOutputs_Mixed(t *testing.T) {
	outputs, err := parseOutputs("1-3,5,7-9")
	if err != nil {
		t.Fatal("Unexpected error:", err)
	}
	expected := []int{1, 2, 3, 5, 7, 8, 9}
	if len(outputs) != len(expected) {
		t.Errorf("Expected length %d, got %d", len(expected), len(outputs))
	}
	for i, v := range expected {
		if outputs[i] != v {
			t.Errorf("Expected outputs[%d]=%d, got %d", i, v, outputs[i])
		}
	}
}

func TestParseOutputs_EmptyString(t *testing.T) {
	_, err := parseOutputs("")
	if err == nil {
		t.Error("Expected error for empty string")
	}
}

func TestParseOutputs_Duplicates(t *testing.T) {
	_, err := parseOutputs("1,1")
	if err == nil {
		t.Error("Expected error for duplicate output")
	}
}

func TestParseOutputs_DuplicatesInRange(t *testing.T) {
	_, err := parseOutputs("1-3,2")
	if err == nil {
		t.Error("Expected error for duplicate output in range")
	}
}

func TestParseOutputs_ReversedRange(t *testing.T) {
	_, err := parseOutputs("3-1")
	if err == nil {
		t.Error("Expected error for reversed range")
	}
}

func TestParseOutputs_NegativeNumbers(t *testing.T) {
	_, err := parseOutputs("-1")
	if err == nil {
		t.Error("Expected error for negative number")
	}
}

func TestParseOutputs_InvalidFormat(t *testing.T) {
	_, err := parseOutputs("abc")
	if err == nil {
		t.Error("Expected error for invalid format")
	}
}

func TestParseOutputs_Sorted(t *testing.T) {
	outputs, err := parseOutputs("3,1,2")
	if err != nil {
		t.Fatal("Unexpected error:", err)
	}
	if outputs[0] != 1 || outputs[1] != 2 || outputs[2] != 3 {
		t.Errorf("Expected sorted [1, 2, 3], got %v", outputs)
	}
}

func TestHttpDriver_FactoryValidateParameters(t *testing.T) {

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": "192.168.1.46",
		"Output":  "1",
	}

	_, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal(err)
	}

	params = map[string]interface{}{
		"Address": "",
	}

	_, err = f.NewDriver(params, nil)
	if err == nil {
		t.Fatal("Expected error")
	}

	params = map[string]interface{}{
		"Address": 1,
	}

	_, err = f.NewDriver(params, nil)
	if err == nil {
		t.Fatal("Expected error")
	}

	params = map[string]interface{}{
		"Address": nil,
	}

	_, err = f.NewDriver(params, nil)
	if err == nil {
		t.Fatal("Expected error")
	}

}

func TestHttpDriver_MultiOutput_DiscreteOutputs(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": address,
		"Output":  "1,2,3",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	// Check digital output pins
	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	if len(dout.DigitalOutputPins()) != 3 {
		t.Errorf("Expected 3 digital output pins, got %d", len(dout.DigitalOutputPins()))
	}

	// Test each pin
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Errorf("Failed to get pin %d: %v", i, err)
		}

		// Test Write
		err = pin.Write(true)
		if err != nil {
			t.Errorf("Pin %d: Failed to write true: %v", i, err)
		}

		state := reported(t, pin)
		if !state {
			t.Errorf("Pin %d: Expected LastState true, got false", i)
		}

		// Test Write false
		err = pin.Write(false)
		if err != nil {
			t.Errorf("Pin %d: Failed to write false: %v", i, err)
		}

		state = reported(t, pin)
		if state {
			t.Errorf("Pin %d: Expected LastState false, got true", i)
		}
	}

	// Check PWM channels
	pwm, ok := d.(hal.PWMDriver)
	if !ok {
		t.Fatal("Failed to type to PWMDriver")
	}

	if len(pwm.PWMChannels()) != 3 {
		t.Errorf("Expected 3 PWM channels, got %d", len(pwm.PWMChannels()))
	}

	// Test each channel - with several outputs each one uses Channel<n>
	for i := 0; i < 3; i++ {
		ch, err := pwm.PWMChannel(i)
		if err != nil {
			t.Errorf("Failed to get channel %d: %v", i, err)
		}

		// Test Set - verify no errors
		err = ch.Set(100)
		if err != nil {
			t.Errorf("Channel %d: Failed to set 100: %v", i, err)
		}

		// Test Set to 0
		err = ch.Set(0)
		if err != nil {
			t.Errorf("Channel %d: Failed to set 0: %v", i, err)
		}
	}
}

func TestHttpDriver_MultiOutput_Range(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": address,
		"Output":  "1-3",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	// Check digital output pins
	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	pins := dout.DigitalOutputPins()
	if len(pins) != 3 {
		t.Errorf("Expected 3 digital output pins from range 1-3, got %d", len(pins))
	}

	// Test that each pin can be controlled independently
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Errorf("Failed to get pin %d: %v", i, err)
		}

		err = pin.Write(true)
		if err != nil {
			t.Errorf("Pin %d: Failed to write: %v", i, err)
		}

		if !reported(t, pin) {
			t.Errorf("Pin %d: Expected state true, got false", i)
		}
	}
}

func TestHttpDriver_MultiOutput_OutOfBounds(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": address,
		"Output":  "1,2",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	// Try to access out-of-bounds pin
	_, err = dout.DigitalOutputPin(5)
	if err == nil {
		t.Error("Expected error for out-of-bounds pin access")
	}

	pwm, ok := d.(hal.PWMDriver)
	if !ok {
		t.Fatal("Failed to type to PWMDriver")
	}

	// Try to access out-of-bounds channel
	_, err = pwm.PWMChannel(5)
	if err == nil {
		t.Error("Expected error for out-of-bounds channel access")
	}
}

func TestHttpDriver_BackwardCompatibility_SingleIntegerOutput(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:] // Remove "http://"

	f := HttpDriverFactory()

	// Test with integer output (old format)
	params := map[string]interface{}{
		"Address": address,
		"Output":  1,
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver with integer output:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	if len(dout.DigitalOutputPins()) != 1 {
		t.Errorf("Expected 1 pin, got %d", len(dout.DigitalOutputPins()))
	}

	pin, err := dout.DigitalOutputPin(0)
	if err != nil {
		t.Fatal("Failed to get pin:", err)
	}

	err = pin.Write(true)
	if err != nil {
		t.Fatal("Failed to write:", err)
	}

	if !reported(t, pin) {
		t.Error("Expected state true")
	}
}

func TestValidation_ValidOutputFormats(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]
	f := HttpDriverFactory()

	testCases := []struct {
		name   string
		output interface{}
	}{
		{"single digit", 1},
		{"single string", "1"},
		{"discrete outputs", "1,2,3"},
		{"range outputs", "1-5"},
		{"mixed format", "1-3,5,7-9"},
	}

	for _, tc := range testCases {
		params := map[string]interface{}{
			"Address": address,
			"Output":  tc.output,
		}

		_, err := f.NewDriver(params, nil)
		if err != nil {
			t.Errorf("Output format '%v' (%s): unexpected error: %v", tc.output, tc.name, err)
		}
	}
}

func TestValidation_InvalidOutputConfigs(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]
	f := HttpDriverFactory()

	testCases := []struct {
		name   string
		output interface{}
	}{
		{"empty string", ""},
		{"negative number", -1},
		{"duplicate outputs", "1,1,2"},
		{"reversed range", "5-1"},
		{"invalid format", "abc"},
		{"invalid range", "1-a"},
		{"above maximum", "33"},
		{"range above maximum", "30-40"},
		{"output zero within multiple outputs", "0-1"},
	}

	for _, tc := range testCases {
		params := map[string]interface{}{
			"Address": address,
			"Output":  tc.output,
		}

		_, err := f.NewDriver(params, nil)
		if err == nil {
			t.Errorf("Output '%v' (%s): expected error but got none", tc.output, tc.name)
		}
	}
}

func TestValidation_MissingAddress(t *testing.T) {
	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Output": "1",
	}

	_, err := f.NewDriver(params, nil)
	if err == nil {
		t.Error("Expected error for missing address")
	}
}

func TestValidation_EmptyAddress(t *testing.T) {
	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": "",
		"Output":  "1",
	}

	_, err := f.NewDriver(params, nil)
	if err == nil {
		t.Error("Expected error for empty address")
	}
}

func TestValidation_InvalidAddressType(t *testing.T) {
	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": 12345,
		"Output":  "1",
	}

	_, err := f.NewDriver(params, nil)
	if err == nil {
		t.Error("Expected error for non-string address")
	}
}

// Output is required. Drivers saved by reef-pi 6 and older hold only an
// address; storage migration 5 writes the Output "1" they ran with, so a
// missing one is never stored any more.
func TestValidation_MissingOutputIsRejected(t *testing.T) {
	f := HttpDriverFactory()
	for _, params := range []map[string]interface{}{
		{"Address": "192.168.1.1"},
		{"Address": "192.168.1.1", "Output": nil},
		{"Address": "192.168.1.1", "Domain Or Address": "192.168.1.2"},
	} {
		valid, failures := f.ValidateParameters(params)
		if valid || len(failures[output]) == 0 {
			t.Errorf("ValidateParameters(%v): expected an Output failure, got %v", params, failures)
		}
		if _, err := f.NewDriver(params, nil); err == nil {
			t.Errorf("NewDriver(%v): expected an error without Output", params)
		}
	}
}

// An integer Output is still accepted, as API clients of reef-pi 6 send it.
func TestValidation_NumericOutput(t *testing.T) {
	f := HttpDriverFactory()
	for _, v := range []interface{}{2, float64(2)} {
		d, err := f.NewDriver(map[string]interface{}{"Address": "192.168.1.1", "Output": v}, nil)
		if err != nil {
			t.Fatalf("Output %T(%v): %v", v, v, err)
		}
		pins := d.(hal.DigitalOutputDriver).DigitalOutputPins()
		if len(pins) != 1 || pins[0].(*pinDriver).number != 2 {
			t.Errorf("Output %T(%v): expected Power2, got %v", v, v, pins)
		}
	}
	if _, err := f.NewDriver(map[string]interface{}{"Address": "192.168.1.1", "Output": 1.5}, nil); err == nil {
		t.Error("expected a fractional Output to be rejected")
	}
}

// mockErrorTasmotaServer creates a mock Tasmota server that returns errors
func mockErrorTasmotaServer(t *testing.T, statusCode int) *httptest.Server {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(statusCode)
		w.Write([]byte("Error"))
	}))
	return server
}

// mockMalformedJsonServer creates a mock server that returns malformed JSON
func mockMalformedJsonServer(t *testing.T) *httptest.Server {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte("{invalid json"))
	}))
	return server
}

func TestEdgeCase_SingleOutput_ZeroIndex(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "0",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver with output 0:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	if len(dout.DigitalOutputPins()) != 1 {
		t.Errorf("Expected 1 pin for output 0, got %d", len(dout.DigitalOutputPins()))
	}

	pin, err := dout.DigitalOutputPin(0)
	if err != nil {
		t.Fatal("Failed to get pin:", err)
	}

	err = pin.Write(true)
	if err != nil {
		t.Fatal("Failed to write:", err)
	}
}

func TestEdgeCase_LargeOutputNumber(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "32",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver with output 32:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	if len(dout.DigitalOutputPins()) != 1 {
		t.Errorf("Expected 1 pin for output 32, got %d", len(dout.DigitalOutputPins()))
	}
}

func TestEdgeCase_WideOutputRange(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "1-10",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver with range 1-10:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	if len(dout.DigitalOutputPins()) != 10 {
		t.Errorf("Expected 10 pins for range 1-10, got %d", len(dout.DigitalOutputPins()))
	}
}

func TestErrorScenario_HTTPError500(t *testing.T) {
	server := mockErrorTasmotaServer(t, 500)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "1",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	pin, err := dout.DigitalOutputPin(0)
	if err != nil {
		t.Fatal("Failed to get pin:", err)
	}

	err = pin.Write(true)
	if err == nil {
		t.Error("Expected error on HTTP 500, got nil")
	}
}

func TestErrorScenario_MalformedJSON(t *testing.T) {
	server := mockMalformedJsonServer(t)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "1",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	pin, err := dout.DigitalOutputPin(0)
	if err != nil {
		t.Fatal("Failed to get pin:", err)
	}

	// Malformed JSON is no answer, so LastState must not read it as off.
	if _, err := pin.LastState(); err == nil {
		t.Error("Expected LastState to fail on malformed JSON")
	}
}

func TestEdgeCase_MultipleOutputsConsistentState(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	address := server.URL[7:]

	f := HttpDriverFactory()
	params := map[string]interface{}{
		"Address": address,
		"Output":  "1,2,3",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	dout, ok := d.(hal.DigitalOutputDriver)
	if !ok {
		t.Fatal("Failed to type to DigitalOutputDriver")
	}

	// Set all outputs to true
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Fatalf("Failed to get pin %d: %v", i, err)
		}

		err = pin.Write(true)
		if err != nil {
			t.Fatalf("Pin %d: Failed to write true: %v", i, err)
		}
	}

	// Verify all are true
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Fatalf("Failed to get pin %d: %v", i, err)
		}

		state := reported(t, pin)
		if !state {
			t.Errorf("Pin %d: Expected state true, got false", i)
		}
	}

	// Set all to false
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Fatalf("Failed to get pin %d: %v", i, err)
		}

		err = pin.Write(false)
		if err != nil {
			t.Fatalf("Pin %d: Failed to write false: %v", i, err)
		}
	}

	// Verify all are false
	for i := 0; i < 3; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Fatalf("Failed to get pin %d: %v", i, err)
		}

		state := reported(t, pin)
		if state {
			t.Errorf("Pin %d: Expected state false, got true", i)
		}
	}
}

func TestHttpDriver_Pins_ExposesAllOutputs(t *testing.T) {
	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": "127.0.0.1",
		"Output":  "2,4-5",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	for _, capability := range []hal.Capability{hal.DigitalOutput, hal.PWM} {
		pins, err := d.Pins(capability)
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", capability, err)
		}
		if len(pins) != 3 {
			t.Fatalf("%s: expected 3 pins, got %d", capability, len(pins))
		}
		for i, p := range pins {
			if p.Number() != i {
				t.Errorf("%s: pin %d: expected Number() %d, got %d", capability, i, i, p.Number())
			}
		}
	}

	if _, err := d.Pins(hal.AnalogInput); err == nil {
		t.Error("Expected error for unsupported capability")
	}
}

func TestHttpDriver_PinNumberMatchesIndex(t *testing.T) {
	f := HttpDriverFactory()

	params := map[string]interface{}{
		"Address": "127.0.0.1",
		"Output":  "3,7",
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	dout := d.(hal.DigitalOutputDriver)
	pwm := d.(hal.PWMDriver)
	for i := 0; i < 2; i++ {
		pin, err := dout.DigitalOutputPin(i)
		if err != nil {
			t.Fatalf("Failed to get pin %d: %v", i, err)
		}
		if pin.Number() != i {
			t.Errorf("Expected pin Number() %d, got %d", i, pin.Number())
		}
		ch, err := pwm.PWMChannel(i)
		if err != nil {
			t.Fatalf("Failed to get channel %d: %v", i, err)
		}
		if ch.Number() != i {
			t.Errorf("Expected channel Number() %d, got %d", i, ch.Number())
		}
	}
}

func TestHttpDriver_JSONNumberOutput(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	f := HttpDriverFactory()

	// Parameters decoded from JSON carry numbers as float64
	params := map[string]interface{}{
		"Address": server.URL[7:],
		"Output":  float64(2),
	}

	if valid, failures := f.ValidateParameters(params); !valid {
		t.Fatal("Expected float64 integer output to be valid, got:", failures)
	}

	d, err := f.NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	pin, err := d.(hal.DigitalOutputDriver).DigitalOutputPin(0)
	if err != nil {
		t.Fatal("Failed to get pin:", err)
	}
	if err := pin.Write(true); err != nil {
		t.Fatal("Failed to write:", err)
	}
	if !reported(t, pin) {
		t.Error("Expected state true")
	}

	params["Output"] = 1.5
	if valid, _ := f.ValidateParameters(params); valid {
		t.Error("Expected non-integer float output to be invalid")
	}
}

func TestHttpDriver_OutputParameterMetadata(t *testing.T) {
	f := HttpDriverFactory()

	for _, p := range f.GetParameters() {
		if p.Name != "Output" {
			continue
		}
		if p.Type != hal.String {
			t.Errorf("Expected Output parameter to be a string, got %v", p.Type)
		}
		if p.Default != "1" {
			t.Errorf("Expected Output default \"1\", got %v", p.Default)
		}
		return
	}
	t.Error("Output parameter not found")
}

// recordingTasmotaServer answers every command with an empty JSON object and
// records the commands it receives.
func recordingTasmotaServer(t *testing.T, commands *[]string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*commands = append(*commands, r.URL.Query().Get("cmnd"))
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte("{}"))
	}))
}

func TestHttpDriver_PWM_SetCommands(t *testing.T) {
	cases := []struct {
		name     string
		output   interface{}
		expected []string
	}{
		{"single output keeps device dimmer", "1", []string{"Dimmer 42"}},
		{"single integer output keeps device dimmer", 3, []string{"Dimmer 42"}},
		{"output zero addresses every output", "0", []string{"Dimmer 42"}},
		{"multiple outputs use their own channel", "2,4-5", []string{"Channel2 42", "Channel4 42", "Channel5 42"}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var commands []string
			server := recordingTasmotaServer(t, &commands)
			defer server.Close()

			params := map[string]interface{}{
				"Address": server.URL[7:],
				"Output":  tc.output,
			}
			d, err := HttpDriverFactory().NewDriver(params, nil)
			if err != nil {
				t.Fatal("Failed to create driver:", err)
			}

			for _, ch := range d.(hal.PWMDriver).PWMChannels() {
				if err := ch.Set(42); err != nil {
					t.Fatal("Failed to set channel:", err)
				}
			}

			if len(commands) != len(tc.expected) {
				t.Fatalf("Expected commands %v, got %v", tc.expected, commands)
			}
			for i := range tc.expected {
				if commands[i] != tc.expected[i] {
					t.Errorf("Command %d: expected %q, got %q", i, tc.expected[i], commands[i])
				}
			}
		})
	}
}

func TestHttpDriver_PWM_ChannelsAreIndependent(t *testing.T) {
	server := mockTasmotaServer(t)
	defer server.Close()

	params := map[string]interface{}{
		"Address": server.URL[7:],
		"Output":  "1-2",
	}
	d, err := HttpDriverFactory().NewDriver(params, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}

	pwm := d.(hal.PWMDriver)
	ch1, _ := pwm.PWMChannel(0)
	ch2, _ := pwm.PWMChannel(1)

	if err := ch1.Set(0); err != nil {
		t.Fatal("Failed to set channel 1:", err)
	}
	if err := ch2.Set(80); err != nil {
		t.Fatal("Failed to set channel 2:", err)
	}

	if reported(t, ch1) {
		t.Error("Expected channel 1 to be off")
	}
	if !reported(t, ch2) {
		t.Error("Expected channel 2 to be on")
	}
}

// trackedBody records whether the driver closed a response body.
type trackedBody struct {
	io.ReadCloser
	mu     *sync.Mutex
	closed bool
}

func (b *trackedBody) Close() error {
	b.mu.Lock()
	b.closed = true
	b.mu.Unlock()
	return b.ReadCloser.Close()
}

// bodyTracker wraps every response body so a test can check that each one
// was closed.
type bodyTracker struct {
	next   http.RoundTripper
	mu     sync.Mutex
	bodies []*trackedBody
}

func (bt *bodyTracker) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := bt.next.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	body := &trackedBody{ReadCloser: resp.Body, mu: &bt.mu}
	bt.mu.Lock()
	bt.bodies = append(bt.bodies, body)
	bt.mu.Unlock()
	resp.Body = body
	return resp, nil
}

func (bt *bodyTracker) counts() (total, open int) {
	bt.mu.Lock()
	defer bt.mu.Unlock()
	for _, b := range bt.bodies {
		if !b.closed {
			open++
		}
	}
	return len(bt.bodies), open
}

// trackBodies installs a bodyTracker as http.DefaultTransport, which the
// driver's http.Client uses, for the rest of the test.
func trackBodies(t *testing.T) *bodyTracker {
	t.Helper()
	orig := http.DefaultTransport
	bt := &bodyTracker{next: orig}
	http.DefaultTransport = bt
	t.Cleanup(func() { http.DefaultTransport = orig })
	return bt
}

func TestHttpDriver_ClosesResponseBodies(t *testing.T) {
	pin := func(d hal.Driver) hal.DigitalOutputPin { return d.(hal.DigitalOutputDriver).DigitalOutputPins()[0] }
	channel := func(d hal.Driver) hal.PWMChannel { return d.(hal.PWMDriver).PWMChannels()[0] }

	calls := []struct {
		name string
		call func(d hal.Driver)
	}{
		{"pin Write", func(d hal.Driver) { _ = pin(d).Write(true) }},
		{"pin LastState", func(d hal.Driver) { _, _ = pin(d).LastState() }},
		{"channel Set", func(d hal.Driver) { _ = channel(d).Set(50) }},
		{"channel Write", func(d hal.Driver) { _ = channel(d).Write(true) }},
		{"channel LastState", func(d hal.Driver) { _, _ = channel(d).LastState() }},
	}
	responses := []struct {
		name   string
		status int
		body   string
	}{
		{"ok", http.StatusOK, `{"POWER1":"ON"}`},
		{"http error", http.StatusInternalServerError, "Error"},
		{"invalid json", http.StatusOK, "{invalid json"},
	}

	for _, c := range calls {
		for _, r := range responses {
			t.Run(c.name+"/"+r.name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
					w.WriteHeader(r.status)
					w.Write([]byte(r.body))
				}))
				defer server.Close()

				d, err := HttpDriverFactory().NewDriver(map[string]interface{}{
					"Address": server.URL[7:],
					"Output":  "1",
				}, nil)
				if err != nil {
					t.Fatal("Failed to create driver:", err)
				}
				bt := trackBodies(t)

				c.call(d)

				total, open := bt.counts()
				if total != 1 {
					t.Fatalf("Expected 1 response, got %d", total)
				}
				if open != 0 {
					t.Error("Response body was not closed")
				}
			})
		}
	}
}

func TestParseOutputs_Maximum(t *testing.T) {
	for _, config := range []string{"32", "1-32", "30-32,5"} {
		if _, err := parseOutputs(config); err != nil {
			t.Errorf("parseOutputs(%q): unexpected error: %v", config, err)
		}
	}
	for _, config := range []string{"33", "1-33", "30-40", "1,2,100"} {
		if _, err := parseOutputs(config); err == nil {
			t.Errorf("parseOutputs(%q): expected an error above output %d", config, maxOutput)
		}
	}
}

func TestParseOutputs_HugeRangeIsRejectedWithoutExpanding(t *testing.T) {
	outputs, err := parseOutputs("1-2000000000")
	if err == nil {
		t.Fatalf("Expected error for a huge range, got %d outputs", len(outputs))
	}
}

func TestParseOutputs_ZeroOnlyAlone(t *testing.T) {
	outputs, err := parseOutputs("0")
	if err != nil {
		t.Fatal("Output 0 on its own should be valid:", err)
	}
	if len(outputs) != 1 || outputs[0] != 0 {
		t.Errorf("Expected [0], got %v", outputs)
	}
	for _, config := range []string{"0-2", "0,1", "3,0", "1-2,0"} {
		if _, err := parseOutputs(config); err == nil {
			t.Errorf("parseOutputs(%q): expected an error for output 0 combined with others", config)
		}
	}
}

func TestValidation_ValidateParametersMatchesNewDriver(t *testing.T) {
	f := HttpDriverFactory()
	for _, out := range []interface{}{"", "0-1", "33", "1-2000000", "abc"} {
		params := map[string]interface{}{"Address": "192.168.1.4", "Output": out}
		valid, failures := f.ValidateParameters(params)
		if valid {
			t.Errorf("ValidateParameters(Output=%q) = valid, want invalid", out)
		} else if len(failures[output]) == 0 {
			t.Errorf("ValidateParameters(Output=%q): expected a failure on %s, got %v", out, output, failures)
		}
		if _, err := f.NewDriver(params, nil); err == nil {
			t.Errorf("NewDriver(Output=%q): expected an error", out)
		}
	}
	for _, out := range []interface{}{"1", 1, "0", "1-3,5", "32"} {
		params := map[string]interface{}{"Address": "192.168.1.4", "Output": out}
		if valid, failures := f.ValidateParameters(params); !valid {
			t.Errorf("ValidateParameters(Output=%v): unexpected failures %v", out, failures)
		}
	}
}

func TestHttpDriver_PWM_SetClampsToPercent(t *testing.T) {
	cases := []struct {
		value    float64
		expected string
	}{
		{-5, "Dimmer 0"},
		{-0.4, "Dimmer 0"},
		{0, "Dimmer 0"},
		{42, "Dimmer 42"},
		{100, "Dimmer 100"},
		{150, "Dimmer 100"},
		{math.Inf(1), "Dimmer 100"},
		{math.Inf(-1), "Dimmer 0"},
	}

	for _, tc := range cases {
		var commands []string
		server := recordingTasmotaServer(t, &commands)

		d, err := HttpDriverFactory().NewDriver(map[string]interface{}{
			"Address": server.URL[7:],
			"Output":  "1",
		}, nil)
		if err != nil {
			server.Close()
			t.Fatal("Failed to create driver:", err)
		}
		if err := d.(hal.PWMDriver).PWMChannels()[0].Set(tc.value); err != nil {
			t.Errorf("Set(%v): unexpected error: %v", tc.value, err)
		}
		server.Close()

		if len(commands) != 1 || commands[0] != tc.expected {
			t.Errorf("Set(%v): expected [%q], got %v", tc.value, tc.expected, commands)
		}
	}
}

func TestHttpDriver_PWM_SetRejectsNaN(t *testing.T) {
	var commands []string
	server := recordingTasmotaServer(t, &commands)
	defer server.Close()

	d, err := HttpDriverFactory().NewDriver(map[string]interface{}{
		"Address": server.URL[7:],
		"Output":  "1",
	}, nil)
	if err != nil {
		t.Fatal("Failed to create driver:", err)
	}
	if err := d.(hal.PWMDriver).PWMChannels()[0].Set(math.NaN()); err == nil {
		t.Error("Set(NaN): expected an error")
	}
	if len(commands) != 0 {
		t.Errorf("Set(NaN): expected no request, got %v", commands)
	}
}

func TestHttpDriver_DefaultAddress(t *testing.T) {
	for _, p := range HttpDriverFactory().GetParameters() {
		if p.Name == address && p.Default != "192.168.1.4" {
			t.Errorf("Expected default address 192.168.1.4, got %v", p.Default)
		}
	}
}

// reported returns the state the device reports, failing the test when it
// does not answer.
func reported(t *testing.T, p interface{ LastState() (bool, error) }) bool {
	t.Helper()
	on, err := p.LastState()
	if err != nil {
		t.Fatal("LastState:", err)
	}
	return on
}

func TestPowerState(t *testing.T) {
	for _, tc := range []struct {
		name    string
		body    string
		number  int
		want    bool
		wantErr bool
	}{
		{"numbered on", `{"POWER1":"ON"}`, 1, true, false},
		{"numbered off", `{"POWER2":"OFF"}`, 2, false, false},
		{"single output answers POWER", `{"POWER":"ON"}`, 1, true, false},
		{"other output only", `{"POWER2":"ON"}`, 1, false, true},
		{"unknown value", `{"POWER1":"TOGGLE"}`, 1, false, true},
		{"no power state", `{"Command":"Unknown"}`, 1, false, true},
		{"malformed", `{invalid`, 1, false, true},
		{"all outputs on", `{"POWER1":"ON","POWER2":"ON"}`, 0, true, false},
		{"all outputs off", `{"POWER1":"OFF","POWER2":"OFF"}`, 0, false, false},
		{"outputs differ", `{"POWER1":"ON","POWER2":"OFF"}`, 0, false, true},
		{"all of a single output", `{"POWER":"OFF"}`, 0, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := powerState([]byte(tc.body), tc.number)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if got != tc.want {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestLastStateHTTPErrorIsNotOff(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "Error", http.StatusInternalServerError)
	}))
	defer server.Close()
	d, err := HttpDriverFactory().NewDriver(map[string]interface{}{
		"Address": server.URL[7:],
		"Output":  "1",
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.(hal.DigitalOutputDriver).DigitalOutputPins()[0].LastState(); err == nil {
		t.Error("expected an HTTP error to fail the pin's LastState")
	}
	if _, err := d.(hal.PWMDriver).PWMChannels()[0].LastState(); err == nil {
		t.Error("expected an HTTP error to fail the channel's LastState")
	}
}
