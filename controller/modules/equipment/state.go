package equipment

import (
	"time"
)

// States and sources of an equipment's EquipmentState, as the API returns them.
const (
	StateOn      = "on"
	StateOff     = "off"
	StateUnknown = "unknown"

	// SourceDevice: the output's device answered (Tasmota, ESPHome, WLED).
	SourceDevice = "device"
	// SourceDriverLatch: the driver cannot ask its device and gave the state
	// it last wrote.
	SourceDriverLatch = "driver_latch"
	// SourceNone: nothing was read.
	SourceNone = "none"
)

// ReportedState is what an equipment's output driver last said about it. It
// is kept in memory only, never in the database.
type ReportedState struct {
	State     string
	Source    string
	SampledAt time.Time // zero when nothing was read
	Error     string    // why the device could not be read, if it could not
	outlet    string    // the outlet it was read from
}

// EquipmentState sets the state reef-pi wants for an equipment beside what
// its output reports and what is observed of it.
type EquipmentState struct {
	EquipmentID string
	CommandedOn bool
	Reported    ReportedState
	// Disagrees is true when the device itself reports another state than
	// the one reef-pi last wrote to the equipment's outlet. That is not
	// always CommandedOn: equipment saved by reef-pi 6 may share an outlet.
	Disagrees bool
	// Observed is reserved for an independent feedback signal, such as a flow
	// or current sensor. None exists yet, so it is always unknown: a driver's
	// answer is never taken for an observation.
	Observed ReportedState
}

func stateName(on bool) string {
	if on {
		return StateOn
	}
	return StateOff
}

// State returns the wanted state of equipment id and its last reported state.
// It never reads or writes hardware: the reported state comes from the
// periodic read, and is unknown until the first one after reef-pi switched it.
func (c *Controller) State(id string) (EquipmentState, error) {
	eq, err := c.Get(id)
	if err != nil {
		return EquipmentState{}, err
	}
	c.reportedMu.Lock()
	reported, ok := c.reported[id]
	written, wrote := c.written[eq.Outlet]
	c.reportedMu.Unlock()
	// A sample from the outlet the equipment used before a move says
	// nothing about the one it uses now.
	if !ok || reported.outlet != eq.Outlet {
		reported = ReportedState{State: StateUnknown, Source: SourceNone}
	}
	disagrees := wrote && reported.Source == SourceDevice &&
		reported.State != StateUnknown && reported.State != stateName(written)
	return EquipmentState{
		EquipmentID: eq.ID,
		CommandedOn: eq.On,
		Reported:    reported,
		Disagrees:   disagrees,
		Observed:    ReportedState{State: StateUnknown, Source: SourceNone},
	}, nil
}
