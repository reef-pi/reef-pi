import React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import Journal from './journal'
import { useDispatch } from 'react-redux'
import { fetchJournalUsage, recordJournal } from 'redux/actions/journal'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

jest.mock('i18next', () => ({
  t: key => key
}))

jest.mock('react-redux', () => ({
  useDispatch: jest.fn()
}))

jest.mock('redux/actions/journal', () => ({
  fetchJournalUsage: jest.fn(id => ({ type: 'FETCH_JOURNAL_USAGE', id })),
  recordJournal: jest.fn((id, payload) => ({ type: 'RECORD_JOURNAL', id, payload }))
}))

jest.mock('./journal_summary', () => {
  const React = require('react')
  return function MockJournalSummary (props) {
    return React.createElement('div', { 'data-testid': 'journal-summary', 'data-journal-id': props.journal.id })
  }
})

jest.mock('./entry_form', () => {
  const React = require('react')
  return function MockEntryForm (props) {
    return React.createElement(
      'div',
      null,
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'entry-form-cancel',
          onClick: props.onCancel
        },
        'cancel'
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'entry-form-submit',
          onClick: () => props.onSubmit({ value: '8.2', comment: 'daily check' })
        },
        'entry-form'
      )
    )
  }
})

jest.mock('./chart', () => {
  const React = require('react')
  return function MockChart (props) {
    return React.createElement('div', { 'data-testid': 'journal-chart', 'data-journal-id': props.journal_id })
  }
})

const config = { id: '1', name: 'pH Log', description: 'daily', unit: 'pH' }

describe('<Journal />', () => {
  const dispatch = jest.fn()

  beforeEach(() => {
    dispatch.mockClear()
    jest.clearAllMocks()
    useDispatch.mockReturnValue(dispatch)
  })

  const renderJournal = (extraProps = {}) => {
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(<Journal config={config} readOnly={false} expanded={false} {...extraProps} />)
    })

    return {
      container,
      unmount: () => act(() => root.unmount())
    }
  }

  it('renders the summary, chart, and add entry button', () => {
    const { container, unmount } = renderJournal()

    expect(container.querySelector('[data-testid="journal-summary"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="journal-chart"]')).not.toBeNull()
    expect(container.querySelector('#add_entry')).not.toBeNull()

    unmount()
  })

  it('renders the entry form after clicking Add Entry', () => {
    const { container, unmount } = renderJournal()
    const addEntryButton = container.querySelector('#add_entry')

    act(() => {
      addEntryButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(container.querySelector('#add_entry')).toBeNull()
    expect(container.querySelector('[data-testid="entry-form-submit"]')).not.toBeNull()

    unmount()
  })

  it('closes the entry form from its Cancel and brings Add Entry back', () => {
    const { container, unmount } = renderJournal()

    act(() => {
      container.querySelector('#add_entry').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    act(() => {
      container.querySelector('[data-testid="entry-form-cancel"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(container.querySelector('[data-testid="entry-form-submit"]')).toBeNull()
    expect(container.querySelector('#add_entry')).not.toBeNull()
    unmount()
  })

  it('dispatches record and usage refresh when the entry form submits', () => {
    const { container, unmount } = renderJournal()

    act(() => {
      container.querySelector('#add_entry').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    act(() => {
      container.querySelector('[data-testid="entry-form-submit"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(recordJournal).toHaveBeenCalledWith('1', { value: '8.2', comment: 'daily check' })
    expect(fetchJournalUsage).toHaveBeenCalledWith('1')
    expect(dispatch).toHaveBeenNthCalledWith(1, {
      type: 'RECORD_JOURNAL',
      id: '1',
      payload: { value: '8.2', comment: 'daily check' }
    })
    expect(dispatch).toHaveBeenNthCalledWith(2, { type: 'FETCH_JOURNAL_USAGE', id: '1' })
    expect(container.querySelector('#add_entry').textContent).toBe('journal:add_entry')

    unmount()
  })
})
