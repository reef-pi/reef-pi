import SavedCharts from './saved_charts'
import HealthChart from 'health_chart'
import LightChart from 'lighting/charts/generic'
import TemperatureChart from 'temperature/readings_chart'
import PhChart from 'ph/chart'
import AtoChart from 'ato/chart'
import EquipmentPanel from 'equipment/ctrl_panel'
import controllerName from 'utils/controllerName'
import DoserChart from 'doser/chart'
import ChartEmpty from 'ui_components/chart_empty'

describe('saved dashboard charts', () => {
  it('preserves configured probes, equipment and row order', () => {
    const config = {
      row: 2, column: 2,
      grid_details: [
        [{ type: 'temp_current', id: '4' }, { type: 'ph_current', id: '5' }],
        [{ type: 'ato', id: '6' }, { type: 'equipment_ctrlpanel' }]
      ]
    }
    const charts = SavedCharts({ config }).map(row => row.props.children.map(cell => cell.props.children.props.children.props.children))
    expect(charts.map(row => row.map(chart => chart.type))).toEqual([[TemperatureChart, PhChart], [AtoChart, EquipmentPanel]])
    expect(charts[0][0].props.sensor_id).toBe('4')
    expect(charts[0][1].props.probe_id).toBe('5')
    expect(charts[1][0].props.ato_id).toBe('6')
  })

  it('says a cell\'s item no longer exists once its list has loaded (#3615)', () => {
    const config = { row: 1, column: 2, grid_details: [[{ type: 'doser', id: '999' }, { type: 'temp_current', id: '4' }]] }
    const chartsWith = inventory => SavedCharts({ config, inventory })[0].props.children
      .map(cell => cell.props.children.props.children.props.children)

    // While the lists load, the cells keep their charts.
    let [doser, temperature] = chartsWith({ loaded: {}, dosers: [], tcs: [] })
    expect(doser.type).toBe(DoserChart)
    expect(temperature.type).toBe(TemperatureChart)

    ;[doser, temperature] = chartsWith({ loaded: { dosers: true, tcs: true }, dosers: [{ id: '1' }], tcs: [{ id: '4' }] })
    expect(doser.type).toBe(ChartEmpty)
    expect(doser.props.title).toBe('Doser')
    expect(doser.props.children).toMatch(/no longer exists/)
    expect(temperature.type).toBe(TemperatureChart)
  })

  it('renders the saved health and lighting row at the configured size', () => {
    const dashboard = {
      row: 1, column: 2, width: 500, height: 300,
      grid_details: [[{ type: 'health', id: 'current' }, { type: 'lights', id: '1' }]]
    }
    const [row] = SavedCharts({ config: dashboard })
    const charts = row.props.children.map(cell => cell.props.children.props.children.props.children)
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
])('resolves the shell controller identity from %j', (info, name) => {
  expect(controllerName(info)).toBe(name)
})

describe('dashboard cell frames (#3592)', () => {
  it('frames every chart cell, but not a stat panel, which draws its own', () => {
    const config = {
      row: 1,
      column: 2,
      grid_details: [[{ type: 'equipment_ctrlpanel', id: 'current' }, { type: 'stat', id: 'temperature:1' }]]
    }
    const [row] = SavedCharts({ config })
    const [panel, stat] = row.props.children.map(cell => cell.props.children)

    expect(panel.props.type).toBe('equipment_ctrlpanel')
    expect(panel.type({ type: 'equipment_ctrlpanel', children: 'x' }).props.className).toBe('reefpi-dashboard-cell')
    expect(stat.type({ type: 'stat', children: 'x' })).toBe('x')
  })
})
