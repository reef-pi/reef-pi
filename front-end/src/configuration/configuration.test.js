import React, { act } from 'react'
import fs from 'fs'
import path from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import { render, fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider } from 'react-redux'
import configureMockStore from 'redux-mock-store'
import { RawAdmin } from './admin'
import Capabilities from './capabilities'
import { RawDisplay } from './display'
import Errors, { RawErrors, errorModuleLabel } from './errors'
import About, { RawAbout } from './about'
import HealthNotify from './health_notify'
import Main, { configRoutes } from './main'
import { RawSettings } from './settings'
import SignIn from 'sign_in'
import 'isomorphic-fetch'
import * as Alert from 'utils/alert'
import i18n from 'utils/i18n'
import { confirm } from 'utils/confirm'

const mockStore = configureMockStore([])

jest.mock('utils/alert', () => ({
  showError: jest.fn(),
  showUpdateSuccessful: jest.fn()
}))

jest.mock('utils/confirm', () => {
  return {
    confirm: jest.fn(() => Promise.resolve(true))
  }
})

const fullCapabilities = { health_check: true, equipment: true }
const fullSettings = {
  name: 'reef-pi',
  interface: 'wlan0',
  address: 'localhost:8080',
  https: false,
  capabilities: { health_check: true, dev_mode: false },
  health_check: { enable: false, max_memory: 100, max_cpu: 80, max_cpu_temp: 70, report_enable: false, report_schedule: '' },
  display: false,
  notification: false,
  pprof: false,
  prometheus: false,
  cors: false,
  rpi_pwm_freq: 1000
}

const patchSetState = component => {
  component.setState = update => {
    component.state = {
      ...component.state,
      ...(typeof update === 'function' ? update(component.state) : update)
    }
  }
}

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

