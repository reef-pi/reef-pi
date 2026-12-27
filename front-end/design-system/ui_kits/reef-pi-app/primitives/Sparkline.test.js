import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import Sparkline from './Sparkline'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

class ResizeObserverMock {
  observe () {}
  disconnect () {}
}

describe('design-system Sparkline', () => {
  beforeEach(() => {
    global.ResizeObserver = ResizeObserverMock
  })

  it('renders nothing for empty data', () => {
    expect(renderToStaticMarkup(<Sparkline points={[]} />)).toBe('')
    expect(renderToStaticMarkup(<Sparkline />)).toBe('')
  })

  it('renders numeric points with gradient fill and threshold band', () => {
    const html = renderToStaticMarkup(
      <Sparkline points={[1, 4, 2]} fill='gradient' band={[2, 3]} height={40} />
    )

    expect(html).toContain('role="img"')
    expect(html).toContain('<linearGradient')
    expect(html).toContain('<rect')
    expect(html).toContain('<polyline')
    expect(html).toContain('points="0,36 150,4 300,25.333333333333336"')
  })

  it('reports keyboard-selected points through onHover', () => {
    const onHover = jest.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<Sparkline points={[{ t: 10, v: 1 }, { t: 20, v: 3 }, { t: 30, v: 2 }]} hover onHover={onHover} />)
    })

    const svg = container.querySelector('svg')

    act(() => {
      svg.focus()
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })

    expect(onHover).toHaveBeenLastCalledWith({ t: 30, v: 2 })
    expect(container.textContent).toContain('i=30: 2')

    act(() => root.unmount())
    container.remove()
  })

  it('supports hover callbacks and keyboard navigation', () => {
    const onHover = jest.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<Sparkline points={[{ t: 10, v: 1 }, { t: 20, v: 3 }]} hover onHover={onHover} />)
    })

    const svg = container.querySelector('svg')
    svg.getBoundingClientRect = () => ({ left: 0, width: 300 })

    act(() => {
      svg.dispatchEvent(new MouseEvent('pointermove', { clientX: 280, bubbles: true }))
    })
    expect(onHover).toHaveBeenCalledWith({ t: 20, v: 3 })
    expect(container.querySelector('circle')).not.toBeNull()

    act(() => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(container.querySelector('line')).not.toBeNull()

    act(() => root.unmount())
    container.remove()
  })

  it('renders opt-in time and value axes without changing the default chart', () => {
    const start = new Date(2026, 11, 27, 12).getTime()
    const end = new Date(2026, 11, 27, 13).getTime()
    const html = renderToStaticMarkup(
      <Sparkline
        points={[{ t: start + 1800000, v: 78 }, { t: end, v: 79 }]}
        axes
        xDomain={[start, end]}
        range='1h'
        unit='°F'
        ariaLabel='Water temperature history'
        height={180}
      />
    )

    expect(html).toContain('aria-label="Water temperature history"')
    expect(html).toContain('data-axis="x"')
    expect(html).toContain('data-axis="y"')
    expect(html).toContain('°F')
    expect(html).toContain('points="170,')
  })

  it('labels a constant series with only its observed Y value', () => {
    const start = new Date(2026, 11, 27, 12).getTime()
    const html = renderToStaticMarkup(
      <Sparkline
        points={[{ t: start, v: 8.1 }, { t: start + 60000, v: 8.1 }]}
        axes
        xDomain={[start, start + 3600000]}
        range='1h'
        unit='pH'
      />
    )

    expect((html.match(/data-y-tick=/g) || [])).toHaveLength(1)
    expect(html).toContain('8.1 pH')
  })

  it('shows a full local date, time, value, and unit for keyboard and touch inspection', () => {
    const onHover = jest.fn()
    const point = { t: new Date(2026, 11, 27, 15, 30).getTime(), v: 78.25 }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        <Sparkline
          points={[point]}
          axes
          xDomain={[point.t - 3600000, point.t]}
          range='1h'
          unit='°F'
          hover
          onHover={onHover}
        />
      )
    })

    const svg = container.querySelector('svg')
    svg.getBoundingClientRect = () => ({ left: 0, width: 300 })
    act(() => {
      svg.focus()
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(container.textContent).toMatch(/Sun.*Dec.*27.*2026.*3:30.*78.25 °F/)

    act(() => {
      svg.dispatchEvent(new MouseEvent('pointerdown', { clientX: 280, bubbles: true }))
    })
    expect(onHover).toHaveBeenLastCalledWith(point)
    expect(svg.style.touchAction).toBe('pan-y')

    act(() => root.unmount())
    container.remove()
  })
})
