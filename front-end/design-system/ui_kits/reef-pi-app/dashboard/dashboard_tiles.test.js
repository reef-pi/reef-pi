import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import AtoTile from './AtoTile'
import EquipmentStrip from './EquipmentStrip'
import MetricTile from './MetricTile'
import PhTile from './PhTile'
import TemperatureTile from './TemperatureTile'
import { useTimeSeries } from '../hooks/useTimeSeries'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

jest.mock('../hooks/useTimeSeries', () => ({
  useTimeSeries: jest.fn()
}))

class ResizeObserverMock {
  observe () {}
  disconnect () {}
}

describe('design-system dashboard tiles', () => {
  beforeEach(() => {
    global.ResizeObserver = ResizeObserverMock
    jest.useFakeTimers()
    jest.setSystemTime?.(new Date('2026-05-14T12:00:00Z'))
    useTimeSeries.mockReturnValue({
      points: [
        { t: 1, v: 77.1 },
        { t: 2, v: 78.3 },
        { t: 3, v: 79.4 },
        { t: 4, v: 80.2 },
        { t: 5, v: 81.5 }
      ],
      loading: false,
      error: null,
      refetch: jest.fn()
    })
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  it('renders MetricTile values, trend, children, sparkline, and alert footer', () => {
    const onAlertClick = jest.fn()
    const html = renderToStaticMarkup(
      <MetricTile
        metric='ph.display'
        label='pH'
        unit='pH'
        band={[8.1, 8.4]}
        globalRange='7d'
        formatValue={v => v.toFixed(1)}
        trendPrecision={1}
        alert={{ severity: 'critical', message: 'Probe offline', at: Date.now() - 90_000 }}
        onAlertClick={onAlertClick}
      >
        {({ value }) => <span>{value > 80 ? 'high' : 'ok'}</span>}
      </MetricTile>
    )

    expect(useTimeSeries).toHaveBeenCalledWith({ metric: 'ph.display', range: '7d', maxPoints: 80 })
    expect(html).toContain('pH')
    expect(html).toContain('81.5')
    expect(html).toContain('▲')
    expect(html).toContain('high')
    expect(html).toContain('Probe offline')
    expect(html).toContain('1m')
  })

  it('inherits global range until a local compact range is selected', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <MetricTile
          metric='ph.display'
          label='pH'
          globalRange='7d'
        />
      )
    })

    expect(useTimeSeries).toHaveBeenLastCalledWith({ metric: 'ph.display', range: '7d', maxPoints: 80 })

    const hourRange = container.querySelector('input[value="1h"]')
    act(() => hourRange.click())

    expect(useTimeSeries).toHaveBeenLastCalledWith({ metric: 'ph.display', range: '1h', maxPoints: 80 })
    expect(container.querySelector('.reefpi-range-selector')).not.toBeNull()

    act(() => root.unmount())
    container.remove()
  })

  it('renders MetricTile loading, error, and empty states', () => {
    useTimeSeries.mockReturnValueOnce({ points: [], loading: true, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<MetricTile metric='m1' label='Metric' />)).toContain('reefpi-shimmer')

    useTimeSeries.mockReturnValueOnce({ points: [], loading: false, error: 'nope', refetch: jest.fn() })
    expect(renderToStaticMarkup(<MetricTile metric='m2' label='Metric' />)).toContain('Retry')

    useTimeSeries.mockReturnValueOnce({ points: [], loading: false, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<MetricTile metric='m3' label='Metric' />)).toContain('No Metric data yet')
  })

  it('distinguishes current, loading, stale, and failed updates when a reading exists', () => {
    const now = Date.now()
    const states = [
      { state: 'current', value: { points: [{ t: now - 10_000, v: 8.2 }], loading: false, error: null } },
      { state: 'loading', value: { points: [{ t: now - 10_000, v: 8.2 }], loading: true, error: null } },
      { state: 'stale', value: { points: [{ t: now - 121_000, v: 8.2 }], loading: false, error: null } },
      { state: 'error', value: { points: [{ t: now - 10_000, v: 8.2 }], loading: false, error: 'HTTP 500' } }
    ]

    states.forEach(({ state, value }) => {
      useTimeSeries.mockReturnValueOnce({ ...value, refetch: jest.fn() })
      const html = renderToStaticMarkup(<MetricTile metric={`metric-${state}`} label='Metric' period={60} />)
      expect(html).toContain(`data-state="${state}"`)
      expect(html).toContain('Last reading')
    })
  })

  it.each([
    [30_000, 'current'],
    [30_001, 'stale']
  ])('marks a %i ms old pH reading as %s with a 15-second period', (age, state) => {
    useTimeSeries.mockReturnValueOnce({
      points: [{ t: Date.now() - age, v: 8.2 }],
      loading: false,
      error: null,
      refetch: jest.fn()
    })

    const html = renderToStaticMarkup(<PhTile period={15} />)
    expect(html).toContain(`data-state="${state}"`)
  })

  it('shows configured units and thresholds with tabular numerals', () => {
    useTimeSeries.mockReturnValueOnce({
      points: [{ t: Date.now() - 1000, v: 25.4 }],
      loading: false,
      error: null,
      refetch: jest.fn()
    })
    const html = renderToStaticMarkup(
      <MetricTile metric='configured' label='Configured' unit='°C' band={[24, 27]} />
    )
    expect(html).toContain('Target 24–27 °C')
    expect(html).toContain('font-variant-numeric:tabular-nums')
  })

  it('does not invent units or thresholds when configuration omits them', () => {
    useTimeSeries.mockReturnValue({
      points: [{ t: Date.now() - 1000, v: 8.2 }],
      loading: false,
      error: null,
      refetch: jest.fn()
    })
    const phHtml = renderToStaticMarkup(<PhTile globalRange='1d' />)
    const temperatureHtml = renderToStaticMarkup(<TemperatureTile metric='unconfigured-temp' />)

    expect(phHtml).not.toContain('Target ')
    expect(phHtml).not.toContain('safe range')
    expect(temperatureHtml).not.toContain('Target ')
    expect(temperatureHtml).not.toContain('reefpi-threshold-gauge')
  })

  it('renders ATO and pH tile status text from MetricTile children', () => {
    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 15 }], loading: false, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<AtoTile globalRange='1d' targetLevel={50} />)).toContain('low')

    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 8.2 }], loading: false, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<PhTile globalRange='1d' band={[8.1, 8.4]} />)).toContain('within safe range')

    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 7.9 }], loading: false, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<PhTile globalRange='1d' band={[8.1, 8.4]} />)).toContain('outside safe range')
  })

  it('renders pH and ATO secondary tiles with shared chrome and configured bands', () => {
    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 8.2 }], loading: false, error: null, refetch: jest.fn() })
    const phHtml = renderToStaticMarkup(<PhTile globalRange='1d' band={[8.1, 8.4]} />)
    expect(phHtml).toContain('reefpi-metric-tile col-md-4')
    expect(phHtml).toContain('reefpi-range-selector')
    expect(phHtml).toContain('linearGradient')
    expect(phHtml).toContain('var(--reefpi-color-band-safe)')

    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 50 }, { t: 2, v: 52 }], loading: false, error: null, refetch: jest.fn() })
    const atoWithTargetHtml = renderToStaticMarkup(<AtoTile globalRange='1d' targetLevel={50} />)
    expect(atoWithTargetHtml).toContain('reefpi-metric-tile col-md-4')
    expect(atoWithTargetHtml).toContain('reefpi-range-selector')
    expect(atoWithTargetHtml).toContain('var(--reefpi-color-band-safe)')

    useTimeSeries.mockReturnValueOnce({ points: [{ t: 1, v: 50 }, { t: 2, v: 52 }], loading: false, error: null, refetch: jest.fn() })
    const atoWithoutTargetHtml = renderToStaticMarkup(<AtoTile globalRange='1d' />)
    expect(atoWithoutTargetHtml).not.toContain('var(--reefpi-color-band-safe)')
  })

  it('renders EquipmentStrip empty, sorted, toggle, retry, and keyboard flows', () => {
    expect(renderToStaticMarkup(<EquipmentStrip items={[]} />)).toContain('No equipment configured')

    const onToggle = jest.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const scrollIntoView = jest.fn()
    HTMLElement.prototype.scrollIntoView = scrollIntoView

    act(() => {
      root.render(
        <EquipmentStrip
          onToggle={onToggle}
          items={[
            { id: 'old', name: 'Old Pump', state: 'off', lastToggledAt: 10 },
            { id: 'new', name: 'New Heater', state: 'on', lastToggledAt: 20, onSince: Date.now() - 65_000 },
            { id: 'bad', name: 'Bad Light', state: 'error', lastToggledAt: 5, errorMessage: 'failed' }
          ]}
        />
      )
    })

    const items = Array.from(container.querySelectorAll('[data-equip-item]'))
    expect(items.map(item => item.querySelector('a').textContent)).toEqual(['New Heater', 'Old Pump', 'Bad Light'])
    expect(items[0].querySelector('a').getAttribute('href')).toBe('/equipment?edit=new')
    expect(items[0].querySelector('a').style.minHeight).toBe('var(--reefpi-tap-target-min)')
    expect(items[0].querySelector('a').style.minWidth).toBe('var(--reefpi-tap-target-min)')
    expect(items[0].querySelector('[role="switch"]')).not.toBeNull()
    expect(items[0].textContent).toContain('on 1m')
    expect(items[2].textContent).toContain('failed')

    expect(renderToStaticMarkup(
      <EquipmentStrip
        onToggle={onToggle}
        items={[{ id: 'strip', name: 'Strip Pump', state: 'off', lastToggledAt: 10 }]}
      />
    )).toContain('height:96px')
    expect(renderToStaticMarkup(
      <EquipmentStrip
        onToggle={onToggle}
        items={[{ id: 'strip', name: 'Strip Pump', state: 'off', lastToggledAt: 10 }]}
      />
    )).toContain('scroll-snap-type:x mandatory')

    act(() => items[0].querySelector('button').click())
    expect(onToggle).toHaveBeenCalledWith('new', 'off')

    act(() => items[2].querySelector('button').click())
    expect(onToggle).toHaveBeenCalledWith('bad', 'on')

    items[0].focus()
    act(() => {
      container.querySelector('[role="list"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(scrollIntoView).toHaveBeenCalled()

    act(() => {
      items[1].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(onToggle).toHaveBeenCalledWith('old', 'on')

    act(() => {
      items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onToggle).toHaveBeenCalledWith('new', 'off')

    act(() => root.unmount())
    container.remove()
  })

  it('renders TemperatureTile loading, error, and data states', () => {
    useTimeSeries.mockReturnValueOnce({ points: [], loading: true, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<TemperatureTile metric='temp' unit='F' />)).toContain('reefpi-shimmer')

    useTimeSeries.mockReturnValueOnce({ points: [], loading: false, error: 'offline', refetch: jest.fn() })
    expect(renderToStaticMarkup(<TemperatureTile metric='temp' unit='F' />)).toContain('offline')

    useTimeSeries.mockReturnValueOnce({
      points: Array.from({ length: 24 }, (_, i) => ({ t: i, v: 76 + i / 10 })),
      loading: false,
      error: null,
      refetch: jest.fn()
    })
    const html = renderToStaticMarkup(<TemperatureTile metric='temp' unit='F' />)
    expect(useTimeSeries).toHaveBeenLastCalledWith({ metric: 'temp', range: '1d', maxPoints: 120 })
    expect(html).toContain('Temperature')
    expect(html).toContain('78.3')
    expect(html).toContain('vs 1h ago')
    expect(html).toContain('col-md-8')
    expect(html).toContain('min-height: 320px')
    expect(html).toContain('@media (max-width: 480px)')
    expect(html).toContain('min-height: 260px')
  })

  it('renders configured temperature units, targets, alerts, and stale age', () => {
    useTimeSeries.mockReturnValueOnce({
      points: [{ t: Date.now() - 61_000, v: 25.4 }],
      loading: false,
      error: null,
      refetch: jest.fn()
    })
    const html = renderToStaticMarkup(
      <TemperatureTile metric='temp-configured' unit='°C' safe={[24, 27]} warn={[22, 29]} critical={[20, 32]} period={30} />
    )
    expect(html).toContain('Target 24–27 °C')
    expect(html).toContain('Alert 22–29 °C')
    expect(html).toContain('data-state="stale"')
    expect(html).toContain('Last reading 1m ago')
  })

it('labels the TemperatureTile gauge with the controller name, not a hard-coded tank', () => {
  useTimeSeries.mockReturnValue({
    points: Array.from({ length: 24 }, (_, i) => ({ t: i, v: 76 + i / 10 })),
    loading: false,
    error: null,
    refetch: jest.fn()
  })
  const html = renderToStaticMarkup(<TemperatureTile metric='temp' unit='F' label='AdafruitTempSensor' />)
  expect(html).toContain('AdafruitTempSensor')
  expect(html).not.toContain('Display Tank')
})

  it('renders TemperatureTile empty state and updates readout while scrubbing history', () => {
    useTimeSeries.mockReturnValueOnce({ points: [], loading: false, error: null, refetch: jest.fn() })
    expect(renderToStaticMarkup(<TemperatureTile metric='temp' unit='F' />)).toContain('No temperature data yet')

    useTimeSeries.mockReturnValueOnce({
      points: [{ t: 1, v: 77.1 }, { t: 2, v: 81.5 }],
      loading: false,
      error: null,
      refetch: jest.fn()
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<TemperatureTile metric='temp' unit='F' />)
    })

    expect(container.textContent).toContain('81.5')
    const svg = container.querySelector('svg[aria-label="Sparkline chart"]')
    svg.getBoundingClientRect = () => ({ left: 0, width: 300 })

    act(() => {
      svg.dispatchEvent(new MouseEvent('pointermove', { clientX: 0, bubbles: true }))
    })

    expect(container.textContent).toContain('77.1')
    expect(container.textContent).toContain('scrubbing history')

    act(() => root.unmount())
    container.remove()
  })

  it('renders TemperatureTile alert footer and handles alert clicks', () => {
    const onAlertClick = jest.fn()
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(
        <TemperatureTile
          metric='temp'
          alert={{ severity: 'info', message: 'Sensor drift detected', at: Date.now() - 3 * 3600 * 1000 }}
          onAlertClick={onAlertClick}
        />
      )
    })

    expect(container.textContent).toContain('Sensor drift detected')
    expect(container.textContent).toContain('3h')
    const alertButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent.includes('Sensor drift detected'))

    act(() => alertButton.click())
    expect(onAlertClick).toHaveBeenCalled()

    act(() => root.unmount())
  })
})
