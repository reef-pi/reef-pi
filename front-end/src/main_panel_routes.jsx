import React, { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'
import Dashboard from 'dashboard/main'
import i18n from 'utils/i18n'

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
const Instances = lazy(() => import('instances/main'))
const Journal = lazy(() => import('journal/main'))

const page = Page => (
  <Suspense fallback={<div className='route-loading' role='status' aria-busy='true' />}>
    <Page />
  </Suspense>
)

export const mainPanelRoutes = [
  { key: 'dashboard', index: true, path: '', element: <Dashboard />, label: i18n.t('capabilities:dashboard') },
  { key: 'equipment', path: '/equipment', element: page(Equipment), label: i18n.t('capabilities:equipment') },
  { key: 'timers', path: '/timers', element: page(Timers), label: i18n.t('capabilities:timers') },
  { key: 'lighting', path: '/lighting', element: page(Lighting), label: i18n.t('capabilities:lights') },
  { key: 'temperature', path: '/temperature', element: page(Temperature), label: i18n.t('capabilities:temperature') },
  { key: 'ato', path: '/ato', element: page(Ato), label: i18n.t('capabilities:ato') },
  { key: 'ph', path: '/ph', element: page(Ph), label: i18n.t('capabilities:ph') },
  { key: 'doser', path: '/doser', element: page(Doser), label: i18n.t('capabilities:dosing_pumps') },
  { key: 'macro', path: '/macro', element: page(Macro), label: i18n.t('capabilities:macros') },
  { key: 'camera', path: '/camera', element: page(Camera), label: i18n.t('capabilities:camera') },
  { key: 'manager', path: '/manager', element: page(Instances), label: i18n.t('capabilities:manager') },
  { key: 'journal', path: '/journal', element: page(Journal), label: i18n.t('capabilities:journal') },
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
