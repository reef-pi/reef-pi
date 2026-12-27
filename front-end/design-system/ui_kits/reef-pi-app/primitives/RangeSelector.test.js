import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'fs'
import path from 'path'
import RangeSelector from './RangeSelector'
import ToggleSwitch from './ToggleSwitch'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('design-system RangeSelector and ToggleSwitch', () => {
  beforeEach(() => {
    localStorage.clear()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('initializes RangeSelector from storage and persists changes', () => {
    localStorage.setItem('reefpi.range.temp', '6h')
    const onChange = jest.fn()
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(<RangeSelector scope='temp' options={['1h', '6h', '1d']} onChange={onChange} compact />)
    })

    expect(container.querySelector('input[value="6h"]').checked).toBe(true)

    act(() => {
      container.querySelector('input[value="1d"]').click()
      jest.advanceTimersByTime(250)
    })

    expect(onChange).toHaveBeenCalledWith('1d')
    expect(localStorage.getItem('reefpi.range.temp')).toBe('1d')

    act(() => root.unmount())
  })

  it('keeps RangeSelector in sync with a controlled value', () => {
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(<RangeSelector value='1h' options={['1h', '6h']} scope='controlled' />)
    })
    expect(container.querySelector('input[value="1h"]').checked).toBe(true)

    act(() => {
      root.render(<RangeSelector value='6h' options={['1h', '6h']} scope='controlled' />)
    })
    expect(container.querySelector('input[value="6h"]').checked).toBe(true)

    act(() => root.unmount())
  })

  it('draws a visible focus indicator around the keyboard-focused range', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<RangeSelector value='1h' options={['1h', '6h']} scope='focus' />)
    })

    const input = container.querySelector('input[value="6h"]')
    act(() => input.focus())
    expect(input.closest('label').style.outline).toContain('var(--reefpi-color-focus)')

    act(() => root.unmount())
    container.remove()
  })


  it('renders RangeSelector as a radio fieldset and keeps the unit in compact labels', () => {
    const html = renderToStaticMarkup(<RangeSelector value='1h' options={['1h', '6h']} compact />)

    expect(html).toContain('<fieldset')
    expect(html).toContain('type="radio"')
    expect(html).toContain('name="reefpi-range-global"')
    expect(html).toContain('>1h</label>')
    expect(html).toContain('>6h</label>')
    expect(html).not.toContain('>1H</label>')
  })

  it('documents the preview story as radio inputs instead of button-only controls', () => {
    const story = fs.readFileSync(path.join(process.cwd(), 'front-end/design-system/preview/primitives/range-selector.html'), 'utf8')

    expect(story).toContain("input.setAttribute('type', 'radio')")
    expect(story).toContain('role="radiogroup"')
    expect(story).not.toContain("btn.type = 'button'")
  })

  it('renders ToggleSwitch states and invokes the correct callbacks', () => {
    const request = jest.fn()
    const retry = jest.fn()
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(<ToggleSwitch state='on' onRequestChange={request} />)
    })
    expect(container.querySelector('button').style.minHeight).toBe('var(--reefpi-tap-target-min)')
    expect(container.querySelector('button').style.minWidth).toBe('var(--reefpi-tap-target-min)')
    act(() => container.querySelector('button').click())
    expect(request).toHaveBeenCalledWith('off')

    act(() => {
      root.render(<ToggleSwitch state='off' onRequestChange={request} />)
    })
    act(() => container.querySelector('button').click())
    expect(request).toHaveBeenCalledWith('on')

    act(() => {
      root.render(<ToggleSwitch state='pending' onRequestChange={request} />)
    })
    expect(container.querySelector('button').disabled).toBe(true)

    act(() => {
      root.render(<ToggleSwitch state='error' onRetry={retry} errorMessage='Failed' />)
    })
    act(() => container.querySelector('button').click())
    expect(retry).toHaveBeenCalled()
    expect(container.textContent).toContain('Failed')

    act(() => root.unmount())
  })

  it('renders ToggleSwitch server markup for pending and error visuals', () => {
    expect(renderToStaticMarkup(<ToggleSwitch state='pending' />)).toContain('reefpi-spin')
    expect(renderToStaticMarkup(<ToggleSwitch state='error' errorMessage='Retry me' />)).toContain('Retry me')
  })
})
