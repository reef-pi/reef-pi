import ReadingsChart, { RawReadingsChart } from './readings_chart'
import { Area, ReferenceArea, Tooltip, XAxis, YAxis } from 'recharts'
import 'isomorphic-fetch'

const config = {
  id: '1',
  name: 'Water',
  chart: { color: '#ff0000', ymin: 70, ymax: 90 },
  fahrenheit: true
}

const todayTimestamp = time => {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const today = new Date()
  return `${months[today.getMonth()]}-${String(today.getDate()).padStart(2, '0')}-${time}, ${today.getFullYear()}`
}

describe('Temperature ReadingsChart', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  it('renders empty placeholders when config or usage are missing', () => {
    expect(new RawReadingsChart({
      sensor_id: '1',
      config: undefined,
      usage: { current: [] },
      fetch: jest.fn()
    }).render().type).toBe('div')
    expect(new RawReadingsChart({
      sensor_id: '1',
      config,
      usage: undefined,
      fetch: jest.fn()
    }).render().type).toBe('div')
    expect(ReadingsChart).toBeDefined()
  })

  it('renders sorted current readings and chart props without mutating data', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 0, 2, 10, 11))
    const current = [
      { time: todayTimestamp('10:10'), value: 78.123 },
      { time: todayTimestamp('10:00'), value: 77.345 },
      { time: todayTimestamp('10:05'), value: 77.987 }
    ]
    const originalCurrent = current.map(reading => ({ ...reading }))
    const chart = new RawReadingsChart({
      sensor_id: '1',
      config,
      usage: { current },
      height: 220,
      fetch: jest.fn()
    })
    const rendered = chart.render()
    const responsiveContainer = rendered.props.children[1]
    const areaChart = responsiveContainer.props.children
    const [, yAxis, xAxis, tooltip, area] = areaChart.props.children

    expect(rendered.props.children[0].props.children).toEqual(['Water', ' — ', '78.12 °F'])
    expect(responsiveContainer.props).toMatchObject({ height: 220, width: '100%' })
    expect(areaChart.props.data.map(reading => reading.value)).toEqual([77.345, 77.987, 78.123])
    expect(current).toEqual(originalCurrent)
    expect(yAxis.type).toBe(YAxis)
    expect(yAxis.props).toMatchObject({ dataKey: 'value', allowDecimals: 'false', domain: [70, 90] })
    expect(xAxis.type).toBe(XAxis)
    expect(xAxis.props).toMatchObject({ dataKey: 'ts', type: 'number', scale: 'time' })
    expect(tooltip.type).toBe(Tooltip)
    expect(tooltip.props.formatter(78.123)).toEqual(['78.12', '°F'])
    expect(area.type).toBe(Area)
    expect(area.props).toMatchObject({
      type: 'linear',
      dataKey: 'value',
      stroke: '#ff0000',
      isAnimationActive: false,
      fill: 'none'
    })
  })

  const bandsOf = probe => {
    const current = [{ time: 'Oct-01-00:01, 2023', value: 79 }]
    const view = new RawReadingsChart({ config: probe, usage: { current } }).render()
    return view.props.children[1].props.children.props.children[0]
  }

  it('fits the Y axis to the readings when the chart range is unset (#3610)', () => {
    const chart = new RawReadingsChart({
      sensor_id: '1',
      config: { ...config, chart: { color: '#ff0000', ymin: 0, ymax: 0 } },
      usage: { current: [{ time: todayTimestamp('10:00'), value: 23.7 }] },
      height: 220,
      fetch: jest.fn()
    })
    const areaChart = chart.render().props.children[1].props.children
    const yAxis = areaChart.props.children.find(child => child && child.type === YAxis)
    expect(yAxis.props.domain).toEqual(['auto', 'auto'])
  })

  it('draws no fill and no bands when the probe has no ranges', () => {
    expect(bandsOf({ ...config, control: false })).toEqual([])
  })

  it('shows state with the threshold bands, not with the configured colour', () => {
    const bands = bandsOf({ ...config, control: true, min: 76, max: 80, notify: { enable: true, min: 74, max: 82 } })
    expect(bands.every(band => band.type === ReferenceArea)).toBe(true)
    expect(bands.map(band => [band.props.y1, band.props.y2, band.props.fill])).toEqual([
      [74, 76, 'var(--reefpi-color-band-warn)'],
      [76, 80, 'var(--reefpi-color-band-safe)'],
      [80, 82, 'var(--reefpi-color-band-warn)']
    ])
    expect(bands.every(band => band.props.ifOverflow === 'hidden')).toBe(true)
    expect(bands.some(band => band.props.fill === config.chart.color)).toBe(false)
  })

  it('uses the alert range alone when the probe does not control', () => {
    const bands = bandsOf({ ...config, control: false, notify: { enable: true, min: 74, max: 82 } })
    expect(bands.map(band => [band.props.y1, band.props.y2, band.props.fill])).toEqual([
      [74, 82, 'var(--reefpi-color-band-safe)']
    ])
  })

  it('ignores a disabled alert range and an empty control range', () => {
    expect(bandsOf({ ...config, control: true, min: 0, max: 0, notify: { enable: false, min: 74, max: 82 } })).toEqual([])
  })

  it('shows the last recorded day across midnight with a dated stale label', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 0, 2))
    const current = [
      { time: 'Oct-01-00:01, 2023', value: 79.03 },
      { time: 'Sep-30-23:59, 2023', value: 78 },
      { time: 'Jan-01-00:01, 2022', value: 72 }
    ]
    const view = new RawReadingsChart({ config, usage: { current } }).render()
    expect(view.props.children[0].props.children.join('')).toMatch(/Last recorded 79.03 °F.*2023/)
    expect(view.props.children[1].props.children.props.data.map(r => r.value)).toEqual([78, 79.03])
  })

  it('marks a single point and explains an empty series', () => {
    const current = [{ time: 'Oct-01-00:01, 2023', value: 79 }]
    const view = new RawReadingsChart({ config, usage: { current } }).render()
    expect(view.props.children[1].props.children.props.children[4].props.dot).toBe(true)
    const empty = new RawReadingsChart({ config, usage: { current: [] } }).render()
    expect(empty.props).toMatchObject({ title: config.name, children: 'No temperature readings yet' })
  })

  it('skips fetch on mount when entity is not in store (deleted)', () => {
    const fetch = jest.fn()
    const chart = new RawReadingsChart({
      sensor_id: '1',
      config: undefined,
      usage: undefined,
      fetch
    })
    chart.setState = jest.fn()
    chart.componentDidMount()
    expect(fetch).not.toHaveBeenCalled()
    expect(chart.setState).not.toHaveBeenCalled()
  })

  it('starts polling via componentDidUpdate when entity loads after mount', () => {
    jest.useFakeTimers()
    const fetch = jest.fn()
    const chart = new RawReadingsChart({
      sensor_id: '1',
      config: undefined,
      usage: undefined,
      fetch
    })
    chart.setState = jest.fn(update => {
      chart.state = { ...chart.state, ...update }
    })
    chart.componentDidMount()
    expect(fetch).not.toHaveBeenCalled()

    chart.props = { ...chart.props, config }
    chart.componentDidUpdate({ config: undefined })
    expect(fetch).toHaveBeenCalledWith('1')
  })

  it('polls readings on mount and clears the timer on unmount', () => {
    jest.useFakeTimers()
    const fetch = jest.fn()
    const chart = new RawReadingsChart({
      sensor_id: '1',
      config,
      usage: { current: [] },
      fetch
    })
    chart.setState = jest.fn(update => {
      chart.state = { ...chart.state, ...update }
    })

    chart.componentDidMount()
    jest.advanceTimersByTime(15000)
    chart.componentWillUnmount()

    expect(fetch).toHaveBeenCalledWith('1')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
