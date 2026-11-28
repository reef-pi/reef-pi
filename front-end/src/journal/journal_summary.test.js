import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { RawJournalSummary } from './journal_summary'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

jest.mock('i18next', () => ({
  t: (key, options = {}) => {
    if (key === 'journal:recent_entry') return `Entry ${options.number}`
    return options.defaultValue || key
  }
}))

const journal = { id: '1', name: 'Alkalinity', description: 'Weekly check', unit: 'dKH' }

const renderSummary = (readings, journalValue = journal) => {
  const container = document.createElement('div')
  const root = createRoot(container)
  act(() => {
    root.render(<RawJournalSummary journal={journalValue} readings={readings} />)
  })
  return {
    container,
    unmount: () => act(() => root.unmount())
  }
}

describe('<JournalSummary />', () => {
  it('orders the latest three entries without mutating usage', () => {
    const historical = [
      { timestamp: 'Jan-01-09:00, 2024', value: 8.0, comment: 'first' },
      { timestamp: 'Jan-01-12:00, 2024', value: 8.3, comment: 'latest' },
      { timestamp: 'Jan-01-10:00, 2024', value: 8.1, comment: 'second' },
      { timestamp: 'Jan-01-11:00, 2024', value: 8.2, comment: 'third' }
    ]
    const original = historical.map(entry => ({ ...entry }))
    const { container, unmount } = renderSummary({ historical })
    const sections = container.querySelectorAll('.reefpi-controller-summary__section')

    expect(sections).toHaveLength(2)
    expect(sections[0].textContent).toContain('Details')
    expect(sections[0].textContent).toContain('dKH')
    expect(sections[0].textContent).toContain('Weekly check')
    expect(Array.from(sections[1].querySelectorAll('dt')).map(node => node.textContent)).toEqual(['Entry 1', 'Entry 2', 'Entry 3'])
    expect(Array.from(sections[1].querySelectorAll('dd')).map(node => node.textContent)).toEqual([
      'Jan-01-12:00, 2024 · 8.3 dKH · latest',
      'Jan-01-11:00, 2024 · 8.2 dKH · third',
      'Jan-01-10:00, 2024 · 8.1 dKH · second'
    ])
    expect(historical).toEqual(original)
    unmount()

    const tied = [
      { timestamp: 'not-a-date', value: 1, comment: 'invalid first' },
      { timestamp: 'Jan-01-10:00, 2024', value: 2, comment: 'equal first' },
      { timestamp: 'Jan-01-10:00, 2024', value: 3, comment: 'equal second' },
      { timestamp: 'also-invalid', value: 4, comment: 'invalid second' }
    ]
    const tiedRender = renderSummary({ historical: tied })
    expect(Array.from(tiedRender.container.querySelectorAll('.reefpi-controller-summary__section:nth-child(2) dd')).map(node => node.textContent)).toEqual([
      'Jan-01-10:00, 2024 · 2 dKH · equal first',
      'Jan-01-10:00, 2024 · 3 dKH · equal second',
      'not-a-date · 1 dKH · invalid first'
    ])
    tiedRender.unmount()
  })

  it('preserves zero values and omits blank comments', () => {
    const { container, unmount } = renderSummary({
      historical: [
        { timestamp: 'Jan-01-12:00, 2024', value: 0, comment: '' },
        { timestamp: 'Jan-01-11:00, 2024', value: 1, comment: '   ' }
      ]
    })
    const values = Array.from(container.querySelectorAll('.reefpi-controller-summary__section:nth-child(2) dd')).map(node => node.textContent)

    expect(values).toEqual([
      'Jan-01-12:00, 2024 · 0 dKH',
      'Jan-01-11:00, 2024 · 1 dKH'
    ])
    unmount()
  })

  it.each([
    undefined,
    null,
    {},
    { historical: null },
    { historical: 'invalid' }
  ])('handles missing or malformed usage %#', readings => {
    const { container, unmount } = renderSummary(readings, { ...journal, description: '', unit: '' })

    expect(container.textContent).toContain('Not configured')
    expect(container.textContent).toContain('No recent entries')
    unmount()
  })
})
