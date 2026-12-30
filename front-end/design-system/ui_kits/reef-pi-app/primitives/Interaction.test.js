import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import fs from 'fs'
import path from 'path'
import { Dialog, Menu, Tabs, Tooltip } from './Interaction'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function render (component) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(component))
  return { container, root, cleanup: () => act(() => { root.unmount(); container.remove() }) }
}

describe('design-system interaction primitives', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders Dialog as a labelled modal and closes on Escape and backdrop click', () => {
    const onClose = jest.fn()
    render(<Dialog open title='Delete equipment' onClose={onClose} actions={<button>Confirm</button>}>This action will delete equipment Skimmer.</Dialog>)

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog).toBeTruthy()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()

    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => document.querySelector('.reefpi-dialog-backdrop').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('cycles Dialog focus inside the modal', () => {
    render(<Dialog open title='Focus test'><button>First</button><button>Second</button></Dialog>)
    const dialog = document.querySelector('[role="dialog"]')
    const buttons = document.querySelectorAll('button')

    buttons[1].focus()
    act(() => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })))
    expect(document.activeElement).toBe(buttons[0])
  })

  it('opens Menu, moves with arrow keys, closes on outside click, and runs item actions', () => {
    const select = jest.fn()
    render(<Menu buttonLabel='More' items={[{ label: 'Edit', onSelect: select }, { label: 'Delete' }]} />)

    act(() => document.querySelector('button').click())
    expect(document.querySelector('[role="menu"]')).toBeTruthy()

    const items = document.querySelectorAll('[role="menuitem"]')
    items[0].focus()
    act(() => document.querySelector('[role="menu"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })))
    expect(document.activeElement).toBe(items[1])

    act(() => items[0].click())
    expect(select).toHaveBeenCalled()
    expect(document.querySelector('[role="menu"]')).toBeNull()

    act(() => document.querySelector('button').click())
    expect(document.querySelector('[role="menu"]')).toBeTruthy()
    act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('closes Menu after an item is selected and returns focus to the trigger', () => {
    const select = jest.fn()
    render(<Menu buttonLabel='More' items={[{ label: 'Edit', onSelect: select }]} />)
    const trigger = document.querySelector('button')

    act(() => trigger.click())
    act(() => document.querySelector('[role="menuitem"]').click())

    expect(select).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('returns focus to the trigger before running a selected item action', () => {
    let focusDuringSelect
    render(<Menu buttonLabel='More' items={[{ label: 'Delete', onSelect: () => { focusDuringSelect = document.activeElement } }]} />)
    const trigger = document.querySelector('.reefpi-menu > button')

    act(() => trigger.click())
    act(() => document.querySelector('[role="menuitem"]').click())

    expect(focusDuringSelect).toBe(trigger)
  })

  it('leaves focus in a dialog that the selected item opened (#3314)', () => {
    const open = () => {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      dialog.innerHTML = '<button id="confirm">Ok</button>'
      document.body.appendChild(dialog)
      dialog.querySelector('#confirm').focus()
    }
    render(<Menu buttonLabel='More' items={[{ label: 'Delete', onSelect: open }]} />)
    const trigger = document.querySelector('button')

    act(() => trigger.click())
    act(() => document.querySelector('[role="menuitem"]').click())

    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('confirm'))
  })

  it('gives an icon-only Menu trigger an explicit accessible name', () => {
    render(
      <Menu
        buttonAriaLabel='Equipment actions'
        buttonLabel={<span aria-hidden='true'>...</span>}
        items={[{ label: 'Edit' }]}
      />
    )

    expect(document.querySelector('button').getAttribute('aria-label')).toBe('Equipment actions')
  })

  it('closes Menu on Escape and returns focus to the trigger', () => {
    render(<Menu buttonLabel='More' items={[{ label: 'Edit' }]} />)
    const trigger = document.querySelector('button')

    act(() => trigger.click())
    const menu = document.querySelector('[role="menu"]')
    expect(document.activeElement).toBe(menu.querySelector('[role="menuitem"]'))
    act(() => menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes Menu when a custom child menu item is chosen', () => {
    const choose = jest.fn()
    render(<Menu buttonLabel='Select'><button role='menuitem' onClick={choose}>J1</button></Menu>)

    act(() => document.querySelector('button').click())
    act(() => document.querySelector('[role="menuitem"]').click())

    expect(choose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('keeps the Menu panel inside the viewport by anchoring it to the trigger edge that has room', () => {
    const original = Element.prototype.getBoundingClientRect
    // The panel (anchored to the right of a trigger near the left edge) would start off-screen.
    Element.prototype.getBoundingClientRect = function () {
      return this.getAttribute('role') === 'menu'
        ? { left: this.style.left === '0px' ? 8 : -120, right: 200, top: 0, bottom: 0, width: 192, height: 0, x: 0, y: 0 }
        : original.call(this)
    }
    try {
      render(<Menu buttonLabel='Select'><button role='menuitem'>J1</button></Menu>)
      act(() => document.querySelector('button').click())

      const panel = document.querySelector('[role="menu"]')
      expect(panel.style.left).toBe('0px')
      expect(panel.style.right).toBe('auto')
    } finally {
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('leaves the Menu panel right-aligned when it fits', () => {
    render(<Menu buttonLabel='More' items={[{ label: 'Edit' }]} />)
    act(() => document.querySelector('button').click())

    expect(document.querySelector('[role="menu"]').style.right).toBe('0px')
  })

  it('renders the Menu panel outside a container that clips its overflow', () => {
    render(
      <div className='clipping-row' style={{ overflow: 'hidden', height: '44px' }}>
        <Menu buttonLabel='More' items={[{ label: 'Edit' }, { label: 'Delete' }]} />
      </div>
    )
    act(() => document.querySelector('.reefpi-menu > button').click())

    const panel = document.querySelector('[role="menu"]')
    expect(document.querySelector('.clipping-row').contains(panel)).toBe(false)
    expect(panel.parentElement).toBe(document.body)
    expect(panel.style.position).toBe('fixed')
    // A menu that fits does not clip its overflow, which would cut the items' focus ring.
    expect(panel.style.overflowY).toBe('')
    expect(panel.style.padding).toBe('var(--reefpi-space-xxs)')
    expect([...panel.querySelectorAll('[role="menuitem"]')].map(item => item.textContent)).toEqual(['Edit', 'Delete'])
  })

  it('places the Menu panel under its trigger, right-aligned', () => {
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      return this.getAttribute('aria-haspopup') === 'menu'
        ? { left: 900, right: 944, top: 200, bottom: 244, width: 44, height: 44, x: 900, y: 200 }
        : original.call(this)
    }
    const clientWidth = jest.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000)
    try {
      render(<Menu buttonLabel='More' items={[{ label: 'Edit' }]} />)
      act(() => document.querySelector('button').click())

      const panel = document.querySelector('[role="menu"]')
      expect(panel.style.right).toBe('56px')
      expect(panel.style.top).toBe('calc(244px + var(--reefpi-space-xxs))')
      expect(panel.style.bottom).toBe('auto')
    } finally {
      clientWidth.mockRestore()
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('opens the Menu panel above a trigger near the bottom of the viewport', () => {
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      if (this.getAttribute('aria-haspopup') === 'menu') {
        return { left: 900, right: 944, top: 700, bottom: 744, width: 44, height: 44, x: 900, y: 700 }
      }
      if (this.getAttribute('role') === 'menu') {
        const up = this.style.bottom !== 'auto'
        return { left: 752, right: 944, top: up ? 604 : 748, bottom: up ? 696 : 768, width: 192, height: up ? 92 : 20, x: 752, y: 748 }
      }
      return original.call(this)
    }
    const scrollHeight = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(92)
    const innerHeight = window.innerHeight
    window.innerHeight = 768
    try {
      render(<Menu buttonLabel='More' items={[{ label: 'Edit' }, { label: 'Delete' }]} />)
      act(() => document.querySelector('button').click())

      const panel = document.querySelector('[role="menu"]')
      expect(panel.style.top).toBe('auto')
      expect(panel.style.bottom).toBe('calc(68px + var(--reefpi-space-xxs))')
      // It fits above, so it does not clip: the items' focus ring is drawn outside them.
      expect(panel.style.maxHeight).toBe('')
      expect(panel.style.overflowY).toBe('')
    } finally {
      window.innerHeight = innerHeight
      scrollHeight.mockRestore()
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('caps a long Menu panel to the room below its trigger and lets it scroll', () => {
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      return this.getAttribute('aria-haspopup') === 'menu'
        ? { left: 900, right: 944, top: 100, bottom: 144, width: 44, height: 44, x: 900, y: 100 }
        : original.call(this)
    }
    const scrollHeight = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    const innerHeight = window.innerHeight
    window.innerHeight = 720
    try {
      const items = Array.from({ length: 14 }, (_, i) => ({ label: 'Item ' + i }))
      render(<Menu buttonLabel='Type' items={items} />)
      act(() => document.querySelector('button').click())

      const panel = document.querySelector('[role="menu"]')
      expect(panel.style.top).toBe('calc(144px + var(--reefpi-space-xxs))')
      expect(panel.style.maxHeight).toBe('calc(576px - 2 * var(--reefpi-space-xxs))')
      expect(panel.style.overflowY).toBe('auto')
      // Room inside the scrolling box for the items' 2px + 2px focus ring.
      expect(panel.style.padding).toBe('var(--reefpi-space-xs)')
    } finally {
      window.innerHeight = innerHeight
      scrollHeight.mockRestore()
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('keeps Menu open while Tab moves between items and closes it when Tab leaves the panel', () => {
    render(<Menu buttonLabel='More' items={[{ label: 'Edit' }, { label: 'Delete' }]} />)
    const trigger = document.querySelector('.reefpi-menu > button')
    act(() => trigger.click())
    const [edit, remove] = document.querySelectorAll('[role="menuitem"]')
    expect(document.activeElement).toBe(edit)

    act(() => { edit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    expect(document.querySelector('[role="menu"]')).toBeTruthy()

    act(() => remove.focus())
    act(() => { remove.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })) })
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    act(() => trigger.click())
    const first = document.querySelector('[role="menuitem"]')
    act(() => { first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })) })
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('shows Tooltip on focus and hover with described-by wiring', () => {
    render(<Tooltip text='Retry command'><button>Retry</button></Tooltip>)
    const button = document.querySelector('button')

    act(() => button.focus())
    const tooltip = document.querySelector('[role="tooltip"]')
    expect(tooltip.textContent).toBe('Retry command')
    expect(button.getAttribute('aria-describedby')).toBe(tooltip.id)

    act(() => button.blur())
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('renders keyboardable Tabs and calls onChange when stepping tabs', () => {
    const onChange = jest.fn()
    const { container } = render(<Tabs onChange={onChange} tabs={[
      { id: 'settings', label: 'Settings', panel: 'Settings panel' },
      { id: 'connectors', label: 'Connectors', panel: 'Connectors panel' }
    ]} />)

    const tablist = container.querySelector('[role="tablist"]')
    expect(container.querySelector('[role="tabpanel"]').textContent).toBe('Settings panel')

    act(() => tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    expect(onChange).toHaveBeenCalledWith('connectors')
    expect(container.querySelector('[role="tabpanel"]').textContent).toBe('Connectors panel')
  })

  it('documents the preview story without Bootstrap JS or jQuery hooks', () => {
    const story = fs.readFileSync(path.join(process.cwd(), 'front-end/design-system/preview/primitives/interactions.html'), 'utf8')

    expect(story).toContain('role="dialog"')
    expect(story).toContain('role="menu"')
    expect(story).toContain('role="tooltip"')
    expect(story).toContain('role="tablist"')
    expect(story).not.toContain('data-toggle')
    expect(story).not.toContain('jquery')
    expect(story).not.toContain('bootstrap')
  })
})
