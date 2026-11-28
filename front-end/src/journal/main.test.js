import React from 'react'
import { RawJournalMain } from './main'
import Collapsible from '../ui_components/collapsible'
import New from './new'
import Journal from './journal'
import JournalForm from './form'
import { confirm } from 'utils/confirm'
import 'isomorphic-fetch'

jest.mock('utils/confirm', () => ({
  confirm: jest.fn().mockImplementation(() => Promise.resolve(true))
}))

const journals = [
  { id: '1', name: 'pH Log', description: 'daily', unit: 'pH' },
  { id: '2', name: 'Alkalinity', description: 'weekly', unit: 'dKH' }
]

const findAll = (node, predicate, matches = []) => {
  if (!node || typeof node !== 'object') {
    return matches
  }
  if (predicate(node)) {
    matches.push(node)
  }
  React.Children.toArray(node.props?.children).forEach(child => {
    findAll(child, predicate, matches)
  })
  return matches
}

describe('<Main />', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('renders journal panels in name order without mutating props', () => {
    const main = new RawJournalMain({ journals, delete: jest.fn(), update: jest.fn() })
    const originalJournals = journals.map(journal => ({ ...journal }))
    const rendered = main.render()
    const panels = findAll(rendered, node => node.type === Collapsible)

    expect(panels).toHaveLength(2)
    expect(panels.map(panel => panel.props.name)).toEqual(['panel-journal-2', 'panel-journal-1'])
    expect(panels.map(panel => panel.props.item.name)).toEqual(['Alkalinity', 'pH Log'])
    expect(panels.map(panel => panel.props.onDelete)).toEqual([main.handleDelete, main.handleDelete])
    expect(panels.every(panel => panel.props.separateEdit)).toBe(true)
    expect(panels.every(panel => panel.props.overflowActions)).toBe(true)
    expect(panels.map(panel => panel.props.actionsLabel)).toEqual(['Actions for Alkalinity', 'Actions for pH Log'])
    expect(panels.map(panel => panel.props.title.props.children)).toEqual([
      [expect.objectContaining({ props: expect.objectContaining({ children: 'Alkalinity' }) }), expect.objectContaining({ props: expect.objectContaining({ children: 'dKH' }) })],
      [expect.objectContaining({ props: expect.objectContaining({ children: 'pH Log' }) }), expect.objectContaining({ props: expect.objectContaining({ children: 'pH' }) })]
    ])
    expect(React.Children.toArray(panels[0].props.children).map(child => child.type)).toEqual([Journal, JournalForm])
    expect(journals).toEqual(originalJournals)
  })

  it('updates a journal with the row id and editable values', () => {
    const update = jest.fn()
    const main = new RawJournalMain({ journals, delete: jest.fn(), update })
    const panel = findAll(main.render(), node => node.type === Collapsible)[0]
    const form = React.Children.toArray(panel.props.children)[1]

    form.props.onSubmit({ name: 'Alk', description: 'updated', unit: 'ppm' })

    expect(update).toHaveBeenCalledWith('2', { name: 'Alk', description: 'updated', unit: 'ppm' })
  })

  it('renders with empty journal list', () => {
    const main = new RawJournalMain({ journals: [], delete: jest.fn() })
    const rendered = main.render()

    expect(findAll(rendered, node => node.type === Collapsible)).toHaveLength(0)
    expect(findAll(rendered, node => node.type === New)).toHaveLength(0)
  })

  it('opens the new journal form from the empty-state action', () => {
    const main = new RawJournalMain({ journals: [], delete: jest.fn() })
    main.setState = jest.fn(update => {
      main.state = { ...main.state, ...update }
    })

    const emptyState = main.render()
    emptyState.props.action.onClick()
    const rendered = main.render()
    const newJournal = findAll(rendered, node => node.type === New)

    expect(main.state.showNewJournal).toBe(true)
    expect(newJournal).toHaveLength(1)
    expect(newJournal[0].props.initiallyExpanded).toBe(true)
  })

  it('renders New sub-component for adding journals', () => {
    const main = new RawJournalMain({ journals, delete: jest.fn() })
    const rendered = main.render()

    expect(findAll(rendered, node => node.type === New)).toHaveLength(1)
  })

  it('calls delete after confirm resolves', async () => {
    const deleteJournal = jest.fn()
    const main = new RawJournalMain({ journals, delete: deleteJournal })

    await main.handleDelete(journals[0])
    await Promise.resolve()

    expect(confirm).toHaveBeenCalled()
    expect(deleteJournal).toHaveBeenCalledWith(journals[0].id)
  })
})
