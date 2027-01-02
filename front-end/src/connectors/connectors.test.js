import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { RawConnectors, mapDispatchToProps, mapStateToProps, groupCounts } from './main'
import { RawInletSelector } from './inlet_selector'
import { byCapability } from './driver_filter'
import 'isomorphic-fetch'
import { showError } from 'utils/alert'

const stockDrivers = [
  { id: 'rpi', name: 'Rasoverry Pi', pinmap: { 'digital-output': [1, 2, 3, 4, 5], 'digital-input': [1, 2, 3], 'analog-input': [0, 1] } },
  { id: '1', name: 'PCA9685', pinmap: { 'digital-output': [0, 1, 2, 3, 4], pwm: [0, 1, 2, 3] } }
]

jest.mock('utils/confirm', () => {
  return {
    confirm: jest
      .fn()
      .mockImplementation(() => {
        return new Promise(resolve => {
          return resolve(true)
        })
      })
      .bind(this)
  }
})

jest.mock('utils/alert', () => ({
  showError: jest.fn(),
  showUpdateSuccessful: jest.fn()
}))

const patchSetState = component => {
  component.setState = update => {
    component.state = {
      ...component.state,
      ...(typeof update === 'function' ? update(component.state) : update)
    }
  }
}

describe('Connectors', () => {
  it('<Main /> maps state and fetch dispatch props', () => {
    expect(mapStateToProps({
      drivers: stockDrivers,
      outlets: [],
      inlets: [],
      jacks: [],
      analog_inputs: []
    })).toEqual({
      drivers: stockDrivers,
      outlets: [],
      inlets: [],
      jacks: [],
      analog_inputs: []
    })
    const dispatch = jest.fn(action => action)
    mapDispatchToProps(dispatch).fetchDrivers()
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('<Main /> renders connector groups', () => {
    const component = new RawConnectors({
      drivers: stockDrivers,
      outlets: [
        { id: 'out-1', name: 'Return Pump', pin: 0, driver: '1', equipment: 'eq-1' },
        { id: 'out-2', name: 'Skimmer', pin: 1, driver: '1' }
      ],
      jacks: [
        { id: 'jack-auto-0', name: 'PCA9685-0', pins: [0], driver: '1' },
        { id: 'jack-0', name: 'J0', pins: [0], driver: '1' },
        { id: 'jack-1', name: 'J1', pins: [0, 1], driver: '1' },
        { id: 'jack-2', name: 'Moon', pins: [2], driver: '1' }
      ],
      inlets: [{ id: 'in-1', name: 'Float', pin: 1, driver: 'rpi' }],
      analog_inputs: [
        { id: 'ai-1', name: 'pH', pin: 0, driver: 'rpi' },
        { id: 'ai-2', name: 'ORP', pin: 0, driver: 'rpi' }
      ],
      fetchDrivers: jest.fn(),
      fetchOutlets: jest.fn(),
      fetchInlets: jest.fn(),
      fetchJacks: jest.fn(),
      fetchAnalogInputs: jest.fn(),
      deleteOutlet: jest.fn(),
      deleteInlet: jest.fn(),
      deleteJack: jest.fn(),
      deleteAnalogInput: jest.fn(),
      updateOutlet: jest.fn(),
      updateInlet: jest.fn(),
      updateJack: jest.fn(),
      updateAnalogInput: jest.fn()
    })
    patchSetState(component)
    const html = renderToStaticMarkup(component.render())

    expect(html).toContain('connectors-shell')
    expect(html).toContain('Rasoverry Pi')
    expect(html).toContain('PCA9685')
    // PCA9685 lists pins 0-4 as outputs and 0-3 as PWM: five pins, of which 0-2 have connectors.
    expect(html).toContain('3 / 5 pins assigned')
    // Raspberry Pi: outputs 1-5, inputs 1-3, analog 0-1 are six pins; the inlet and analog inputs take 1 and 0.
    expect(html).toContain('2 / 6 pins assigned')
    expect(html).toContain('connector-channel-grid')
    expect(html).toContain('Moon')
    expect(html).toContain('J0')
    expect(html).toContain('J1')
    expect((html.match(/connector-channel-cell/g) || []).length).toBe(9)
    expect(html).toContain('connector-conflict')
  })

  it('<Main /> filters, persists group state, and batch deletes selected channels', async () => {
    const setItem = jest.fn()
    const getItem = jest.fn(() => 'false')
    Object.defineProperty(window, 'localStorage', {
      value: { getItem, setItem },
      configurable: true
    })
    const deleteOutlet = jest.fn()
    const deleteJack = jest.fn()
    const updateOutlet = jest.fn()
    const updateJack = jest.fn()
    const component = new RawConnectors({
      drivers: stockDrivers,
      outlets: [{ id: 'out-1', name: 'Return Pump', pin: 0, driver: '1', equipment: 'eq-1' }],
      jacks: [{ id: 'jack-1', name: 'Moon', pins: [2], driver: '1' }],
      inlets: [],
      analog_inputs: [],
      fetchDrivers: jest.fn(),
      fetchOutlets: jest.fn(),
      fetchInlets: jest.fn(),
      fetchJacks: jest.fn(),
      fetchAnalogInputs: jest.fn(),
      deleteOutlet,
      deleteInlet: jest.fn(),
      deleteJack,
      deleteAnalogInput: jest.fn(),
      updateOutlet,
      updateInlet: jest.fn(),
      updateJack,
      updateAnalogInput: jest.fn()
    })
    patchSetState(component)

    expect(component.state.openGroups.PCA9685).toBe(false)
    component.toggleGroup('PCA9685')
    expect(setItem).toHaveBeenCalledWith('reefpi.connectors.PCA9685.open', 'true')

    component.handleFilterChange({ target: { value: 'moon' } })
    expect(renderToStaticMarkup(component.render())).toContain('Moon')
    expect(renderToStaticMarkup(component.render())).not.toContain('Return Pump')

    component.toggleSelection({ id: 'out-1', kind: 'outlet', name: 'Return Pump', pin: 0, driver: '1', equipment: 'eq-1' })
    component.toggleSelection({ id: 'jack-1', kind: 'jack', name: 'Moon', pins: [2], driver: '1' })
    component.handleBatchDriverChange({ target: { value: 'rpi' } })
    component.handleBatchMove()
    expect(updateOutlet).toHaveBeenCalledWith('out-1', { name: 'Return Pump', driver: 'rpi', pin: 0, equipment: 'eq-1' })
    expect(updateJack).toHaveBeenCalledWith('jack-1', { name: 'Moon', driver: 'rpi', pins: [2] })

    component.toggleSelection({ id: 'out-1', kind: 'outlet', name: 'Return Pump' })
    component.toggleSelection({ id: 'jack-1', kind: 'jack', name: 'Moon' })
    component.handleBatchDelete()
    await Promise.resolve()
    expect(deleteOutlet).toHaveBeenCalledWith('out-1')
    expect(deleteJack).toHaveBeenCalledWith('jack-1')
  })

  it('<InletSelector />', () => {
    const update = jest.fn()
    const component = new RawInletSelector({
      inlets: [{ id: '1', name: 'foo', pin: 1 }, { id: '2', name: 'bar', pin: 2 }],
      active: '1',
      update,
      fetchInlets: jest.fn(),
      name: 'test'
    })
    patchSetState(component)
    component.componentDidMount()
    component.set(0)()
    expect(update).toHaveBeenCalledWith('1')
    expect(renderToStaticMarkup(component.inlets())).toContain('foo')
  })

  it('<InletSelector /> getDerivedStateFromProps does not mutate previous state', () => {
    const previousInlet = { id: '1', name: 'foo', pin: 1 }
    const activeInlet = { id: '2', name: 'bar', pin: 2 }
    const previousState = { inlet: previousInlet }
    const nextState = RawInletSelector.getDerivedStateFromProps({
      inlets: [previousInlet, activeInlet],
      active: '2'
    }, previousState)

    expect(previousState.inlet).toBe(previousInlet)
    expect(nextState).not.toBe(previousState)
    expect(nextState.inlet).toBe(activeInlet)
  })

  it('byCapability returns true for matching capability', () => {
    const driver = { id: '1', pinmap: { 'analog-input': [0, 1, 2], 'digital-output': [3, 4] } }
    expect(byCapability('analog-input')(driver)).toBe(true)
    expect(byCapability('digital-output')(driver)).toBe(true)
    expect(byCapability('pwm')(driver)).toBe(false)
  })

  it('byCapability returns false for driver without pinmap', () => {
    const driver = { id: '1' }
    expect(byCapability('analog-input')(driver)).toBe(false)
  })

  describe('create and edit flows', () => {
    const baseProps = () => ({
      drivers: [
        ...stockDrivers,
        { id: 'ph', name: 'ph', pinmap: { 'analog-input': [0] } }
      ],
      outlets: [{ id: 'out-1', name: 'Return Pump', pin: 1, driver: 'rpi', reverse: true, equipment: 'eq-1' }],
      inlets: [],
      jacks: [],
      analog_inputs: [],
      fetchDrivers: jest.fn(),
      fetchOutlets: jest.fn(),
      fetchInlets: jest.fn(),
      fetchJacks: jest.fn(),
      fetchAnalogInputs: jest.fn(),
      createOutlet: jest.fn(),
      createInlet: jest.fn(),
      createJack: jest.fn(),
      createAnalogInput: jest.fn(),
      updateOutlet: jest.fn(),
      updateInlet: jest.fn(),
      updateJack: jest.fn(),
      updateAnalogInput: jest.fn(),
      deleteOutlet: jest.fn(),
      deleteInlet: jest.fn(),
      deleteJack: jest.fn(),
      deleteAnalogInput: jest.fn()
    })
    const tid = id => screen.getByTestId(id)

    beforeEach(() => {
      // The persistence test above intentionally replaces localStorage. Reset that
      // same object so these interaction tests always start with expanded groups.
      window.localStorage.getItem = jest.fn(() => null)
      window.localStorage.setItem = jest.fn()
    })

    it('shows validation errors and does not create when the form is empty', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.click(tid('smoke-connector-submit'))
      expect(screen.getByText('Name cannot be empty')).toBeTruthy()
      expect(props.createOutlet).not.toHaveBeenCalled()
    })

    it('creates an outlet from the top-level add button', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'O1' } })
      fireEvent.change(tid('smoke-connector-pin'), { target: { value: '3' } })
      fireEvent.click(tid('smoke-connector-reverse'))
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.createOutlet).toHaveBeenCalledWith({ name: 'O1', pin: 3, reverse: true, driver: 'rpi' })
      expect(screen.queryByTestId('smoke-connector-form')).toBeNull()
    })

    it('creates an inlet, analog input and jack with the right payloads', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)

      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.change(tid('smoke-connector-kind'), { target: { value: 'inlet' } })
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'I1' } })
      fireEvent.change(tid('smoke-connector-pin'), { target: { value: '2' } })
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.createInlet).toHaveBeenCalledWith({ name: 'I1', pin: 2, reverse: false, driver: 'rpi' })

      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.change(tid('smoke-connector-kind'), { target: { value: 'analog' } })
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'AI1' } })
      fireEvent.change(tid('smoke-connector-driver'), { target: { value: 'ph' } })
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.createAnalogInput).toHaveBeenCalledWith({ name: 'AI1', pin: 0, driver: 'ph' })

      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.change(tid('smoke-connector-kind'), { target: { value: 'jack' } })
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'J0' } })
      fireEvent.change(tid('smoke-connector-pins'), { target: { value: '0, 1' } })
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.createJack).toHaveBeenCalledWith({ name: 'J0', pins: [0, 1], reverse: false, driver: '1' })
    })

    it('rejects non numeric jack pins', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      fireEvent.click(tid('smoke-connector-add'))
      fireEvent.change(tid('smoke-connector-kind'), { target: { value: 'jack' } })
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'J0' } })
      fireEvent.change(tid('smoke-connector-pins'), { target: { value: 'a,b' } })
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.createJack).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toBeTruthy()
    })

    it('group add button preselects that driver', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      fireEvent.click(tid('smoke-connector-add-Rasoverry Pi'))
      expect(tid('smoke-connector-driver').value).toBe('rpi')
      expect(tid('smoke-connector-kind').value).toBe('outlet')
      fireEvent.click(tid('smoke-connector-cancel'))
      expect(screen.queryByTestId('smoke-connector-form')).toBeNull()
    })

    it('shows the selection actions only while connectors are selected (#3549)', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      expect(screen.queryByRole('group', { name: 'Selected connectors' })).toBeNull()
      expect(screen.queryByTestId('smoke-connector-delete')).toBeNull()
      fireEvent.click(tid('smoke-connector-row-Return Pump'))
      expect(screen.getByRole('group', { name: 'Selected connectors' })).toBeTruthy()
      expect(screen.getByText('1 selected')).toBeTruthy()
      expect(tid('smoke-connector-edit')).toBeTruthy()
      expect(tid('smoke-connector-delete').textContent).toContain('Delete 1')
      fireEvent.click(tid('smoke-connector-clear'))
      expect(screen.queryByRole('group', { name: 'Selected connectors' })).toBeNull()
      expect(tid('smoke-connector-row-Return Pump').getAttribute('aria-pressed')).toBe('false')
    })

    it('edits the selected connector and keeps its equipment link', () => {
      const props = baseProps()
      render(<RawConnectors {...props} />)
      expect(screen.queryByTestId('smoke-connector-edit')).toBeNull()
      fireEvent.click(tid('smoke-connector-row-Return Pump'))
      fireEvent.click(tid('smoke-connector-edit'))
      expect(tid('smoke-connector-kind').disabled).toBe(true)
      expect(tid('smoke-connector-name').value).toBe('Return Pump')
      fireEvent.change(tid('smoke-connector-name'), { target: { value: 'Return' } })
      fireEvent.click(tid('smoke-connector-submit'))
      expect(props.updateOutlet).toHaveBeenCalledWith('out-1', {
        name: 'Return', pin: 1, reverse: true, driver: 'rpi', equipment: 'eq-1'
      })
    })

    it('clicking an available PCA9685 grid cell opens create with the pin prefilled', () => {
      const props = baseProps()
      const pca = { id: 'pca', name: 'PCA9685x', pinmap: { 'digital-output': [], pwm: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] } }
      props.drivers = [pca]
      props.jacks = [{ id: 'j-1', name: 'Moon', pins: [0], driver: 'pca' }]
      render(<RawConnectors {...props} />)
      fireEvent.click(tid('smoke-connector-cell-available-jack-4'))
      expect(tid('smoke-connector-kind').value).toBe('jack')
      expect(tid('smoke-connector-driver').value).toBe('pca')
      expect(within(tid('smoke-connector-form')).getByDisplayValue('Jack')).toBeTruthy()
    })
  })

  describe('group counts', () => {
    it('counts a pin listed under two capabilities once', () => {
      // A Tasmota channel is both a digital output and a PWM channel.
      const tasmota = { id: '1', name: 'CO2', pinmap: { 'digital-output': [0], pwm: [0] } }
      const outlet = { id: 'o', kind: 'outlet', pins: [0], used_by: ['co2'] }
      expect(groupCounts({ driver: tasmota, channels: [outlet] })).toEqual({ assigned: 1, total: 1, inUse: 1, connectors: 1 })
    })

    it('counts assigned pins rather than connectors, and only connectors in use as in use', () => {
      const pca = { id: '1', name: 'PCA9685', pinmap: { 'digital-output': [0, 1, 2, 3], pwm: [0, 1, 2, 3] } }
      const channels = [
        { id: 'j', kind: 'jack', pins: [0, 1], used_by: ['Kessil'] },
        { id: 'o1', kind: 'outlet', pins: [2], used_by: [] },
        { id: 'o2', kind: 'outlet', pins: [2] }
      ]
      expect(groupCounts({ driver: pca, channels })).toEqual({ assigned: 3, total: 4, inUse: 1, connectors: 3 })
    })

    it('counts pins outside the pinmap that connectors use', () => {
      const driver = { id: 'x', name: 'X', pinmap: { 'digital-output': [0] } }
      expect(groupCounts({ driver, channels: [{ id: 'o', kind: 'outlet', pins: [5] }] })).toEqual({ assigned: 1, total: 2, inUse: 0, connectors: 1 })
      expect(groupCounts({ driver: undefined, channels: [] })).toEqual({ assigned: 0, total: 0, inUse: 0, connectors: 0 })
    })

    it('shows assigned pins and connectors in use in the group header', () => {
      const props = {
        drivers: [{ id: '1', name: 'CO2', pinmap: { 'digital-output': [0], pwm: [0] } }],
        outlets: [{ id: 'o', name: 'CO2', pin: 0, driver: '1', used_by: ['co2'] }],
        inlets: [],
        jacks: [],
        analog_inputs: [],
        fetchDrivers: jest.fn(),
        fetchOutlets: jest.fn(),
        fetchInlets: jest.fn(),
        fetchJacks: jest.fn(),
        fetchAnalogInputs: jest.fn()
      }
      render(<RawConnectors {...props} />)
      const header = screen.getByRole('button', { name: /CO2/, expanded: true })
      expect(header.textContent).toContain('1 / 1 pins assigned')
      // Its only connector is in use, and its row says so: the header doesn't repeat it (#3618).
      expect(header.textContent).not.toContain('in use')
    })

    it('counts connectors in use in the header when some are not (#3618)', () => {
      const props = {
        drivers: [{ id: '1', name: 'Rpi', pinmap: { 'digital-output': [0, 1], pwm: [] } }],
        outlets: [
          { id: 'a', name: 'Heater', pin: 0, driver: '1', used_by: ['heater'] },
          { id: 'b', name: 'Spare', pin: 1, driver: '1', used_by: [] }
        ],
        inlets: [],
        jacks: [],
        analog_inputs: [],
        fetchDrivers: jest.fn(),
        fetchOutlets: jest.fn(),
        fetchInlets: jest.fn(),
        fetchJacks: jest.fn(),
        fetchAnalogInputs: jest.fn()
      }
      render(<RawConnectors {...props} />)
      const header = screen.getByRole('button', { name: /Rpi/, expanded: true })
      expect(header.textContent).toContain('1 of 2 connectors in use')
    })
  })

  describe('connectors in use', () => {
    const props = () => ({
      drivers: stockDrivers,
      outlets: [
        { id: 'out-1', name: 'O1', pin: 1, driver: 'rpi', used_by: ['Return'] },
        { id: 'out-2', name: 'O2', pin: 2, driver: 'rpi', used_by: [] }
      ],
      inlets: [],
      jacks: [],
      analog_inputs: [],
      fetchDrivers: jest.fn(),
      fetchOutlets: jest.fn(),
      fetchInlets: jest.fn(),
      fetchJacks: jest.fn(),
      fetchAnalogInputs: jest.fn(),
      deleteOutlet: jest.fn(),
      deleteInlet: jest.fn(),
      deleteJack: jest.fn(),
      deleteAnalogInput: jest.fn()
    })

    beforeEach(() => {
      window.localStorage.getItem = jest.fn(() => null)
      window.localStorage.setItem = jest.fn()
      showError.mockClear()
    })

    it('marks the connectors in use with what uses them, and filters on it', () => {
      render(<RawConnectors {...props()} />)
      const used = screen.getByTestId('smoke-connector-row-O1')
      expect(within(used).getByText('in use')).toBeTruthy()
      expect(used.textContent).toContain('Return')
      expect(within(screen.getByTestId('smoke-connector-row-O2')).getByText('available')).toBeTruthy()

      fireEvent.click(screen.getByLabelText('In use'))
      expect(screen.getByTestId('smoke-connector-row-O1')).toBeTruthy()
      expect(screen.queryByTestId('smoke-connector-row-O2')).toBeNull()
    })

    it('says the use is unknown when the API could not tell, and keeps it under In use', () => {
      const p = props()
      p.outlets = p.outlets.concat([{ id: 'out-3', name: 'O3', pin: 3, driver: 'rpi' }])
      render(<RawConnectors {...p} />)
      expect(within(screen.getByTestId('smoke-connector-row-O3')).getByText('use unknown')).toBeTruthy()
      expect(within(screen.getByTestId('smoke-connector-row-O3')).queryByText('available')).toBeNull()

      fireEvent.click(screen.getByLabelText('In use'))
      expect(screen.getByTestId('smoke-connector-row-O3')).toBeTruthy()
      expect(screen.queryByTestId('smoke-connector-row-O2')).toBeNull()
    })

    it('does not delete a connector in use and says what uses it', async () => {
      const p = props()
      const component = new RawConnectors(p)
      patchSetState(component)
      component.handleDeleteChannel({ id: 'out-1', kind: 'outlet', name: 'O1', used_by: ['Return'] })
      component.toggleSelection({ id: 'out-1', kind: 'outlet', name: 'O1', used_by: ['Return'] })
      component.toggleSelection({ id: 'out-2', kind: 'outlet', name: 'O2', used_by: [] })
      component.handleBatchDelete()
      await Promise.resolve()
      expect(p.deleteOutlet).not.toHaveBeenCalled()
      expect(showError).toHaveBeenCalledTimes(2)
      expect(showError).toHaveBeenCalledWith('O1 is used by Return. Remove it there first.')
    })

    it('still deletes a connector nothing uses', async () => {
      const p = props()
      const component = new RawConnectors(p)
      patchSetState(component)
      component.handleDeleteChannel({ id: 'out-2', kind: 'outlet', name: 'O2', used_by: [] })
      await Promise.resolve()
      expect(showError).not.toHaveBeenCalled()
      expect(p.deleteOutlet).toHaveBeenCalledWith('out-2')
    })
  })
})
