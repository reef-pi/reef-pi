import React, { useEffect, useRef } from 'react'
import { useFormikContext } from 'formik'

// After a submit that fails validation, move focus to the first invalid field and scroll it
// into view (#3544). Forms mark invalid fields in different ways (aria-invalid from the Form
// primitives, the legacy .is-invalid class, or not at all), so the Formik error paths matched
// against input names are the fallback.

const CANDIDATES = 'input, select, textarea, [aria-invalid="true"], .is-invalid'
const CONTROLS = 'input, select, textarea'

// { name: 'x', config: { jack: 'y' }, steps: [{ type: 'z' }] } -> ['name', 'config.jack', 'steps.0.type']
export function errorPaths (errors, prefix = '') {
  if (!errors || typeof errors !== 'object') return prefix ? [prefix] : []
  return Object.keys(errors).flatMap(key => {
    const value = errors[key]
    if (value === undefined || value === null || value === '') return []
    const path = prefix ? prefix + '.' + key : key
    return typeof value === 'object' ? errorPaths(value, path) : [path]
  })
}

function usable (element) {
  return !element.disabled && element.type !== 'hidden' && !element.closest('[hidden]')
}

function controlFor (element) {
  if (element.matches(CONTROLS)) return usable(element) ? element : null
  return Array.from(element.querySelectorAll(CONTROLS)).find(usable) || null
}

export function focusFirstInvalid (form, errors) {
  if (!form) return null
  const paths = new Set(errorPaths(errors))
  if (paths.size === 0) return null

  let target = null
  for (const element of form.querySelectorAll(CANDIDATES)) {
    const invalid = element.getAttribute('aria-invalid') === 'true' ||
      element.classList.contains('is-invalid') ||
      paths.has(element.getAttribute('name'))
    target = invalid ? controlFor(element) : null
    if (target) break
  }
  return revealAndFocus(target)
}

// Focus a control and scroll it to the middle of the screen, clear of sticky bars.
export function revealAndFocus (target) {
  if (!target) return null
  target.focus({ preventScroll: true })
  if (typeof target.scrollIntoView === 'function') {
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }
  return target
}

// Render inside the <form> of a Formik form.
export default function FocusFirstError () {
  const { submitCount = 0, isSubmitting = false, errors } = useFormikContext() || {}
  const ref = useRef(null)
  const handled = useRef(submitCount)

  useEffect(() => {
    if (isSubmitting || submitCount === handled.current) return
    handled.current = submitCount
    if (ref.current) focusFirstInvalid(ref.current.closest('form'), errors)
  }, [submitCount, isSubmitting])

  return <span hidden ref={ref} />
}
