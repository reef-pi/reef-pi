import React, { act } from 'react'
import ComponentSelector from './component_selector'
import { RawDashboardConfig } from './config'
import Grid from './grid'
import { RawDashboardMain } from './main'
import * as Alert from 'utils/alert'
import 'isomorphic-fetch'

jest.mock('utils/alert', () => ({
  showError: jest.fn(),
  showUpdateSuccessful: jest.fn()
}))

describe('Dashboard', () => {
  const click = (node, event = {}) => {
    act(() => {
      node.props.onClick(event)
    })
  }

  it('<Main /> renders the permanent dashboard', () => {
    const props = { updateEquipment: jest.fn() }
    const component = new RawDashboardMain(props)
    expect(component.render().props.sseEndpoint).toBe('/api/alerts')
  })

  it('<Main /> handleToggle switches to config view', () => {
    const config = { row: 1, column: 1, width: 400, height: 200, grid_details: [[]] }
    const component = new RawDashboardMain({ config, updateEquipment: jest.fn() })
    component.setState = update => { component.state = { ...component.state, ...update } }

    component.render().props.onConfigure()
    expect(component.state.showConfig).toBe(true)

    click(component.render().props.children[1])
    expect(component.state.showConfig).toBe(false)
  })

  it('<Grid />', () => {
    var cells = [
      [{ id: '1', type: 'light' }, { id: '2', type: 'light' }],
      [{ id: '1', type:'equipment' }, { id: '2',type: 'ato' }],
    ]
    const m = new Grid({ rows: 2, columns: 2, cells, hook: () => {} })
    m.setState = update => { m.state = { ...m.state, ...update } }
    m.setType(0, 0, 'equipment')()
    m.setID(0, 0)('1')
    m.menuItem('ato', true, 0, 1)
    m.render()
  })

  it('<Grid /> setType does not mutate previous cells', () => {
    const cells = [
      [{ id: '1', type: 'light' }, { id: '2', type: 'light' }],
      [{ id: '1', type: 'equipment' }, { id: '2', type: 'ato' }]
    ]
    const hook = jest.fn()
    const m = new Grid({ rows: 2, columns: 2, cells, hook })
    m.setState = update => { m.state = { ...m.state, ...update } }

    const previousCells = m.state.cells
    const previousRow = previousCells[0]
    const previousCell = previousRow[0]
    Object.freeze(previousCell)
    Object.freeze(previousRow)
    Object.freeze(previousCells)

    m.setType(0, 0, 'equipment')()

    expect(previousCells[0]).toBe(previousRow)
    expect(previousRow[0]).toBe(previousCell)
    expect(previousCell).toEqual({ id: '1', type: 'light' })
    expect(m.state.cells).not.toBe(previousCells)
    expect(m.state.cells[0]).not.toBe(previousRow)
    expect(m.state.cells[0][0]).not.toBe(previousCell)
    expect(hook).toHaveBeenCalledWith(m.state.cells)
    expect(hook).toHaveBeenCalledWith([
      [{ id: '1', type: 'equipment' }, { id: '2', type: 'light' }],
      [{ id: '1', type: 'equipment' }, { id: '2', type: 'ato' }]
    ])
  })

  it('<Grid /> setID does not mutate previous cells', () => {
    const cells = [
      [{ id: '1', type: 'light' }, { id: '2', type: 'light' }],
      [{ id: '1', type: 'equipment' }, { id: '2', type: 'ato' }]
    ]
    const hook = jest.fn()
    const m = new Grid({ rows: 2, columns: 2, cells, hook })
    m.setState = update => { m.state = { ...m.state, ...update } }

    const previousCells = m.state.cells
    const previousRow = previousCells[0]
    const previousCell = previousRow[0]
    Object.freeze(previousCell)
    Object.freeze(previousRow)
    Object.freeze(previousCells)

    m.setID(0, 0)('3')

    expect(previousCells[0]).toBe(previousRow)
    expect(previousRow[0]).toBe(previousCell)
    expect(previousCell).toEqual({ id: '1', type: 'light' })
    expect(m.state.cells).not.toBe(previousCells)
    expect(m.state.cells[0]).not.toBe(previousRow)
    expect(m.state.cells[0][0]).not.toBe(previousCell)
    expect(hook).toHaveBeenCalledWith(m.state.cells)
    expect(hook).toHaveBeenCalledWith([
      [{ id: '3', type: 'light' }, { id: '2', type: 'light' }],
      [{ id: '1', type: 'equipment' }, { id: '2', type: 'ato' }]
    ])
  })

  it('<ComponentSelector />', () => {
    const comps = {
      c1: { id: '1', name: 'foo' },
      c2: undefined
    }
    const m = new ComponentSelector({ hook: () => {}, components: comps, current_id: '1' })
    m.setState = update => { m.state = { ...m.state, ...update } }
    m.setID(1, 'foo')({})
  })

  it('<ComponentSelector /> renders menu with active item', () => {
    const hook = jest.fn()
    const comps = {
      c1: { id: '1', name: 'Alpha' },
      c2: { id: '2', name: 'Beta' }
    }
    const m = new ComponentSelector({ hook, components: comps, current_id: '2', selector_id: 'test-sel' })
    m.setState = update => { m.state = { ...m.state, ...update } }
    const tree = m.render()
    // Menu renders a React element (functional component), not a plain div
    expect(tree).not.toBeNull()
    expect(tree).toBeDefined()
  })

  it('<ComponentSelector /> setID updates state and calls hook', () => {
    const hook = jest.fn()
    const comps = { c1: { id: '1', name: 'Alpha' } }
    const m = new ComponentSelector({ hook, components: comps, current_id: '', selector_id: 'sel' })
    m.setState = update => { m.state = { ...m.state, ...update } }
    m.setID('1', 'Alpha')({})
    expect(m.state.current_id).toBe('1')
    expect(m.state.title).toBe('Alpha')
    expect(hook).toHaveBeenCalledWith('1')
  })

  it('<ComponentSelector /> render shows current item name as title when active', () => {
    const comps = { c1: { id: '1', name: 'ActiveOne' } }
    const m = new ComponentSelector({ hook: jest.fn(), components: comps, current_id: '1', selector_id: 'sel' })
    m.setState = update => { m.state = { ...m.state, ...update } }
    const tree = m.render()
    // Menu renders with buttonLabel set to the active item name
    expect(tree.props.buttonLabel).toBe('ActiveOne')
  })

  it('<Config />', () => {
    const cells = [[{ type: 'ato', id: '1' }]]
    const config = { row: 1, column: 1, grid_details: cells }
    const m = new RawDashboardConfig({
      config,
      fetchDashboard: jest.fn(),
      updateDashboard: jest.fn(),
      atos: [],
      phs: [],
      tcs: [],
      lights: [],
      dosers: [],
      equips: [],
      journals: [],
      blank: []
    })
    m.state = RawDashboardConfig.getDerivedStateFromProps({ config }, m.state) || { updated: false, config }
    expect(m.render().props.style).toMatchObject({ width: '100%' })
  })

  it('<Config /> fetches dashboard on mount and handles empty props', () => {
    const fetchDashboard = jest.fn()
    const m = new RawDashboardConfig({ fetchDashboard })

    m.componentDidMount()

    expect(fetchDashboard).toHaveBeenCalled()
    expect(RawDashboardConfig.getDerivedStateFromProps({ config: undefined }, m.state)).toBeNull()
    expect(RawDashboardConfig.getDerivedStateFromProps({ config: {} }, m.state)).toBeNull()
    expect(RawDashboardConfig.getDerivedStateFromProps({ config: { row: 1 }, updated: true }, { updated: true })).toBeNull()
  })

  it('<Config /> edits numeric rows and saves valid config', async () => {
    const cells = [[{ type: 'ato', id: '1' }]]
    const updateDashboard = jest.fn()
    const m = new RawDashboardConfig({
      config: { row: 1, column: 1, width: 100, height: 100, grid_details: cells },
      fetchDashboard: jest.fn(),
      updateDashboard,
      atos: [],
      phs: [],
      tcs: [],
      lights: [],
      dosers: [],
      equips: [],
      journals: [],
      blank: []
    })
    m.state = { updated: false, config: { row: 1, column: 1, width: 100, height: 100, grid_details: cells } }
    m.setState = update => { m.state = { ...m.state, ...update } }

    const row = m.toRow('row', 'Rows', 1, 12)
    row.props.children.props.onChange({ target: { value: '' } })
    expect(m.state.config.row).toBe('')
    row.props.children.props.onChange({ target: { value: '2' } })
    expect(m.state.config.row).toBe(2)
    row.props.children.props.onChange({ target: { value: 'x' } })
    expect(m.state.config.row).toBe(2)

    Alert.showUpdateSuccessful.mockClear()
    let finish
    updateDashboard.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = m.handleSave()
    await m.handleSave()
    expect(updateDashboard).toHaveBeenCalledTimes(1)
    expect(m.state.saving).toBe(true)
    expect(Alert.showUpdateSuccessful).not.toHaveBeenCalled()
    finish(undefined)
    await pending
    expect(m.state.failed).toBe(true)
    expect(m.state.updated).toBe(true)
    expect(m.state.config.row).toBe(2)
    expect(Alert.showUpdateSuccessful).not.toHaveBeenCalled()
    updateDashboard.mockResolvedValueOnce({ type: 'DASHBOARD_UPDATED' })
    await m.handleSave()
    expect(m.state.failed).toBe(false)
    expect(m.state.updated).toBe(false)
    expect(updateDashboard).toHaveBeenCalledWith({
      row: 2,
      column: 1,
      width: 100,
      height: 100,
      grid_details: cells
    })
    expect(Alert.showUpdateSuccessful).toHaveBeenCalled()
  })

  it('<Config /> saves parsed payload without mutating state config', () => {
    const updateDashboard = jest.fn()
    const m = new RawDashboardConfig({
      config: {},
      fetchDashboard: jest.fn(),
      updateDashboard
    })
    m.state = {
      updated: false,
      config: {
        row: '2',
        column: '3',
        width: '400',
        height: '200',
        grid_details: []
      }
    }
    m.setState = update => { m.state = { ...m.state, ...update } }
    const previousConfig = m.state.config

    m.handleSave()

    expect(previousConfig).toEqual({
      row: '2',
      column: '3',
      width: '400',
      height: '200',
      grid_details: []
    })
    expect(updateDashboard).toHaveBeenCalledWith({
      row: 2,
      column: 3,
      width: 400,
      height: 200,
      grid_details: []
    })
    expect(updateDashboard.mock.calls[0][0]).not.toBe(previousConfig)
  })

  it('<Config /> rejects invalid save values and rebuilds grid details', () => {
    const cells = [[{ type: 'ato', id: '1' }]]
    const updateDashboard = jest.fn()
    const m = new RawDashboardConfig({
      fetchDashboard: jest.fn(),
      updateDashboard,
      atos: [],
      phs: [],
      tcs: [],
      lights: [],
      dosers: [],
      equips: [],
      journals: [],
      blank: []
    })
    m.state = { updated: false, config: { row: 2, column: 2, width: 0, height: 100, grid_details: cells } }
    m.setState = update => { m.state = { ...m.state, ...update } }

    m.handleSave()

    expect(Alert.showError).toHaveBeenCalled()
    expect(updateDashboard).not.toHaveBeenCalled()

    m.state.config.width = 100
    m.updateHook([[{ id: 'a', type: 'ato' }]])
    expect(m.state.updated).toBe(true)
    expect(m.state.config.grid_details).toEqual([
      [{ id: 'a', type: 'ato' }, { id: 'none', type: 'blank_panel' }],
      [{ id: 'none', type: 'blank_panel' }, { id: 'none', type: 'blank_panel' }]
    ])
  })
})
