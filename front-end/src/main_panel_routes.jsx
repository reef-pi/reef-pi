import React, { lazy, Suspense } from 'react'
import { Link, Route } from 'react-router-dom'
import { useSelector } from 'react-redux'
import Dashboard from 'dashboard/main'
import i18n from 'utils/i18n'
import EmptyState from '../design-system/ui_kits/reef-pi-app/shell/EmptyState'

// The dashboard is the landing page, so it ships in the main bundle. Every
// other page, with its charts and forms, loads when it is first opened.
const Ato = lazy(() => import('ato/main'))
const Camera = lazy(() => import('camera/main'))
const Equipment = lazy(() => import('equipment/main'))
const Lighting = lazy(() => import('lighting/main'))
const Configuration = lazy(() => import('configuration/main'))
const Temperature = lazy(() => import('temperature/main'))
const Timers = lazy(() => import('timers/main'))
const Doser = lazy(() => import('doser/main'))
const Ph = lazy(() => import('ph/main'))
const Macro = lazy(() => import('macro/main'))
const Journal = lazy(() => import('journal/main'))

// A page whose capability is turned off isn't in the navigation, but its URL
// still opened it, and every request it made failed with 503 (#3609). Say it
// is off instead, without mounting the page. Until capabilities load, or for
// a page without one, the page opens as before.
// Configuration has no gate: the notice links to it.
export function CapabilityGate ({ capability, label, children }) {
  const enabled = useSelector(state => capability ? state.capabilities?.[capability] : true)
  if (enabled === undefined || enabled) return children
  return (
    <EmptyState
      testId='capability-off'
      title={i18n.t('capability_off_title', { name: label, defaultValue: '{{name}} is turned off' })}
      body={(
        <>
          {i18n.t('capability_off_body', { defaultValue: 'Turn it on in' })}{' '}
          <Link to='/configuration' style={{ color: 'var(--reefpi-color-brand)', fontWeight: 500 }}>{i18n.t('capability_off_link', { defaultValue: 'Configuration › Settings › Capabilities' })}</Link>.
        </>
      )}
    />
  )
}

const page = (Page, capability, label) => (
  <CapabilityGate capability={capability} label={label}>
    <Suspense fallback={<div className='route-loading' role='status' aria-busy='true' />}>
      <Page />
    </Suspense>
  </CapabilityGate>
)

export const mainPanelRoutes = [
  { key: 'dashboard', index: true, path: '', element: <Dashboard />, label: i18n.t('capabilities:dashboard') },
  { key: 'equipment', path: '/equipment', element: page(Equipment, 'equipment', i18n.t('capabilities:equipment')), label: i18n.t('capabilities:equipment') },
  { key: 'timers', path: '/timers', element: page(Timers, 'timers', i18n.t('capabilities:timers')), label: i18n.t('capabilities:timers') },
  { key: 'lighting', path: '/lighting', element: page(Lighting, 'lighting', i18n.t('capabilities:lights')), label: i18n.t('capabilities:lights') },
  { key: 'temperature', path: '/temperature', element: page(Temperature, 'temperature', i18n.t('capabilities:temperature')), label: i18n.t('capabilities:temperature') },
  { key: 'ato', path: '/ato', element: page(Ato, 'ato', i18n.t('capabilities:ato')), label: i18n.t('capabilities:ato') },
  { key: 'ph', path: '/ph', element: page(Ph, 'ph', i18n.t('nav:ph', { defaultValue: 'pH & probes' })), label: i18n.t('nav:ph', { defaultValue: 'pH & probes' }) },
  { key: 'doser', path: '/doser', element: page(Doser, 'doser', i18n.t('capabilities:dosing_pumps')), label: i18n.t('capabilities:dosing_pumps') },
  { key: 'macro', path: '/macro', element: page(Macro, 'macro', i18n.t('capabilities:macros')), label: i18n.t('capabilities:macros') },
  { key: 'camera', path: '/camera', element: page(Camera, 'camera', i18n.t('capabilities:camera')), label: i18n.t('capabilities:camera') },
  { key: 'journal', path: '/journal', element: page(Journal, 'journal', i18n.t('capabilities:journal')), label: i18n.t('capabilities:journal') },
  { key: 'configuration', path: '/configuration/*', element: page(Configuration), label: i18n.t('capabilities:configuration') }
]

export const mainPanelRouteElements = mainPanelRoutes.map(route => (
  <Route key={route.key} index={route.index} path={route.path} element={route.element} />
))

export const routeNavigationPath = route => (route.path || '').replace(/\/\*$/, '')

export const routeEnabled = (route, capabilities) => (
  capabilities[route.key] !== undefined && capabilities[route.key]
)

export const navigationRoutes = capabilities => (
  mainPanelRoutes.filter(route => routeEnabled(route, capabilities))
)

export const routeMatchesLocation = (route, pathname) => {
  if (route.index) {
    return pathname === '/'
  }
  const basePath = route.path.replace('/*', '')
  return pathname === basePath || pathname.startsWith(basePath + '/')
}

export const currentRouteForPath = pathname => (
  mainPanelRoutes.find(route => routeMatchesLocation(route, pathname))
)
