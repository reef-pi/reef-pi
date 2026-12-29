import React, { useLayoutEffect, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import PropTypes from 'prop-types'

const surfaceStyle = {
  background: 'var(--reefpi-color-surface-elevated)',
  border: '1px solid var(--reefpi-color-border)',
  borderRadius: 'var(--reefpi-radius-md)',
  color: 'var(--reefpi-color-text)',
  fontFamily: 'var(--reefpi-font-app)'
}

const actionButtonStyle = {
  alignItems: 'center',
  background: 'var(--reefpi-color-surface-elevated)',
  border: '1px solid var(--reefpi-color-border)',
  borderRadius: 'var(--reefpi-radius-sm)',
  color: 'var(--reefpi-color-text)',
  cursor: 'pointer',
  display: 'inline-flex',
  fontFamily: 'var(--reefpi-font-app)',
  fontSize: '0.9375rem',
  fontWeight: 600,
  gap: 'var(--reefpi-space-xs)',
  justifyContent: 'center',
  minHeight: 'var(--reefpi-tap-target-min)',
  minWidth: 'var(--reefpi-tap-target-min)',
  padding: '0 var(--reefpi-space-md)'
}

function focusableElements (node) {
  if (!node) return []
  return Array.from(node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter(el => !el.disabled && !el.getAttribute('aria-hidden'))
}

export function Dialog ({
  actions,
  children,
  initialFocusRef,
  labelledBy,
  onClose,
  open = false,
  title
}) {
  const generatedId = useId()
  const titleId = labelledBy || 'reefpi-dialog-' + generatedId.replace(/:/g, '')
  const panelRef = useRef(null)
  const previousFocusRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current = document.activeElement
    const focusables = focusableElements(panelRef.current)
    ;(initialFocusRef?.current || focusables[0] || panelRef.current)?.focus()

    return () => {
      previousFocusRef.current?.focus?.()
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null

  const handleKeyDown = event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose?.()
      return
    }

    if (event.key !== 'Tab') return
    const focusables = focusableElements(panelRef.current)
    if (!focusables.length) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className='reefpi-dialog-backdrop'
      role='presentation'
      style={{
        alignItems: 'center',
        background: 'rgba(31, 42, 31, 0.36)',
        display: 'flex',
        inset: 0,
        justifyContent: 'center',
        padding: 'var(--reefpi-space-md)',
        position: 'fixed',
        zIndex: 1000
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <section
        aria-labelledby={titleId}
        aria-modal='true'
        className='reefpi-dialog'
        onKeyDown={handleKeyDown}
        ref={panelRef}
        role='dialog'
        tabIndex='-1'
        style={Object.assign({}, surfaceStyle, {
          display: 'grid',
          gap: 'var(--reefpi-space-md)',
          maxHeight: 'calc(100vh - 2rem)',
          maxWidth: '32rem',
          overflow: 'auto',
          padding: 'var(--reefpi-space-lg)',
          width: '100%'
        })}
      >
        {title && <h2 id={titleId} style={{ fontSize: '1.25rem', margin: 0 }}>{title}</h2>}
        <div>{children}</div>
        {actions && <div style={{ display: 'flex', gap: 'var(--reefpi-space-sm)', justifyContent: 'flex-end' }}>{actions}</div>}
      </section>
    </div>,
    document.body
  )
}

function MenuItemButton ({ item, onClose }) {
  const handleSelect = event => {
    onClose?.()
    item.onSelect?.(event)
  }

  return (
    <button
      onClick={handleSelect}
      role='menuitem'
      style={Object.assign({}, actionButtonStyle, {
        borderColor: 'transparent',
        justifyContent: 'flex-start',
        width: '100%'
      })}
      type='button'
    >
      {item.label}
    </button>
  )
}

// Fixed-position offsets that place the menu panel against its trigger's rect (viewport coordinates).
function menuPanelPosition (anchor, alignLeft, openUp, scrolls) {
  const a = anchor || { top: 0, bottom: 0, left: 0, right: 0 }
  const viewportWidth = typeof document === 'undefined' ? 0 : document.documentElement.clientWidth
  const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight
  return {
    left: alignLeft ? a.left + 'px' : 'auto',
    right: alignLeft ? 'auto' : Math.max(0, viewportWidth - a.right) + 'px',
    top: openUp ? 'auto' : 'calc(' + a.bottom + 'px + var(--reefpi-space-xxs))',
    bottom: openUp ? 'calc(' + Math.max(0, viewportHeight - a.top) + 'px + var(--reefpi-space-xxs))' : 'auto',
    // A fixed panel cannot be scrolled into view with the page, so one too tall for the room left scrolls
    // inside it. Only then does it clip its overflow: it would otherwise cut the items' focus ring, which
    // is drawn outside them. Its wider padding keeps that ring inside the scrolling box.
    ...(scrolls
      ? {
          maxHeight: 'calc(' + Math.max(0, openUp ? a.top : viewportHeight - a.bottom) + 'px - 2 * var(--reefpi-space-xxs))',
          overflowY: 'auto',
          padding: 'var(--reefpi-space-xs)'
        }
      : { padding: 'var(--reefpi-space-xxs)' })
  }
}

export function Menu ({
  buttonAriaLabel,
  buttonId,
  buttonLabel,
  children,
  items = []
}) {
  const [open, setOpen] = useState(false)
  const [alignLeft, setAlignLeft] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const [scrolls, setScrolls] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)

  // The panel is rendered in document.body with fixed positioning, so a list row or card that clips its
  // overflow cannot cut it off. It follows its trigger while the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!open) {
      setAnchor(null)
      return undefined
    }
    const measure = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (rect) setAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open])

  // The panel is right-aligned to its trigger and opens below it. A trigger near the left edge (a phone,
  // a form field) would push it off-screen, so then it is anchored to the trigger's left edge instead.
  // A trigger near the bottom of the viewport opens the panel above it when there is room there.
  useLayoutEffect(() => {
    if (!open || !menuRef.current) {
      setAlignLeft(false)
      setOpenUp(false)
      setScrolls(false)
      return
    }
    // Until the trigger is measured the panel is not placed yet: checking its edges now would misread it.
    if (!anchor) return
    const rect = menuRef.current.getBoundingClientRect()
    if (!alignLeft && rect.left < 0) setAlignLeft(true)
    // A scrolling panel is capped to the room left, so measure the content to see whether it fits.
    const needed = Math.max(rect.height, menuRef.current.scrollHeight)
    const roomBelow = window.innerHeight - anchor.bottom
    if (!openUp && needed > roomBelow && anchor.top > roomBelow) {
      setOpenUp(true)
      return
    }
    // Leave the gap between trigger and panel and a margin at the viewport edge.
    const room = (openUp ? anchor.top : roomBelow) - 8
    if (!scrolls && needed > room) setScrolls(true)
  }, [open, alignLeft, openUp, scrolls, anchor])

  useEffect(() => {
    if (!open) return undefined
    const handleMouseDown = event => {
      if (!menuRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [open])

  useEffect(() => {
    if (open) focusableElements(menuRef.current)[0]?.focus()
  }, [open])

  const handleClose = () => {
    // An item may have moved focus on purpose (e.g. it opened a dialog): leave it there.
    const active = document.activeElement
    const focusMoved = active && active !== document.body && !menuRef.current?.contains(active) && active !== buttonRef.current
    setOpen(false)
    if (!focusMoved) buttonRef.current?.focus()
  }

  const focusItem = index => {
    const buttons = focusableElements(menuRef.current)
    buttons[index]?.focus()
  }

  const handleMenuKeyDown = event => {
    const buttons = focusableElements(menuRef.current)
    const current = buttons.indexOf(document.activeElement)
    if (event.key === 'Escape') {
      handleClose()
    } else if (event.key === 'Tab') {
      // Tab moves between the items. The panel sits at the end of document.body, so leaving it past either
      // end would jump to the end of the page: close it and put focus back on the trigger, and the browser
      // carries on from there.
      const leaving = event.shiftKey ? current === 0 : current === buttons.length - 1
      if (leaving) handleClose()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusItem((current + 1 + buttons.length) % buttons.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusItem((current - 1 + buttons.length) % buttons.length)
    }
  }

  return (
    <div className='reefpi-menu' style={{ display: 'inline-flex', position: 'relative' }}>
      <button
        aria-label={buttonAriaLabel}
        aria-expanded={open}
        aria-haspopup='menu'
        id={buttonId}
        onClick={() => setOpen(value => !value)}
        ref={buttonRef}
        style={actionButtonStyle}
        type='button'
      >
        {buttonLabel}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          className='reefpi-menu-panel'
          onClick={event => { if (event.target.closest?.('[role="menuitem"]')) handleClose() }}
          onKeyDown={handleMenuKeyDown}
          ref={menuRef}
          role='menu'
          style={Object.assign({}, surfaceStyle, menuPanelPosition(anchor, alignLeft, openUp, scrolls), {
            display: 'grid',
            minWidth: '12rem',
            position: 'fixed',
            maxWidth: 'calc(100vw - 2 * var(--reefpi-space-sm))',
            zIndex: 1000
          })}
        >
          {children || items.map(item => <MenuItemButton item={item} key={item.label} onClose={handleClose} />)}
        </div>,
        document.body
      )}
    </div>
  )
}

export function Tooltip ({ children, id, text }) {
  const generatedId = useId()
  const tooltipId = id || 'reefpi-tooltip-' + generatedId.replace(/:/g, '')
  const [open, setOpen] = useState(false)

  return (
    <span className='reefpi-tooltip' style={{ display: 'inline-flex', position: 'relative' }}>
      {React.isValidElement(children)
        ? React.cloneElement(children, {
          'aria-describedby': tooltipId,
          onBlur: event => { children.props.onBlur?.(event); setOpen(false) },
          onFocus: event => { children.props.onFocus?.(event); setOpen(true) },
          onMouseEnter: event => { children.props.onMouseEnter?.(event); setOpen(true) },
          onMouseLeave: event => { children.props.onMouseLeave?.(event); setOpen(false) }
        })
        : children}
      {open && (
        <span
          id={tooltipId}
          role='tooltip'
          style={Object.assign({}, surfaceStyle, {
            bottom: 'calc(100% + var(--reefpi-space-xxs))',
            fontSize: '0.75rem',
            maxWidth: '16rem',
            padding: 'var(--reefpi-space-xs)',
            position: 'absolute',
            right: 0,
            zIndex: 30
          })}
        >
          {text}
        </span>
      )}
    </span>
  )
}

export function Tabs ({ tabs = [], value, onChange }) {
  const [internalValue, setInternalValue] = useState(value || tabs[0]?.id)
  const activeValue = value || internalValue
  const activeIndex = Math.max(0, tabs.findIndex(tab => tab.id === activeValue))
  const activeTab = tabs[activeIndex]
  const tabRefs = useRef([])

  const select = next => {
    if (value === undefined) setInternalValue(next)
    onChange?.(next)
  }

  const handleKeyDown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    let nextIndex = activeIndex
    if (event.key === 'ArrowLeft') nextIndex = (activeIndex - 1 + tabs.length) % tabs.length
    if (event.key === 'ArrowRight') nextIndex = (activeIndex + 1) % tabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = tabs.length - 1
    select(tabs[nextIndex].id)
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <div className='reefpi-tabs'>
      <div aria-label='Tabs' onKeyDown={handleKeyDown} role='tablist' style={{ display: 'flex', gap: 'var(--reefpi-space-xs)', overflowX: 'auto' }}>
        {tabs.map((tab, index) => {
          const selected = tab.id === activeValue
          return (
            <button
              aria-controls={'panel-' + tab.id}
              aria-selected={selected}
              id={'tab-' + tab.id}
              key={tab.id}
              onClick={() => select(tab.id)}
              ref={node => { tabRefs.current[index] = node }}
              role='tab'
              style={Object.assign({}, actionButtonStyle, selected
                ? {
                    background: 'var(--reefpi-color-brand)',
                    border: '1px solid var(--reefpi-color-brand)',
                    color: 'var(--reefpi-color-on-brand)'
                  }
                : null)}
              tabIndex={selected ? 0 : -1}
              type='button'
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      {activeTab && (
        <section
          aria-labelledby={'tab-' + activeTab.id}
          id={'panel-' + activeTab.id}
          role='tabpanel'
          style={Object.assign({}, surfaceStyle, { marginTop: 'var(--reefpi-space-sm)', padding: 'var(--reefpi-space-md)' })}
        >
          {activeTab.panel}
        </section>
      )}
    </div>
  )
}

Dialog.propTypes = {
  actions: PropTypes.node,
  children: PropTypes.node,
  initialFocusRef: PropTypes.shape({ current: PropTypes.any }),
  labelledBy: PropTypes.string,
  onClose: PropTypes.func,
  open: PropTypes.bool,
  title: PropTypes.node
}

MenuItemButton.propTypes = {
  item: PropTypes.shape({
    label: PropTypes.node.isRequired,
    onSelect: PropTypes.func
  }).isRequired
}

Menu.propTypes = {
  buttonAriaLabel: PropTypes.string,
  buttonId: PropTypes.string,
  buttonLabel: PropTypes.node.isRequired,
  children: PropTypes.node,
  items: PropTypes.arrayOf(PropTypes.shape({
    label: PropTypes.node.isRequired,
    onSelect: PropTypes.func
  }))
}

Tooltip.propTypes = {
  children: PropTypes.node,
  id: PropTypes.string,
  text: PropTypes.node.isRequired
}

Tabs.propTypes = {
  tabs: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired,
    panel: PropTypes.node
  })),
  value: PropTypes.string,
  onChange: PropTypes.func
}