describe('Configuration ui', () => {
  beforeEach(() => {
    jest.spyOn(Alert, 'showError')
    jest.spyOn(Alert, 'showUpdateSuccessful')
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('<Main />', () => {
    const component = new Main({})
    const tree = component.render()
    const panels = tree.props.children[0].props.children.props.children
    expect(panels).toHaveLength(configRoutes.length)
    expect(panels[0].props.children.props.id).toBe('config-nomatch')
    expect(panels[6].props.children.props.id).toBe('config-admin')
  })

  it('<Main /> only matches the Settings tab exactly so it is not active on every sub-route', () => {
    const panels = new Main({}).render().props.children[0].props.children.props.children
    const links = panels.map(panel => panel.props.children.props)
    expect(links[0].end).toBe(true)
    expect(links.slice(1).every(link => !link.end)).toBe(true)
    expect(links.every(link => link.className === 'nav-link')).toBe(true)
  })

  it('<Admin />', async () => {
    const reload = jest.fn(() => Promise.resolve({ type: 'RELOADED' }))
    const reboot = jest.fn(() => Promise.resolve({ type: 'REBOOTED' }))
    const powerOff = jest.fn(() => Promise.resolve({ type: 'POWER_OFFED' }))
    const dbImport = jest.fn().mockReturnValue(jest.fn())
    const upgrade = jest.fn(() => Promise.resolve({ type: 'UPGRADED' }))
    const m = new RawAdmin({ reload, reboot, powerOff, dbImport, upgrade })
    patchSetState(m)
    SignIn.logout = jest.fn().mockImplementation(() => true)

    await m.handleReload()
    await m.handlePowerOff()
    await m.handleReboot()
    m.handleSignout()
    m.handleVersionChange({ target: { value: '4.0.0' } })
    await m.handleInstall()
    expect(SignIn.logout).toHaveBeenCalled()
    expect(reload).toHaveBeenCalled()
    expect(reboot).toHaveBeenCalled()
    expect(powerOff).toHaveBeenCalled()
    expect(upgrade).toHaveBeenCalledWith('4.0.0')
  })

  it('<Display /> forwards its current state to toggle and refreshes after success', async () => {
    const toggle = deferred()
    const props = {
      config: { brightness: 50, on: true },
      fetchDisplay: jest.fn(() => Promise.resolve({ type: 'DISPLAY_LOADED' })),
      switchDisplay: jest.fn(() => toggle.promise),
      setBrightness: jest.fn(() => Promise.resolve({ type: 'BRIGHTNESS_SET' }))
    }
    render(<RawDisplay {...props} />)

    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(props.switchDisplay).toHaveBeenCalledWith(true)
    expect(props.fetchDisplay).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Turning off…' }).disabled).toBe(true)
    const pendingStatus = screen.getByText('Turning display off…')
    expect(pendingStatus.getAttribute('aria-live')).toBe('polite')
    expect(pendingStatus.getAttribute('aria-atomic')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Turning off…' }))
    expect(props.switchDisplay).toHaveBeenCalledTimes(1)

    await act(async () => toggle.resolve({ type: 'DISPLAY_SWITCHED' }))
    await waitFor(() => expect(props.fetchDisplay).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Display turned off')).toBeTruthy()
  })

  it('<Display /> mounts with on:false state', () => {
    const component = new RawDisplay({
      config: { brightness: 80, on: false },
      fetchDisplay: jest.fn(),
      switchDisplay: jest.fn(),
      setBrightness: jest.fn()
    })
    expect(component.render().props.className).toContain('reefpi-view')
  })

  it('<Display /> mounts with no config (getDerivedStateFromProps guard)', () => {
    expect(RawDisplay.getDerivedStateFromProps({ config: undefined }, {})).toBeNull()
  })

  it('<Display /> getDerivedStateFromProps returns null for empty config object', () => {
    expect(RawDisplay.getDerivedStateFromProps({ config: {} }, {})).toBeNull()
  })

  it('<Display /> render applies danger variant when state.on is true', () => {
    const component = new RawDisplay({
      config: { brightness: 50, on: true },
      fetchDisplay: jest.fn(),
      switchDisplay: jest.fn(),
      setBrightness: jest.fn()
    })
    const rendered = component.render()
    // Find the Button component with variant='danger' using recursive search
    const findButton = (node) => {
      if (!node || typeof node !== 'object') return null
      if (node.props && node.props.variant === 'danger') return node
      const children = React.Children.toArray(node.props?.children)
      for (const child of children) {
        const found = findButton(child)
        if (found) return found
      }
      return null
    }
    const dangerButton = findButton(rendered)
    expect(dangerButton).not.toBeNull()
    expect(dangerButton.props.variant).toBe('danger')
  })

  it('<Display /> reports toggle failure without refreshing', async () => {
    const props = {
      config: { brightness: 80, on: false },
      fetchDisplay: jest.fn(() => Promise.resolve({ type: 'DISPLAY_LOADED' })),
      switchDisplay: jest.fn(() => Promise.resolve(undefined)),
      setBrightness: jest.fn()
    }
    render(<RawDisplay {...props} />)

    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))

    await waitFor(() => expect(screen.getByText('Could not turn display on')).toBeTruthy())
    expect(props.fetchDisplay).toHaveBeenCalledTimes(1)
  })

  it('<Display /> only publishes the newest brightness request result', async () => {
    const first = deferred()
    const second = deferred()
    const props = {
      config: { brightness: 50, on: true },
      fetchDisplay: jest.fn(),
      switchDisplay: jest.fn(),
      setBrightness: jest.fn()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise)
    }
    render(<RawDisplay {...props} />)
    const slider = screen.getByLabelText('Brightness')

    fireEvent.change(slider, { target: { value: '100' } })
    fireEvent.change(slider, { target: { value: '125' } })
    expect(screen.getByText('125')).toBeTruthy()
    expect(props.setBrightness).toHaveBeenNthCalledWith(1, 100)
    expect(props.setBrightness).toHaveBeenNthCalledWith(2, 125)

    await act(async () => second.resolve({ type: 'BRIGHTNESS_SET' }))
    await waitFor(() => expect(screen.getByText('Brightness set to 125')).toBeTruthy())
    await act(async () => first.resolve(undefined))
    expect(screen.getByText('Brightness set to 125')).toBeTruthy()
    expect(screen.queryByText('Could not set brightness')).toBeNull()
  })

  it('<Display /> renders missing config safely with a labeled slider and output', () => {
    render(
      <RawDisplay
        fetchDisplay={jest.fn()}
        switchDisplay={jest.fn()}
        setBrightness={jest.fn()}
      />
    )

    const slider = screen.getByLabelText('Brightness')
    expect(slider.getAttribute('min')).toBe('0')
    expect(slider.getAttribute('max')).toBe('255')
    expect(screen.getByText('100').tagName).toBe('OUTPUT')
    expect(screen.getByText('Off')).toBeTruthy()
  })

  it('<Display /> ignores toggle and brightness completion after unmount', async () => {
    const toggle = deferred()
    const brightness = deferred()
    const component = new RawDisplay({
      config: { brightness: 50, on: true },
      fetchDisplay: jest.fn(),
      switchDisplay: jest.fn(() => toggle.promise),
      setBrightness: jest.fn(() => brightness.promise)
    })
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })

    const toggleRequest = component.handleToggle()
    const brightnessRequest = component.handleSetBrightness({ target: { value: '75' } })
    component.componentWillUnmount()
    component.setState.mockClear()
    toggle.resolve({ type: 'DISPLAY_SWITCHED' })
    brightness.resolve({ type: 'BRIGHTNESS_SET' })
    await Promise.all([toggleRequest, brightnessRequest])

    expect(component.setState).not.toHaveBeenCalled()
  })

  it('uses named configuration layout classes without issue-page inline styles', () => {
    const displaySource = fs.readFileSync(path.resolve(__dirname, 'display.jsx'), 'utf8')
    const settingsSource = fs.readFileSync(path.resolve(__dirname, 'settings.jsx'), 'utf8')
    const issueSources = ['about.jsx', 'errors.jsx', 'admin.jsx', 'display.jsx', 'settings.jsx']
      .map(file => fs.readFileSync(path.resolve(__dirname, file), 'utf8'))
      .join('\n')

    expect(displaySource).toContain('reefpi-display-panel')
    expect(displaySource).toContain("className='reefpi-display-slider-row'")
    expect(settingsSource).toContain("className='reefpi-settings-address'")
    expect(settingsSource).toContain("className='reefpi-settings-protocol'")
    expect(settingsSource).toContain("className='reefpi-settings-health'")
    expect(issueSources).not.toMatch(/style=\{\{/)
  })

  it('<Errors /> fetches and renders repeated alert rows', () => {
    const props = {
      errors: [
        { id: 'alert:1', time: '10:00', message: 'ATO low', count: 2 },
        { id: 'system:1', time: '11:00', message: 'Rebooted', count: 1 }
      ],
      fetch: jest.fn(),
      delete: jest.fn(),
      clear: jest.fn()
    }
    const component = new RawErrors(props)

    component.componentDidMount()
    const rendered = component.render()
    const html = renderToStaticMarkup(rendered)

    expect(props.fetch).toHaveBeenCalled()
    expect(html).toContain('ATO low')
    expect(html).toContain('2x')
    expect(html).toContain('alert')
  })

  it.each([
    ['alert:ato-low', 'Alert'],
    ['ato-1', 'ATO'],
    ['tc-2', 'Temperature'],
    ['ph-3', 'pH'],
    ['camera-capture', 'Camera'],
    ['telemetry-mqtt', 'Telemetry'],
    ['driver-subsystem', 'Drivers'],
    ['health-check', 'Health'],
    ['custom-probe', 'Custom probe'],
    [undefined, 'Unknown source']
  ])('derives the error module for %s', (id, expected) => {
    expect(errorModuleLabel(id)).toBe(expected)
  })

  it('renders errors with time, module, message, and named dismiss actions', () => {
    render(
      <RawErrors
        errors={[
          { id: 'alert:ato-low', time: '10:00', message: 'ATO low', count: 3 },
          { id: 'camera-capture', time: '11:00', message: 'Capture failed', count: 1 }
        ]}
        fetch={jest.fn()}
        delete={jest.fn()}
        clear={jest.fn()}
      />
    )

    expect(screen.getByText('Time')).toBeTruthy()
    expect(screen.getByText('Module')).toBeTruthy()
    expect(screen.getByText('Message')).toBeTruthy()
    expect(screen.getByText('10:00').classList.contains('reefpi-error-row__time')).toBe(true)
    expect(screen.getByText('Alert', { selector: '.reefpi-error-row__module' })).toBeTruthy()
    expect(screen.getByText('ATO low').parentElement.classList.contains('reefpi-error-row__message')).toBe(true)
    expect(screen.getByText('3x')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dismiss Alert error' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dismiss Camera error' })).toBeTruthy()
  })

  it('renders a localized empty state without a clear-all action', () => {
    render(<RawErrors errors={[]} fetch={jest.fn()} delete={jest.fn()} clear={jest.fn()} />)

    expect(screen.getByText('No errors recorded')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
    // The empty state already says there are none: no "0 errors recorded" line.
    expect(screen.queryByText(/^\d+ errors recorded$/)).toBeNull()
  })

  it('announces a confirmed clear request and its success while preventing duplicates', async () => {
    const pending = deferred()
    const clear = jest.fn(() => pending.promise)
    render(
      <RawErrors
        errors={[{ id: 'ato-1', time: '10:00', message: 'Sensor failed', count: 1 }]}
        fetch={jest.fn()}
        delete={jest.fn()}
        clear={clear}
      />
    )

    const clearAll = screen.getByRole('button', { name: 'Clear all' })
    fireEvent.click(clearAll)
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(
      'Clear all errors?',
      expect.objectContaining({ confirmLabel: 'Clear all' })
    ))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Clearing errors…'))
    expect(clearAll.disabled).toBe(true)
    fireEvent.click(clearAll)
    expect(clear).toHaveBeenCalledTimes(1)

    await act(async () => pending.resolve({ type: 'ERRORS_LOADED' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Errors cleared'))
  })

  it('announces a handled clear failure', async () => {
    const clear = jest.fn(() => Promise.resolve(undefined))
    render(
      <RawErrors
        errors={[{ id: 'ato-1', time: '10:00', message: 'Sensor failed', count: 1 }]}
        fetch={jest.fn()}
        delete={jest.fn()}
        clear={clear}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Could not clear errors'))
  })

  it('treats a rejected clear confirmation as cancellation', async () => {
    confirm.mockRejectedValueOnce(new Error('cancelled'))
    const clear = jest.fn()
    render(
      <RawErrors
        errors={[{ id: 'ato-1', time: '10:00', message: 'Sensor failed', count: 1 }]}
        fetch={jest.fn()}
        delete={jest.fn()}
        clear={clear}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    await waitFor(() => expect(clear).not.toHaveBeenCalled())
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('<About /> renders info and clears polling timer on unmount', () => {
    const fetchInfo = jest.fn()
    const setInterval = jest.spyOn(window, 'setInterval').mockReturnValue(123)
    const clearInterval = jest.spyOn(window, 'clearInterval').mockImplementation(() => {})
    const component = new RawAbout({
      fetchInfo,
      info: {
        version: '5.0',
        current_time: 'now',
        uptime: '1h',
        ip: '127.0.0.1',
        model: 'Pi'
      }
    })

    expect(setInterval).toHaveBeenCalledWith(fetchInfo, 1800 * 1000)
    expect(renderToStaticMarkup(component.render())).toContain('5.0')

    component.componentWillUnmount()
    expect(clearInterval).toHaveBeenCalledWith(123)

    setInterval.mockRestore()
    clearInterval.mockRestore()
  })

  it('<About /> presents product and controller status summaries', () => {
    const setInterval = jest.spyOn(window, 'setInterval').mockReturnValue(124)
    const view = render(
      <RawAbout
        fetchInfo={jest.fn()}
        info={{
          version: '5.0',
          current_time: '2026-11-28 10:30',
          uptime: '4 days',
          ip: '192.168.1.25',
          model: 'Raspberry Pi 5'
        }}
      />
    )
    const sections = view.container.querySelectorAll('.reefpi-controller-summary__section')

    expect(sections).toHaveLength(2)
    expect(sections[0].querySelector('h2').textContent).toBe('Product')
    expect(Array.from(sections[0].querySelectorAll('dt')).map(node => node.textContent)).toEqual([
      'Version', 'Website', 'GitHub', 'Copyright'
    ])
    expect(screen.getByRole('link', { name: 'reef-pi.com' }).getAttribute('href')).toBe('http://reef-pi.com')
    expect(screen.getByRole('link', { name: 'github.com/reef-pi/reef-pi' }).getAttribute('href')).toBe('https://github.com/reef-pi/reef-pi')
    expect(sections[0].textContent).toContain('Ranjib Dey')

    expect(sections[1].querySelector('h2').textContent).toBe('Controller status')
    expect(Array.from(sections[1].querySelectorAll('dt')).map(node => node.textContent)).toEqual([
      'Current time', 'Started', 'IP address', 'Hardware'
    ])
    expect(sections[1].textContent).toContain('192.168.1.25')
    expect(sections[1].textContent).toContain('Raspberry Pi 5')

    view.unmount()
    setInterval.mockRestore()
  })

  it('<About /> explains an unknown IP address and shows a non-Pi host as hardware (#3555)', () => {
    const setInterval = jest.spyOn(window, 'setInterval').mockReturnValue(126)
    const view = render(<RawAbout fetchInfo={jest.fn()} info={{ ip: 'unknown', model: 'ubuntu, 26.04(x86_64)' }} />)
    const rows = Object.fromEntries(Array.from(view.container.querySelectorAll('dt')).map(dt => [dt.textContent, dt.nextElementSibling.textContent]))

    expect(rows['IP address']).toBe('Not found. Check the network interface in Settings.')
    expect(rows.Hardware).toBe('ubuntu, 26.04(x86_64)')
    expect(view.container.textContent).not.toContain('Raspberry Pi')

    view.unmount()
    setInterval.mockRestore()
  })

  it('<About /> renders missing controller values as em dashes', () => {
    const setInterval = jest.spyOn(window, 'setInterval').mockReturnValue(125)
    const view = render(<RawAbout fetchInfo={jest.fn()} info={{}} />)
    const missingValues = Array.from(view.container.querySelectorAll('dd'))
      .filter(node => node.textContent === '—')

    expect(missingValues).toHaveLength(5)
    expect(view.container.textContent).not.toContain('undefined')

    view.unmount()
    setInterval.mockRestore()
  })

  it('<Errors /> connected component maps state.errors and dispatch props', () => {
    const store = mockStore({
      errors: [{ id: 'alert:1', time: '10:00', message: 'Tank low', count: 2 }]
    })
    const html = renderToStaticMarkup(
      <Provider store={store}><Errors /></Provider>
    )
    expect(html).toContain('Tank low')
    expect(html).toContain('2x')
  })

  it('<About /> connected component maps state.info and dispatch props', () => {
    const setInterval = jest.spyOn(window, 'setInterval').mockReturnValue(42)
    const store = mockStore({
      info: { version: '5.0', current_time: 'now', uptime: '2h', ip: '10.0.0.1', model: 'Pi 4' }
    })
    const html = renderToStaticMarkup(
      <Provider store={store}><About /></Provider>
    )
    expect(html).toContain('5.0')
    expect(html).toContain('10.0.0.1')
    setInterval.mockRestore()
  })

  it('<Display /> derives config state without mutating previous state', () => {
    const previousState = { brightness: 25, on: false, local: true }
    const derived = RawDisplay.getDerivedStateFromProps({
      config: { brightness: 80, on: true }
    }, previousState)

    expect(previousState).toEqual({ brightness: 25, on: false, local: true })
    expect(derived).toEqual({ brightness: 80, configBrightness: 80, configOn: true, on: true })
    expect({ ...previousState, ...derived }).toEqual({
      brightness: 80,
      configBrightness: 80,
      configOn: true,
      local: true,
      on: true
    })
    expect(derived).not.toBe(previousState)
  })

  it('<Capabilities />', () => {
    const update = jest.fn()
    const m = new Capabilities({
      capabilities: {
        equipment: true,
        timer: false,
        dashboard: true
      },
      update
    })
    patchSetState(m)
    m.updateCapability('dashboard')({ target: { checked: true } })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ dashboard: true }))
  })

  it('<Capabilities /> updates without mutating previous state', () => {
    const update = jest.fn()
    const capabilities = {
      equipment: true,
      dashboard: false
    }
    const m = new Capabilities({ capabilities, update })
    patchSetState(m)
    const previous = m.state.capabilities

    m.updateCapability('dashboard')({ target: { checked: true } })

    expect(previous.dashboard).toBe(false)
    expect(m.state.capabilities).not.toBe(previous)
    expect(update).toHaveBeenCalledWith({ equipment: true, dashboard: true })
  })

  it('<Settings /> renders loading when settings/capabilities missing', () => {
    const component = new RawSettings({
      settings: {},
      capabilities: {},
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    expect(renderToStaticMarkup(component.render())).toContain('loading')
  })

  it('<Settings /> renders full form with valid settings and capabilities', () => {
    const component = new RawSettings({
      settings: fullSettings,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    expect(renderToStaticMarkup(component.render())).toContain('systemUpdateSettings')
  })

  it('<Settings /> renders with display enabled (showDisplay branch)', () => {
    const s = { ...fullSettings, display: true }
    const component = new RawSettings({
      settings: s,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    const display = component.showDisplay()
    expect(display.type).toBe('div')
  })

  describe('<Settings /> editing (real React state updates)', () => {
    const baseProps = () => ({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn(() => new Promise(() => {}))
    })

    it('keeps a toggled checkbox and typed text across re-renders', () => {
      const props = baseProps()
      const { container } = render(<RawSettings {...props} />)
      const cors = container.querySelector('#cors')
      expect(cors.checked).toBe(false)

      fireEvent.click(cors)
      expect(container.querySelector('#cors').checked).toBe(true)

      fireEvent.change(container.querySelector('#to-row-name'), { target: { value: 'my-tank' } })
      expect(container.querySelector('#to-row-name').value).toBe('my-tank')
      expect(container.querySelector('#cors').checked).toBe(true)
    })

    it('groups controller, appearance, capabilities, and advanced settings', () => {
      const { container, getByRole } = render(<RawSettings {...baseProps()} />)

      expect(getByRole('heading', { name: 'Controller' })).toBeTruthy()
      expect(getByRole('heading', { name: 'Appearance' })).toBeTruthy()
      expect(getByRole('heading', { name: 'Capabilities' })).toBeTruthy()
      expect(getByRole('heading', { name: 'Advanced' })).toBeTruthy()
      expect(container.querySelector('#settings-advanced').contains(container.querySelector('#update-dev_mode'))).toBe(true)
      expect(container.querySelectorAll('#update-dev_mode')).toHaveLength(1)
    })

    it('keeps save disabled until a field changes', () => {
      const { container } = render(<RawSettings {...baseProps()} />)
      const save = container.querySelector('#systemUpdateSettings')

      expect(save.disabled).toBe(true)
      fireEvent.change(container.querySelector('#to-row-name'), { target: { value: 'display-tank' } })
      expect(save.disabled).toBe(false)
      expect(container.querySelector('[role="status"]').textContent).toContain('Unsaved changes')
    })

    it('announces a successful save and clears dirty state', async () => {
      let resolveUpdate
      const props = baseProps()
      props.updateSettings = jest.fn(() => new Promise(resolve => { resolveUpdate = resolve }))
      const { container } = render(<RawSettings {...props} />)

      fireEvent.change(container.querySelector('#to-row-name'), { target: { value: 'display-tank' } })
      fireEvent.click(container.querySelector('#systemUpdateSettings'))
      expect(container.querySelector('[role="status"]').textContent).toContain('Saving')
      expect(container.querySelector('#systemUpdateSettings').disabled).toBe(true)

      await act(async () => resolveUpdate())
      await waitFor(() => expect(container.querySelector('[role="status"]').textContent).toContain('Changes saved'))
      expect(container.querySelector('#systemUpdateSettings').disabled).toBe(true)
    })

    it('keeps dirty state and announces a rejected save', async () => {
      const props = baseProps()
      props.updateSettings = jest.fn(() => Promise.reject(new Error('offline')))
      const { container } = render(<RawSettings {...props} />)

      fireEvent.change(container.querySelector('#to-row-name'), { target: { value: 'display-tank' } })
      fireEvent.click(container.querySelector('#systemUpdateSettings'))

      await waitFor(() => expect(container.querySelector('[role="status"]').textContent).toContain('Save failed'))
      expect(container.querySelector('#systemUpdateSettings').disabled).toBe(false)
    })

    it('saves the edited values', () => {
      const props = baseProps()
      const { container } = render(<RawSettings {...props} />)
      fireEvent.click(container.querySelector('#cors'))
      fireEvent.click(container.querySelector('#systemUpdateSettings'))
      expect(props.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ cors: true }))
    })

    it('adopts new settings from props after a refetch but not over unsaved edits', () => {
      const props = baseProps()
      const { container, rerender } = render(<RawSettings {...props} />)

      rerender(<RawSettings {...props} settings={{ ...fullSettings, pprof: true }} />)
      expect(container.querySelector('#pprof').checked).toBe(true)

      fireEvent.click(container.querySelector('#cors'))
      rerender(<RawSettings {...props} settings={{ ...fullSettings, pprof: false }} />)
      expect(container.querySelector('#cors').checked).toBe(true)
    })

    it('getDerivedStateFromProps only adopts changed props', () => {
      const settings = { ...fullSettings }
      const state = { settings: { ...settings, cors: true }, settingsSource: settings, capabilitiesSource: fullCapabilities, updated: true }
      expect(RawSettings.getDerivedStateFromProps({ settings, capabilities: fullCapabilities }, state)).toBeNull()
      expect(RawSettings.getDerivedStateFromProps({ settings: {}, capabilities: fullCapabilities }, state)).toBeNull()
      expect(RawSettings.getDerivedStateFromProps({ settings: undefined }, state)).toBeNull()
    })
  })

  it('<Settings /> handleUpdate valid settings calls updateSettings', async () => {
    const updateSettings = jest.fn()
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings
    })
    patchSetState(component)
    await component.handleUpdate()
    expect(updateSettings).toHaveBeenCalled()
    expect(Alert.showUpdateSuccessful).toHaveBeenCalled()
  })

  it('<Settings /> handleSetAddress updates address', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    component.handleSetAddress({ target: { value: 'localhost:9090' } })
    expect(component.state.settings.address).toBe('localhost:9090')
  })

  it('<Settings /> handleSetAddress updates without mutating previous settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings

    component.handleSetAddress({ target: { value: 'localhost:9090' } })

    expect(previousSettings.address).toBe('localhost:8080')
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.address).toBe('localhost:9090')
  })

  it('<Settings /> toRow (name) input updates settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const row = component.toRow('name')
    // toRow returns <FormField><Input onChange={fn} .../></FormField>
    // row.props.children is the <Input> element (single child of FormField)
    row.props.children.props.onChange({ target: { value: 'new-name' } })
    expect(component.state.settings.name).toBe('new-name')
  })

  it('<Settings /> toRow input updates without mutating previous settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings
    const row = component.toRow('name')

    // toRow returns <FormField><Input onChange={fn} .../></FormField>
    // row.props.children is the <Input> element (single child of FormField)
    row.props.children.props.onChange({ target: { value: 'new-name' } })

    expect(previousSettings.name).toBe('reef-pi')
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.name).toBe('new-name')
  })

  it('<Settings /> handleSetProtocolHttps removes port 80', () => {
    const s = { ...fullSettings, address: 'localhost:80', https: false }
    const component = new RawSettings({
      settings: s,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    component.handleSetProtocolHttps()
    expect(component.state.settings.address).toBe('localhost')
    expect(component.state.settings.https).toBe(true)
  })

  it('<Settings /> handleSetProtocolHttps updates without mutating previous settings', () => {
    const s = { ...fullSettings, address: 'localhost:80', https: false }
    const component = new RawSettings({
      settings: s,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings

    component.handleSetProtocolHttps()

    expect(previousSettings.address).toBe('localhost:80')
    expect(previousSettings.https).toBe(false)
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.address).toBe('localhost')
    expect(component.state.settings.https).toBe(true)
  })

  it('<Settings /> handleSetProtocolHttp removes port 443', () => {
    const s = { ...fullSettings, address: 'localhost:443', https: true }
    const component = new RawSettings({
      settings: s,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    component.handleSetProtocolHttp()
    expect(component.state.settings.address).toBe('localhost')
    expect(component.state.settings.https).toBe(false)
  })

  it('<Settings /> handleSetProtocol no port change when not 80 or 443', () => {
    const s = { ...fullSettings, address: 'localhost:8080', https: false }
    const component = new RawSettings({
      settings: s,
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    component.handleSetProtocolHttps()
    expect(component.state.settings.address).toBe('localhost:8080')
    expect(component.state.settings.https).toBe(true)
  })

  it('<Settings /> checkBoxComponent toggles a setting', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const checkbox = component.checkBoxComponent('notification')
    // checkBoxComponent returns <div><input onChange={...}/><label/></div>
    // children[0] is the <input> element
    checkbox.props.children[0].props.onChange({ target: { checked: true } })
    expect(component.state.settings.notification).toBe(true)
  })

  it('<Settings /> checkbox updates without mutating previous settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings
    const checkbox = component.checkBoxComponent('notification')

    // checkBoxComponent returns <div><input onChange={...}/><label/></div>
    // children[0] is the <input> element
    checkbox.props.children[0].props.onChange({ target: { checked: true } })

    expect(previousSettings.notification).toBe(false)
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.notification).toBe(true)
  })

  it('<Settings /> updateCapabilities updates without mutating previous settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings
    const capabilities = { ...previousSettings.capabilities, dashboard: true }

    component.updateCapabilities(capabilities)

    expect(previousSettings.capabilities).toEqual({ health_check: true, dev_mode: false })
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.capabilities).toEqual({ health_check: true, dev_mode: false, dashboard: true })
  })

  it('<Settings /> updateHealthNotify updates without mutating previous settings', () => {
    const component = new RawSettings({
      settings: { ...fullSettings },
      capabilities: fullCapabilities,
      fetchSettings: jest.fn(),
      updateSettings: jest.fn()
    })
    patchSetState(component)
    const previousSettings = component.state.settings
    const healthCheck = { ...previousSettings.health_check, enable: true }

    component.updateHealthNotify(healthCheck)

    expect(previousSettings.health_check.enable).toBe(false)
    expect(component.state.settings).not.toBe(previousSettings)
    expect(component.state.settings.health_check.enable).toBe(true)
  })

  it('<HealthNotify />', () => {
    const update = jest.fn()
    const m = new HealthNotify({
      state: {
        enable: false,
        max_memory: 10,
        max_cpu: 20,
        max_cpu_temp: 30,
        report_enable: false,
        report_schedule: ''
      },
      update
    })
    patchSetState(m)
    const previousNotify = m.state.notify
    m.handleUpdateEnable({ target: { checked: true } })
    expect(previousNotify).toEqual({
      enable: false,
      max_memory: 10,
      max_cpu: 20,
      max_cpu_temp: 30,
      report_enable: false,
      report_schedule: ''
    })
    expect(m.state.notify).not.toBe(previousNotify)
    const previousEnableNotify = m.state.notify
    m.update('max_cpu')({ target: { value: '11' } })
    expect(previousEnableNotify).toEqual({
      enable: true,
      max_memory: 10,
      max_cpu: 20,
      max_cpu_temp: 30,
      report_enable: false,
      report_schedule: ''
    })
    expect(m.state.notify).not.toBe(previousEnableNotify)
    const previousCpuNotify = m.state.notify
    m.handleUpdateReportEnable({ target: { checked: true } })
    expect(previousCpuNotify).toEqual({
      enable: true,
      max_memory: 10,
      max_cpu: 11,
      max_cpu_temp: 30,
      report_enable: false,
      report_schedule: ''
    })
    expect(m.state.notify).not.toBe(previousCpuNotify)
    m.setState({ notify: { ...m.state.notify, enable: true } })
    expect(update).toHaveBeenCalled()
  })

  it('<About /> mounts and renders info', () => {
    const info = { current_time: '2026-04-18', version: '2.0', uptime: '1 day', ip: '192.168.1.1', model: 'Pi 4' }
    const component = new RawAbout({ info, fetchInfo: jest.fn(), errors: [] })
    patchSetState(component)
    expect(renderToStaticMarkup(component.render())).toContain('reef-pi')
    component.componentWillUnmount()
  })

  it('<About /> mounts with empty info', () => {
    const component = new RawAbout({ info: {}, fetchInfo: jest.fn(), errors: [] })
    patchSetState(component)
    expect(renderToStaticMarkup(component.render())).toContain('reef-pi')
    component.componentWillUnmount()
  })

  it('<Errors /> mounts with error list and exposes readable modules', () => {
    const component = new RawErrors({
      errors: [
        { id: '1', time: '2026-04-18', message: 'something broke', count: 1 },
        { id: 'alert:2', time: '2026-04-18', message: 'alert item', count: 3 }
      ],
      clear: jest.fn(),
      fetch: jest.fn(),
      delete: jest.fn()
    })
    component.componentDidMount()
    const html = renderToStaticMarkup(component.render())
    expect(html).toContain('alert item')
    expect(html).toContain('Alert')
  })

  it('<Errors /> mounts with empty error list', () => {
    const component = new RawErrors({ errors: [], clear: jest.fn(), fetch: jest.fn(), delete: jest.fn() })
    const html = renderToStaticMarkup(component.render())
    expect(html).toContain('No errors recorded')
    expect(html).not.toContain('Clear all')
  })

  it('<Errors /> delete button dispatches deleteError', async () => {
    const deleteError = jest.fn()
    render(
      <RawErrors
        errors={[{ id: 'camera-capture', time: '2026-04-18', message: 'err', count: 1 }]}
        clear={jest.fn()}
        fetch={jest.fn()}
        delete={deleteError}
      />
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Dismiss Camera error' })))
    expect(deleteError).toHaveBeenCalledWith('camera-capture')
  })
})

describe('configuration tab strip overflow (#3621)', () => {
  const strip = (scrollWidth, clientWidth, scrollLeft) => {
    const tabs = document.createElement('ul')
    Object.defineProperty(tabs, 'scrollWidth', { value: scrollWidth })
    Object.defineProperty(tabs, 'clientWidth', { value: clientWidth })
    Object.defineProperty(tabs, 'scrollLeft', { value: scrollLeft })
    return tabs
  }

  it('marks each edge that has more tabs past it', () => {
    const { markOverflow } = require('./main')
    let tabs = strip(788, 350, 0)
    markOverflow(tabs)
    expect([tabs.hasAttribute('data-more-start'), tabs.hasAttribute('data-more-end')]).toEqual([false, true])
    tabs = strip(788, 350, 200)
    markOverflow(tabs)
    expect([tabs.hasAttribute('data-more-start'), tabs.hasAttribute('data-more-end')]).toEqual([true, true])
    tabs = strip(788, 350, 438)
    markOverflow(tabs)
    expect([tabs.hasAttribute('data-more-start'), tabs.hasAttribute('data-more-end')]).toEqual([true, false])
    tabs = strip(700, 1100, 0)
    markOverflow(tabs)
    expect([tabs.hasAttribute('data-more-start'), tabs.hasAttribute('data-more-end')]).toEqual([false, false])
  })
})
