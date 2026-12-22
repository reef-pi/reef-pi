import React from 'react'
import SavedCharts from './saved_charts'
import HealthChart from 'health_chart'
import LightChart from 'lighting/charts/generic'
import { RawDashboardMain, equipmentStripItems, mapStateToProps } from './main'

describe('equipmentStripItems', () => {
  it('maps the API on flag to the strip switch state', () => {
    const items = equipmentStripItems([
      { id: '1', name: 'Eq1', on: true, outlet: '3' },
      { id: '2', name: 'Eq2', on: false, outlet: '4' }
    ])
    expect(items.map(item => [item.id, item.name, item.state])).toEqual([
      ['1', 'Eq1', 'on'],
      ['2', 'Eq2', 'off']
    ])
  })

  it('tolerates a missing equipment list', () => {
    expect(equipmentStripItems(undefined)).toEqual([])
  })
})

describe('<RawDashboardMain />', () => {
  it('hands the dashboard strip items carrying their on/off state', () => {
    const capabilities = { temperature: true, ph: false, ato: true, equipment: true }
    const element = new RawDashboardMain({ capabilities, equipment: [{ id: '1', name: 'Eq1', on: true }], updateEquipment: jest.fn() }).render()
    expect(element.props.equipment).toEqual([expect.objectContaining({ id: '1', state: 'on' })])
    expect(element.props.capabilities).toBe(capabilities)
  })

  it('maps only dashboard setup capabilities from Redux state', () => {
    expect(mapStateToProps({
      capabilities: { temperature: true, ph: false, ato: true, equipment: false, dev_mode: true },
      equipment: [],
      tcs: [],
      phprobes: [],
      atos: []
    }).capabilities).toEqual({
      temperature: true,
      ph: false,
      ato: true,
      equipment: false
    })
  })
})

describe('saved dashboard charts', () => {
  it('loads and renders the saved health and lighting row alongside the overview', () => {
    const dashboard = {
      row: 1, column: 2, width: 500, height: 300,
      grid_details: [[{ type: 'health', id: 'current' }, { type: 'lights', id: '1' }]]
    }
    const fetchDashboard = jest.fn()
    const main = new RawDashboardMain({ ...mapStateToProps({ dashboard }), fetchDashboard })
    main.componentDidMount()
    expect(fetchDashboard).toHaveBeenCalledTimes(1)
    const grid = main.render().props.children
    expect(grid.type).toBe(SavedCharts)
    const [row] = SavedCharts(grid.props)
    const charts = row.props.children.map(cell => cell.props.children.props.children)
    expect(charts.map(chart => chart.type)).toEqual([HealthChart, LightChart])
    expect(charts[0].props).toMatchObject({ trend: 'current', height: 300 })
    expect(charts[1].props).toMatchObject({ light_id: '1', width: 500 })
  })
})

it.each([
  [undefined, 'reef-pi'],
  [{}, 'reef-pi'],
  [{ name: '  ' }, 'reef-pi'],
  [{ name: '  Planted <A> & B  ' }, 'Planted <A> & B']
])('passes the controller identity from %j to the dashboard', (info, name) => {
  const dashboard = new RawDashboardMain(mapStateToProps({ info })).render()
  expect(dashboard.props.displayName).toBe(name)
})
