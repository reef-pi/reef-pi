import React from 'react'
import { Route, Routes, NavLink, useLocation } from 'react-router-dom'
import Admin from './admin'
import Settings from './settings'
import Telemetry from 'telemetry/main'
import Auth from 'auth'
import About from './about'
import Connectors from 'connectors/main'
import Drivers from 'drivers/main'
import Errors from './errors'
import i18n from 'utils/i18n'

const configRoutes = [
  { key: 'nomatch', index: true, path: '*', element: <Settings />, label: i18n.t('configuration:tab:settings') },
  { key: 'connectors', path: 'connectors', element: <Connectors />, label: i18n.t('configuration:tab:connectors') },
  { key: 'telemetry', path: 'telemetry', element: <Telemetry />, label: i18n.t('configuration:tab:telemetry') },
  { key: 'authentication', path: 'authentication', element: <Auth />, label: i18n.t('configuration:tab:authentication') },
  { key: 'drivers', path: 'drivers', element: <Drivers />, label: i18n.t('configuration:tab:drivers') },
  { key: 'errors', path: 'errors', element: <Errors />, label: i18n.t('configuration:tab:errors') },
  { key: 'admin', path: 'admin', element: <Admin />, label: i18n.t('configuration:tab:admin') },
  { key: 'about', path: 'about', element: <About />, label: i18n.t('configuration:tab:about') }
]

const configRouteElements = configRoutes.map(route => (
  <Route key={route.key} index={route.index} path={route.path} element={route.element} />
))

// Which edges of the tab strip have more tabs past them, so the CSS fades
// that edge (#3621): at 390 px the tabs are twice as wide as the strip.
export function markOverflow (tabs) {
  const end = tabs.scrollWidth - tabs.clientWidth
  const left = Math.abs(tabs.scrollLeft)
  tabs.toggleAttribute('data-more-start', left > 1)
  tabs.toggleAttribute('data-more-end', end - left > 1)
}

function SettingsTabs ({ children }) {
  const strip = React.useRef(null)
  const { pathname } = useLocation()
  React.useLayoutEffect(() => {
    const tabs = strip.current
    const reveal = () => {
      const current = tabs.querySelector('[aria-current="page"]')
      if (!current) return markOverflow(tabs)
      const bounds = tabs.getBoundingClientRect()
      const tab = current.getBoundingClientRect()
      if (tab.left < bounds.left || tab.right > bounds.right) {
        tabs.scrollLeft += tab.left - bounds.left - (bounds.width - tab.width) / 2
      }
      markOverflow(tabs)
    }
    const onScroll = () => markOverflow(tabs)
    tabs.addEventListener('scroll', onScroll, { passive: true })
    // Back navigation may restore a previous horizontal offset after commit.
    const frame = window.requestAnimationFrame(reveal)
    const observer = new window.ResizeObserver(reveal)
    observer.observe(tabs)
    // A rapid rotation can reset scrolling without changing the final observed width.
    window.addEventListener('resize', reveal)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', reveal)
      tabs.removeEventListener('scroll', onScroll)
    }
  }, [pathname])
  return <ul ref={strip} className='conf-nav nav nav-tabs'>{children}</ul>
}

class Configuration extends React.Component {
  render () {
    const panels = configRoutes.map(route => {
      const to = route.path === '*' ? '/configuration' : `/configuration/${route.path}`.replace(/\/+/g, '/')
      return (
        <li key={'conf-tabs' + route.key}>
          <NavLink id={'config-' + route.key} className='nav-link' to={to} end={route.path === '*'}>
            {route.label}
          </NavLink>
        </li>
      )
    })

    return (
      <>
        <div className='row' key='panels'>
          <SettingsTabs>{panels}</SettingsTabs>
        </div>

        <div className='row' key='body'>
          <Routes>
            {configRouteElements}
          </Routes>
        </div>
      </>
    )
  }
}

export { Configuration as default, configRoutes }
