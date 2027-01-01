import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import AddBar from './add_bar'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('<AddBar />', () => {
  const render = props => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(<AddBar onClick={jest.fn()} id='add_x' testId='x-toggle' form={<form id='x-form' />} {...props} />))
    return { container, root }
  }

  it('puts the add toggle in the page toolbar and hides the form while closed', () => {
    const { container, root } = render({ open: false })
    const toolbar = container.firstChild
    expect(toolbar.className).toBe('reefpi-page-toolbar')
    expect(toolbar.querySelector('#add_x').getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('#x-form')).toBeNull()
    act(() => root.unmount())
  })

  it('swaps the toggle for the form, in a card, while open', () => {
    const { container, root } = render({ open: true })
    expect(container.querySelector('#add_x')).toBeNull()
    expect(container.children).toHaveLength(1)
    const card = container.firstChild
    expect(card.tagName).toBe('SECTION')
    expect(card.classList).toContain('reefpi-section-card')
    expect(card.querySelector('#x-form')).not.toBeNull()
    act(() => root.unmount())
  })

  it('keeps the toolbar for extra content while the form is open', () => {
    const { container, root } = render({ open: true, children: <span id='x-sort' /> })
    const [toolbar, card] = container.children
    expect(toolbar.querySelector('#x-sort')).not.toBeNull()
    expect(toolbar.querySelector('#add_x')).toBeNull()
    expect(card.querySelector('#x-form')).not.toBeNull()
    act(() => root.unmount())
  })

  it('shows the toggle when open has no form to show', () => {
    const { container, root } = render({ open: true, form: null })
    expect(container.querySelector('#add_x')).not.toBeNull()
    act(() => root.unmount())
  })

  it('puts extra toolbar content before the toggle, which ends the toolbar', () => {
    const { container, root } = render({ children: <span id='x-sort' /> })
    const [sort, toggle] = container.firstChild.children
    expect(sort.id).toBe('x-sort')
    expect(toggle.id).toBe('add_x')
    act(() => root.unmount())
  })
})
