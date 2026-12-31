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

  it('shows the form in a card right after the toolbar while open', () => {
    const { container, root } = render({ open: true })
    const card = container.children[1]
    expect(card.tagName).toBe('SECTION')
    expect(card.classList).toContain('reefpi-section-card')
    expect(card.querySelector('#x-form')).not.toBeNull()
    act(() => root.unmount())
  })

  it('keeps extra toolbar content beside the toggle', () => {
    const { container, root } = render({ children: <span id='x-sort' /> })
    expect(container.firstChild.querySelector('#x-sort')).not.toBeNull()
    act(() => root.unmount())
  })
})
