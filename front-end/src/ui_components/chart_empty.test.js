import React from 'react'
import { render, screen } from '@testing-library/react'
import ChartEmpty from './chart_empty'
import { RawGenericLightChart } from 'lighting/charts/generic'
import { RawDoserChart } from 'doser/chart'
import { RawJournalChart } from 'journal/chart'
import { RawControlChart as RawPhControlChart } from 'ph/control_chart'

describe('<ChartEmpty /> (#3593)', () => {
  it('shows the title and "No data yet" as a status, unless given its own line', () => {
    const { unmount } = render(<ChartEmpty title='Kessil A360' />)
    expect(screen.getByText('Kessil A360').className).toBe('h6')
    expect(screen.getByRole('status').textContent).toBe('No data yet')
    unmount()
    render(<ChartEmpty title='Water'>No temperature history yet</ChartEmpty>)
    expect(screen.getByRole('status').textContent).toBe('No temperature history yet')
  })

  it.each([
    ['light', () => new RawGenericLightChart({ light: { name: 'Kessil A360', channels: {} }, usage: { current: [] } }), 'Kessil A360'],
    ['doser', () => new RawDoserChart({ config: { name: 'Kalk' }, usage: { historical: [] } }), 'Kalk - doser_usage'],
    ['journal', () => new RawJournalChart({ config: { name: 'Nitrate' }, readings: { historical: [] } }), 'Nitrate'],
    ['pH usage', () => new RawPhControlChart({ config: { name: 'Tank pH', chart: {} }, readings: { historical: [] } }), 'Tank pH']
  ])('a %s chart with no data renders the empty state instead of axes', (_, chart, title) => {
    const view = chart().render()
    expect(view.type).toBe(ChartEmpty)
    expect(view.props.title).toBe(title)
  })

  it('draws light channels on a fixed 0–100 % axis', () => {
    const view = new RawGenericLightChart({
      light: { name: 'Kessil A360', channels: { 0: { name: 'Blue', color: 'blue' } } },
      usage: { current: [{ time: 'Dec-31-19:33, 2026', channels: { Blue: 0 } }] }
    }).render()
    const yAxis = view.props.children[1].props.children.props.children[0]
    expect(yAxis.props).toMatchObject({ domain: [0, 100], unit: '%' })
  })
})
