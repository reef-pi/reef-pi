package tplink

import (
	"encoding/json"
	"errors"
)

// HS300Meter exposes only read operations. The standard driver decodes
// absent fields to zero, so telemetry checks presence before conversion.
type HS300Meter struct{ command cmd }

func NewHS300Meter(address string) *HS300Meter {
	return &HS300Meter{command: cmd{addr: address, cf: TCPConnFactory}}
}

var invalidMeter = errors.New("invalid HS300 mapping or response")

// Read verifies every requested child ID and alias before polling any
// meter. A partial strip sample is discarded on error.
func (m *HS300Meter) Read(aliases map[string]string) (map[string]HS300Realtime, error) {
	if len(aliases) == 0 || len(aliases) > 6 {
		return nil, invalidMeter
	}
	b, err := m.command.Execute(new(Plug), true)
	if err != nil {
		return nil, err
	}
	var info struct {
		System struct {
			Info struct {
				Code     *int `json:"err_code"`
				Children []Child
			} `json:"get_sysinfo"`
		}
	}
	if json.Unmarshal(b, &info) != nil {
		return nil, invalidMeter
	}
	s := info.System.Info
	if s.Code == nil || *s.Code != 0 {
		return nil, invalidMeter
	}
	found := map[string]string{}
	for _, ch := range s.Children {
		if _, exists := found[ch.ID]; exists || ch.ID == "" {
			return nil, invalidMeter
		}
		found[ch.ID] = ch.Alias
	}
	for id, alias := range aliases {
		if alias == "" || found[id] != alias {
			return nil, invalidMeter
		}
	}
	values := map[string]HS300Realtime{}
	for id := range aliases {
		var q HS300EmeterCmd
		q.Context.Children = []string{id}
		raw, err := m.command.Execute(&q, true)
		if err != nil {
			return nil, err
		}
		var data struct {
			Emeter struct {
				Value struct {
					Code    *int     `json:"err_code"`
					Current *float64 `json:"current_ma"`
					Voltage *float64 `json:"voltage_mv"`
					Power   *float64 `json:"power_mw"`
					Total   *float64 `json:"total_wh"`
				} `json:"get_realtime"`
			}
		}
		// encoding/json rejects non-finite values and float64 overflow.
		if json.Unmarshal(raw, &data) != nil {
			return nil, invalidMeter
		}
		v := data.Emeter.Value
		if v.Code == nil || *v.Code != 0 || v.Current == nil || v.Voltage == nil || v.Power == nil || v.Total == nil || *v.Current < 0 || *v.Voltage < 0 || *v.Power < 0 || *v.Total < 0 {
			return nil, invalidMeter
		}
		values[id] = HS300Realtime{Current: *v.Current, Voltage: *v.Voltage, Power: *v.Power, Total: *v.Total}
	}
	return values, nil
}
