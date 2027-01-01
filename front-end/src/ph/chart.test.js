import Chart, { RawPhChart } from './chart'
import ChartEmpty from 'ui_components/chart_empty'
import { Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import 'isomorphic-fetch'

const probeConfig = {
  id: '1',
  name: 'pH Probe',
  chart: { color: '#0088ff', ymin: 6, ymax: 9, unit: 'pH' },
  notify: { enable: true, min: 7, max: 8.5 }
}

const readings = {
  historical: [
    { time: 'Jul-01-10:10, 2024', value: 7.4 },
    { time: 'Jul-01-10:00, 2024', value: 7.1 },
    { time: 'Jul-01-10:05, 2024', value: 7.2 }
  ],
  current: []
}

describe('pH Chart', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  it('renders empty placeholders when config or readings are missing', () => {
    expect(new RawPhChart({
      probe_id: '1',
      config: undefined,
      readings,
      type: 'historical',
      fetchProbeReadings: jest.fn()
    }).render().type).toBe('div')
    expect(new RawPhChart({
      probe_id: '1',
      config: probeConfig,
      readings: undefined,
      type: 'historical',
      fetchProbeReadings: jest.fn()
    }).render().type).toBe(ChartEmpty)
    expect(Chart).toBeDefined()
  })

  it('renders sorted readings, thresholds, and chart props without mutating data', () => {
    const originalHistorical = readings.historical.map(reading => ({ ...reading }))
    const chart = new RawPhChart({
      probe_id: '1',
      config: probeConfig,
      readings,
      type: 'historical',
      height: 220,
      fetchProbeReadings: jest.fn()
    })
    const rendered = chart.render()
    const responsiveContainer = rendered.props.children[1]
    const lineChart = responsiveContainer.props.children
    const [line, xAxis, tooltip, yAxis, minLine, maxLine] = lineChart.props.children

    expect(rendered.props.children[0].props.children.join('')).toContain('pH Probe (7.40 pH) · ')
    expect(responsiveContainer.props.height).toBe(220)
    expect(lineChart.props.data.map(reading => reading.value)).toEqual([7.1, 7.2, 7.4])
    expect(readings.historical).toEqual(originalHistorical)
    expect(readings.historical[0].ts).toBeUndefined()
    expect(line.type).toBe(Line)
    expect(line.props).toMatchObject({ dataKey: 'value', stroke: '#0088ff', isAnimationActive: false, dot: false })
    expect(xAxis.type).toBe(XAxis)
    expect(xAxis.props).toMatchObject({ dataKey: 'ts', type: 'number', scale: 'time', domain: ['auto', 'auto'] })
    expect(tooltip.type).toBe(Tooltip)
    const event = new Date(2024, 6, 1, 10, 5)
    expect(tooltip.props.labelFormatter(event.getTime())).toBe('Jul 1, 2024 10:05')
    expect(tooltip.props.formatter(7.234)).toEqual(['7.23', 'pH'])
    expect(yAxis.type).toBe(YAxis)
    expect(yAxis.props).toMatchObject({ dataKey: 'value', domain: [6, 9] })
    expect(minLine.type).toBe(ReferenceLine)
    expect(minLine.props).toMatchObject({ y: 7, stroke: 'orange', strokeDasharray: '4 2' })
    expect(maxLine.type).toBe(ReferenceLine)
    expect(maxLine.props).toMatchObject({ y: 8.5, stroke: 'orange', strokeDasharray: '4 2' })
  })

  it('skips fetch on mount when entity is not in store (deleted)', () => {
    const fetchProbeReadings = jest.fn()
    const chart = new RawPhChart({
      probe_id: '1',
      config: undefined,
      readings: undefined,
      type: 'historical',
      fetchProbeReadings
    })
    chart.setState = jest.fn()
    chart.componentDidMount()
    expect(fetchProbeReadings).not.toHaveBeenCalled()
    expect(chart.setState).not.toHaveBeenCalled()
  })

  it('starts polling via componentDidUpdate when entity loads after mount', () => {
    const fetchProbeReadings = jest.fn()
    const chart = new RawPhChart({
      probe_id: '1',
      config: undefined,
      readings: undefined,
      type: 'historical',
      fetchProbeReadings
    })
    chart.setState = jest.fn(update => {
      chart.state = { ...chart.state, ...update }
    })
    chart.componentDidMount()
    expect(fetchProbeReadings).not.toHaveBeenCalled()

    chart.props = { ...chart.props, config: probeConfig }
    chart.componentDidUpdate({ config: undefined })
    expect(fetchProbeReadings).toHaveBeenCalledWith('1')
  })

  it('polls readings on mount and clears the timer on unmount', () => {
    jest.useFakeTimers()
    const fetchProbeReadings = jest.fn()
    const chart = new RawPhChart({
      probe_id: '1',
      config: probeConfig,
      readings,
      type: 'historical',
      fetchProbeReadings
    })
    chart.setState = jest.fn(update => {
      chart.state = { ...chart.state, ...update }
    })

    chart.componentDidMount()
    jest.advanceTimersByTime(15000)
    chart.componentWillUnmount()

    expect(fetchProbeReadings).toHaveBeenCalledWith('1')
    expect(fetchProbeReadings).toHaveBeenCalledTimes(2)
  })
})

it('labels retained zero readings and recovers on a fresh epoch sample', () => {
  const now = new Date(2026, 4, 12, 15, 0)
  jest.useFakeTimers().setSystemTime(now)
  try {
    const title = (age, enable = true) => new RawPhChart({
      type: 'current',
      config: { ...probeConfig, period: 60, enable },
      readings: { current: [{ time: 'May-12-15:00, 2026', time_ms: now.getTime() - age, value: 0 }] }
    }).render().props.children[0].props.children.join('')
    expect(title(240000)).toContain('0.00 pH')
    expect(title(240000)).toContain('14:56')
    expect(title(0, false)).toContain('15:00')
    expect(title(0)).toBe('pH Probe (0.00 pH)')
  } finally {
    jest.useRealTimers()
  }
})
