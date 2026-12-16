import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TemperatureSummary } from './main'

it('dates retained history on failure and prefers a newer successful direct read', () => {
  const time = new Date(2026, 11, 15, 18).getTime()
  jest.useFakeTimers().setSystemTime(time)
  try {
    const probe = { id: '1', name: 'Test', enable: true, control: false, period: 5, fahrenheit: true, chart: {} }
    const usage = { current: [{ time: 'Dec-15-12:00, 2026', value: 74.2 }] }
    const render = live => renderToStaticMarkup(
      <TemperatureSummary probe={probe} currentReading={99} live={live} usage={usage} />
    )
    const offline = render({ time, failed: true })
    expect(offline).toContain('Live reading unavailable')
    expect(offline).toContain('Last recorded')
    expect(offline).toContain('Stale')
    expect(offline).toContain('74.2')
    expect(offline).toContain('<time')
    expect(offline).not.toContain('99 °F')
    const fresh = render({ time, value: 79.4 })
    expect(fresh).toContain('79.4')
    expect(fresh).toContain('Direct reading')
    expect(fresh).not.toContain('Stale')
  } finally {
    jest.useRealTimers()
  }
})
