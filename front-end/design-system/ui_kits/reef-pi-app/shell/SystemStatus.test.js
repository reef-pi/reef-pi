import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import SystemStatus from './SystemStatus'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('design-system SystemStatus', () => {
  let container
  let root

  const render = props => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(<SystemStatus errorCount={2} {...props} />))
    return container.querySelector('a.reefpi-status-errors')
  }

  afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
  })

  it('opens the error log inside the app when onNavigate is given', () => {
    const onNavigate = jest.fn()
    const link = render({ onNavigate })
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })

    act(() => link.dispatchEvent(click))

    expect(onNavigate).toHaveBeenCalledWith('/configuration/errors')
    expect(click.defaultPrevented).toBe(true)
  })

  it('does the same from the collapsed rail', () => {
    const onNavigate = jest.fn()
    const link = render({ onNavigate, compact: true })

    act(() => link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })))

    expect(onNavigate).toHaveBeenCalledWith('/configuration/errors')
  })

  it('leaves a modified click to the browser', () => {
    const onNavigate = jest.fn()
    const link = render({ onNavigate })
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true })

    act(() => link.dispatchEvent(click))

    expect(onNavigate).not.toHaveBeenCalled()
    expect(click.defaultPrevented).toBe(false)
  })

  it('keeps a plain link without onNavigate', () => {
    const link = render({})
    expect(link.getAttribute('href')).toBe('/configuration/errors')
  })
})
