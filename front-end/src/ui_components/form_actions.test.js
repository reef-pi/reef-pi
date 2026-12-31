import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import FormActions from './form_actions'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('<FormActions />', () => {
  const render = props => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => root.render(<FormActions submitTestId='x-save' cancelTestId='x-cancel' {...props} />))
    return { footer: container.firstChild, root }
  }

  it('is a footer row with a filled Save that submits the form', () => {
    const { footer, root } = render()
    expect(footer.className).toBe('reefpi-form-footer')
    const save = footer.querySelector('[data-testid="x-save"]')
    expect(save.getAttribute('type')).toBe('submit')
    expect(save.className).toContain('reefpi-button--primary')
    expect(save.textContent).toBe('save')
    expect(footer.querySelector('[data-testid="x-cancel"]')).toBeNull()
    act(() => root.unmount())
  })

  it('puts Cancel before Save when the form has one', () => {
    const onCancel = jest.fn()
    const { footer, root } = render({ onCancel })
    const [cancel, save] = footer.querySelectorAll('button')
    expect(cancel.dataset.testid).toBe('x-cancel')
    expect(save.dataset.testid).toBe('x-save')
    act(() => cancel.click())
    expect(onCancel).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
  })

  it('calls onSubmit from a plain button when the form is not a <form>', () => {
    const onSubmit = jest.fn()
    const { footer, root } = render({ onSubmit })
    const save = footer.querySelector('[data-testid="x-save"]')
    expect(save.getAttribute('type')).toBe('button')
    act(() => save.click())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
  })

  it('keeps extra actions at the start of the row', () => {
    const { footer, root } = render({ children: <button type='button' id='x-delete' /> })
    expect(footer.firstChild.className).toBe('reefpi-form-footer__start')
    expect(footer.firstChild.querySelector('#x-delete')).not.toBeNull()
    act(() => root.unmount())
  })
})
