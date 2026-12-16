import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PhSummary } from './main'

it('uses the configured unit and avoids placeholder thresholds on a monitoring input', () => {
  const probe = { name: 'Open BNC', id: '1', control: false, min: 0, max: 0, chart: { unit: 'counts' } }
  const readings = { current: [{ time: 'Jan-01-12:00, 2026', value: -32768 }] }
  const html = renderToStaticMarkup(<PhSummary probe={probe} readings={readings} currentReading={-32768} />)
  expect(html).toContain('-32768 counts')
  expect(html).not.toContain('role="meter"')
})
