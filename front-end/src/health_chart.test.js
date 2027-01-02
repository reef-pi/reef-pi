import React from 'react'
import { RawHealthChart } from './health_chart'
import 'isomorphic-fetch'

describe('Health', () => {
  const fetchHealth = jest.fn()

  beforeEach(() => {
    jest.spyOn(window, 'setInterval').mockReturnValue(123)
    jest.spyOn(window, 'clearInterval').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  it('fetches health data on mount and renders empty state when data is missing', () => {
    const chart = new RawHealthChart({
      fetchHealth,
      health_stats: {},
      height: 100
    })

    expect(window.setInterval).toHaveBeenCalledWith(fetchHealth, 60 * 1000)

    chart.componentDidMount()

    expect(fetchHealth).toHaveBeenCalledTimes(1)
    expect(chart.render().type).toBe('div')
  })

  it('renders empty state for undefined and empty-array health stats', () => {
    expect(new RawHealthChart({
      fetchHealth,
      health_stats: undefined,
      height: 100
    }).render().props.children).toBeUndefined()

    expect(new RawHealthChart({
      fetchHealth,
      health_stats: [],
      height: 100
    }).render().props.children).toBeUndefined()
  })

  it('clears the polling timer on unmount', () => {
    const chart = new RawHealthChart({
      fetchHealth,
      health_stats: { current: [] },
      trend: 'current',
      height: 100
    })

    chart.componentWillUnmount()

    expect(window.clearInterval).toHaveBeenCalledWith(123)
  })

  it('does not mutate health stats while preparing chart rows', () => {
    const current = [
      { time: 'Jul-01-10:10, 2024', cpu: 2, memory: 3, cpu_temp: 4 },
      { time: 'Jul-01-10:00, 2024', cpu: 1, memory: 2, cpu_temp: 3 }
    ]
    const chart = new RawHealthChart({
      fetchHealth,
      health_stats: { current },
      trend: 'current',
      height: 100
    })

    const rendered = chart.render()
    const lineChart = rendered.props.children[1].props.children

    expect(lineChart.props.data.map(item => item.time)).toEqual(['Jul-01-10:00, 2024', 'Jul-01-10:10, 2024'])

    expect(current.map(item => item.time)).toEqual(['Jul-01-10:10, 2024', 'Jul-01-10:00, 2024'])
    expect(current[0].ts).toBeUndefined()
    const lines = lineChart.props.children[5]
    expect(lines.map(line => line.props.unit)).toEqual(['', '%', '°C'])
    expect(new Set(lines.map(line => line.props.strokeDasharray)).size).toBe(3)
    const summary = rendered.props.children[2]
    expect(summary.props.children[0].props.dateTime).toBe(new Date(2024, 6, 1, 10, 10).toISOString())
    const items = summary.props.children[1].props.children
    expect(items.map(item => item.props.children[2].props.children)).toEqual(['2', '3%', '4°C'])
    // Each legend mark takes its line's colour (#3594).
    expect(items.map(item => item.props.children[0].props.children.props.stroke)).toEqual([
      'var(--reefpi-color-success)', 'var(--reefpi-color-warn)', 'var(--reefpi-color-error)'
    ])
    expect(summary.props.children[0].props.children).toBe('Jul 1, 2024 10:10')
    chart.state.compact = true
    const compact = chart.render().props.children[1].props.children
    // A phone keeps one axis, memory, on the left, with its unit (#3611).
    const [load, memory, temperature] = compact.props.children.slice(0, 3)
    expect([load.props.hide, memory.props.hide, temperature.props.hide]).toEqual([true, false, true])
    expect(memory.props).toMatchObject({ orientation: 'left', unit: '%' })
    const wide = rendered.props.children[1].props.children.props.children.slice(0, 3)
    expect(wide.map(axis => [axis.props.orientation, axis.props.unit, axis.props.hide])).toEqual([
      ['left', undefined, false], ['right', '%', false], ['right', '°C', false]
    ])
  })

  it('keeps recent minute samples visible across downtime and ignores legacy startup placeholders', () => {
    const current = [
      { time: 'Feb-25-22:17, 2022', cpu: 0.08, memory: 10, cpu_temp: 0 },
      { time: 'Dec-14-16:00, 2026', cpu: 0, memory: 32, cpu_temp: 0 },
      { time: 'Dec-15-14:10, 2026', cpu: 0, memory: 0, cpu_temp: 0 },
      { time: 'Dec-15-14:11, 2026', cpu: 0, memory: 35, cpu_temp: 41.32 },
      { time: 'Dec-15-14:12, 2026', cpu: 0.03, memory: 36, cpu_temp: 42.39 }
    ]
    const chart = new RawHealthChart({ fetchHealth, health_stats: { current } })
    const lineChart = chart.render().props.children[1].props.children
    expect(lineChart.props.data.map(row => row.cpu_temp)).toEqual([null, 41.32, 42.39])
    expect(lineChart.props.data.map(row => row.cpu)).toEqual([0, 0, 0.03])
    expect(lineChart.props.children[3].props.type).toBe('category')
  })

  it('dates historical ticks and draws the first measured temperature after an upgrade', () => {
    const historical = [
      { time: 'Sep-28-18:00, 2022', cpu: 0.1, memory: 15, cpu_temp: 0 },
      { time: 'Dec-15-18:00, 2026', cpu: 0.2, memory: 21, cpu_temp: 40.62 }
    ]
    const view = new RawHealthChart({ fetchHealth, trend: 'historical', health_stats: { historical } }).render()
    const chart = view.props.children[1].props.children
    const axis = chart.props.children[3]
    expect(chart.props.data.map(row => axis.props.tickFormatter(row.ts))).toEqual([
      expect.stringContaining('2022'), expect.stringContaining('2026')
    ])
    expect(chart.props.children[5][2].props.dot).toBe(true)
  })

  it('uses constructor trend fallback and clears no timer when absent', () => {
    const chart = new RawHealthChart({
      fetchHealth,
      health_stats: {
        historical: [
          { time: 'Jul-01-10:00, 2024', cpu: 1, memory: 2, cpu_temp: 3 }
        ]
      },
      trend: 'historical',
      height: 120
    })
    chart.state.timer = null

    const rendered = chart.render()

    expect(rendered.props.children[0].props.children.join('')).toContain('historical')
    expect(rendered.props.children[1].props.height).toBe(120)

    chart.componentWillUnmount()
    expect(window.clearInterval).not.toHaveBeenCalledWith(null)
  })
})
