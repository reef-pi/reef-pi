import { driverTypeLabel } from './type_label'

describe('driverTypeLabel', () => {
  it('names the registered driver types', () => {
    expect(driverTypeLabel('rpi')).toBe('Raspberry Pi')
    expect(driverTypeLabel('tasmota-http')).toBe('Tasmota (HTTP)')
    expect(driverTypeLabel('shelly2.5')).toBe('Shelly 2.5')
  })

  it('falls back to the id for a type without a name', () => {
    expect(driverTypeLabel('new-board')).toBe('new-board')
    expect(driverTypeLabel('constructor')).toBe('constructor')
  })
})
