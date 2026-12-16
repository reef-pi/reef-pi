import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TemperatureSummary } from './main'

it('shows monitoring readings without inventing gauge limits or chart bounds', () => {
  const probe = { id: '5', name: 'Sump', fahrenheit: true, control: false, min: 78.5, max: 0, chart: { ymin: 0, ymax: 0 } }
  const html = renderToStaticMarkup(<TemperatureSummary probe={probe} currentReading={68.22} />)
  expect(html).not.toContain('role="meter"')
  expect(html).not.toContain('0–0')
  expect(html).toContain('68.22 °F')
})
