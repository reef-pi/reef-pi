import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import DetailChart from './DetailChart'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

class ResizeObserverMock {
  observe () {}
  disconnect () {}
}

describe('detail time-series chart', () => {
  const now = new Date(2026, 11, 27, 15, 30).getTime()

  beforeEach(() => {
    global.ResizeObserver = ResizeObserverMock
  })

  it('shows the selected extent, axes, unit, and accessible chart name', () => {
    const html = renderToStaticMarkup(
      <DetailChart
        points={[{ t: now - 1800000, v: 78.25 }]}
        unit='°F'
        label='Water temperature'
        scope='temp-1'
        now={now}
      />
    )

    expect(html).toContain('Showing last 1 day')
    expect(html).toContain('aria-label="Water temperature history, last 1d"')
    expect(html).toContain('data-axis="x"')
    expect(html).toContain('data-axis="y"')
    expect(html).toContain('78.25 °F')
  })

  it.each([
    ['1h', 'Showing last 1 hour'],
    ['6h', 'Showing last 6 hours'],
    ['1d', 'Showing last 1 day'],
    ['7d', 'Showing last 7 days'],
    ['30d', 'Showing last 30 days']
  ])('updates the visible extent when %s is selected', (range, expected) => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(<DetailChart points={[{ t: now, v: 8.1 }]} unit='pH' label='Tank pH' scope={`range-${range}`} now={now} />)
    })

    act(() => container.querySelector(`input[value="${range}"]`).click())
    expect(container.querySelector('output').textContent).toContain(expected)

    act(() => root.unmount())
    container.remove()
  })

  it('keeps controls and extent visible for an empty window, then reveals older retained data', () => {
    const oldPoint = { t: now - (10 * 86400000), v: 7.95 }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <DetailChart
          points={[oldPoint, { t: NaN, v: 8 }, { t: now, v: null }]}
          unit='pH'
          label='Tank pH'
          scope='empty'
          emptyMessage='No pH readings in this time range.'
          now={now}
        />
      )
    })

    expect(container.querySelector('svg')).toBeNull()
    expect(container.textContent).toContain('No pH readings in this time range.')
    expect(container.querySelectorAll('input')).toHaveLength(5)

    act(() => container.querySelector('input[value="30d"]').click())
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).not.toContain('No pH readings in this time range.')

    act(() => root.unmount())
    container.remove()
  })
})
