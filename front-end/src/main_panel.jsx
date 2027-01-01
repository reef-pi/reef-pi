import React from 'react'
import { BrowserRouter, Routes, useLocation, useNavigate } from 'react-router-dom'
import NotificationAlert from 'notifications/alert'
import { AlertCenterBell } from '../design-system/ui_kits/reef-pi-app/dashboard/AlertCenter'
import { fetchUIData } from 'redux/actions/ui'
import { fetchInfo } from 'redux/actions/info'
import { connect } from 'react-redux'
import Summary from 'summary'
import { DashboardAction } from 'dashboard/main'
import FatalError from './fatal_error'
import ErrorBoundary from './ui_components/error_boundary'
import SignIn from 'sign_in'
import i18n from 'utils/i18n'
import controllerName from 'utils/controllerName'
import {
  currentRouteForPath,
  mainPanelRouteElements,
  navigationRoutes,
  routeNavigationPath
} from './main_panel_routes'
import Sidebar from '../design-system/ui_kits/reef-pi-app/shell/Sidebar'
import BottomNav from '../design-system/ui_kits/reef-pi-app/shell/BottomNav'
import { navIconFor } from '../design-system/ui_kits/reef-pi-app/shell/navIcons'

// Navigation groups (Aquatic Precision #3289): what you look at, what you run, what you set up.
export const ROUTE_GROUPS = {
  dashboard: 'observe',
  journal: 'observe',
  camera: 'observe',
  equipment: 'operate',
  timers: 'operate',
  macro: 'operate',
  lighting: 'operate',
  temperature: 'operate',
  ato: 'operate',
  ph: 'operate',
  doser: 'operate',
  configuration: 'configure'
}

const navGroups = () => [
  { id: 'observe', label: i18n.t('nav:observe') },
  { id: 'operate', label: i18n.t('nav:operate') },
  { id: 'configure', label: i18n.t('nav:configure') }
]

// Converts existing route definitions to the shape Sidebar/BottomNav expect
export function toShellRoutes (caps) {
  return navigationRoutes(caps).map(r => ({
    id: r.key,
    label: r.label,
    href: routeNavigationPath(r) || '/',
    icon: navIconFor(r.key),
    group: ROUTE_GROUPS[r.key]
  }))
}

// Functional wrapper so we can use hooks inside the new shell
function NewShellNav ({ capabilities, status, name }) {
  React.useEffect(() => {
    document.title = name
  }, [name])
  const location = useLocation()
  const navigate = useNavigate()
  const routes = toShellRoutes(capabilities)
  const activeRoute = currentRouteForPath(location.pathname)?.key ?? 'dashboard'
  const groups = navGroups()

  const handleNavigate = route => navigate(route.href)
  const handleSignOut = () => SignIn.logout()

  return (
    <>
      <Sidebar
        routes={routes}
        groups={groups}
        labels={{
          nav: i18n.t('nav:main'),
          expand: i18n.t('nav:expand'),
          collapse: i18n.t('nav:collapse'),
          signOut: i18n.t('nav:sign_out'),
          brand: name
        }}
        activeRoute={activeRoute}
        onNavigate={handleNavigate}
        onSignOut={handleSignOut}
        footer={expanded => status(!expanded, navigate)}
      />
      <BottomNav
        primaryRoutes={routes.slice(0, 4)}
        allRoutes={routes}
        groups={groups}
        labels={{ brand: name, nav: i18n.t('nav:main'), more: i18n.t('nav:more'), signOut: i18n.t('nav:sign_out') }}
        activeRoute={activeRoute}
        onNavigate={handleNavigate}
        onSignOut={handleSignOut}
        footer={() => status(false, navigate)}
      />
    </>
  )
}

// Page title, a one-line description of the route, and page-level actions (alert bell).
function PageHeader () {
  const location = useLocation()
  const route = currentRouteForPath(location.pathname)
  const dashboard = route?.key === 'dashboard'
  const description = route && !dashboard ? i18n.t('page:' + route.key, { defaultValue: '' }) : ''
  return (
    <header className='page-header' data-testid='smoke-page-header'>
      <div className='page-header-text'>
        {/* The dashboard's heading is for assistive tech only: its cells carry
            their own titles (#3459, #3592). */}
        <h1 className={'page-title' + (dashboard ? ' reefpi-visually-hidden' : '')}>{route?.label}</h1>
        {description && <p className='page-description'>{description}</p>}
      </div>
      <div className='page-header-actions'>
        {dashboard && <DashboardAction />}
        {window.FEATURE_FLAGS?.alert_center ? <AlertCenterBell sseEndpoint='/api/alerts' /> : null}
      </div>
    </header>
  )
}

// Clears a caught page error when the route changes, so the menu leads out of a broken page.
function PageErrorBoundary ({ children }) {
  const { pathname } = useLocation()
  return <ErrorBoundary tab={pathname}>{children}</ErrorBoundary>
}

export class RawMainPanel extends React.Component {
  constructor (props) {
    super(props)
    this.renderStatus = this.renderStatus.bind(this)
  }

  componentDidMount () {
    this.props.fetchUIData()
  }

  // Controller status shown in the navigation; compact in the collapsed rail.
  renderStatus (compact, navigate) {
    return (
      <Summary
        onNavigate={navigate}
        fetch={this.props.fetchInfo}
        info={this.props.info}
        errors={this.props.errors}
        devMode={this.props.capabilities.dev_mode}
        compact={compact}
      />
    )
  }

  render () {
    const currentCaps = this.props.capabilities

    return (
      // Routes are eager. Commit the new page and active link with the URL change.
      <BrowserRouter useTransitions={false}>
        <div id='content' data-testid='smoke-shell-root'>
          <a className='reefpi-skip-link' href='#main-content'>{i18n.t('nav:skip_to_content')}</a>
          <NewShellNav name={controllerName(this.props.info)} capabilities={currentCaps} status={this.renderStatus} />
          <main id='main-content' tabIndex={-1} data-testid='smoke-content-panel' className='content-panel'>
            <FatalError />
            {window.FEATURE_FLAGS?.alert_center ? null : <NotificationAlert />}
            <PageHeader />
            <div className='body-panel'>
              <PageErrorBoundary>
                <Routes>
                  {mainPanelRouteElements}
                </Routes>
              </PageErrorBoundary>
            </div>
          </main>
        </div>
      </BrowserRouter>
    )
  }
}

const mapStateToProps = state => {
  return {
    capabilities: state.capabilities,
    errors: state.errors,
    info: state.info
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchUIData: () => dispatch(fetchUIData()),
    fetchInfo: () => dispatch(fetchInfo(dispatch))
  }
}

const MainPanel = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawMainPanel)
export default MainPanel
