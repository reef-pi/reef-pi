package device_manager

// Keep non-I2C features running when the adapter cannot be opened.
// Drivers must see the original error instead of simulated sensor data.
type unavailableBus struct{ err error }

func (b unavailableBus) SetAddress(byte) error                { return b.err }
func (b unavailableBus) ReadBytes(byte, int) ([]byte, error)  { return nil, b.err }
func (b unavailableBus) WriteBytes(byte, []byte) error        { return b.err }
func (b unavailableBus) ReadFromReg(byte, byte, []byte) error { return b.err }
func (b unavailableBus) WriteToReg(byte, byte, []byte) error  { return b.err }
func (unavailableBus) Close() error                           { return nil }
