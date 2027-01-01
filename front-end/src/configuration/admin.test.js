import React, { act } from 'react'
import { render, fireEvent, screen, waitFor } from '@testing-library/react'
import { RawAdmin } from './admin'
import { confirm } from 'utils/confirm'
import SignIn from 'sign_in'
import FormData from 'form-data'
import * as Alert from 'utils/alert'

jest.mock('utils/confirm', () => ({
  confirm: jest.fn()
}))

jest.mock('utils/alert', () => ({
  showError: jest.fn(),
  showUpdateSuccessful: jest.fn()
}))

jest.mock('form-data', () => jest.fn())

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
  const promise = new Promise(resolvePromise => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

const successfulProps = overrides => ({
  reload: jest.fn(() => Promise.resolve({ type: 'RELOADED' })),
  reboot: jest.fn(() => Promise.resolve({ type: 'REBOOTED' })),
  powerOff: jest.fn(() => Promise.resolve({ type: 'POWER_OFFED' })),
  dbImport: jest.fn(() => Promise.resolve({ type: 'DB_IMPORTED' })),
  upgrade: jest.fn(() => Promise.resolve({ type: 'UPGRADED' })),
  ...overrides
})

describe('Admin DB import', () => {
  let append

  beforeEach(() => {
    append = jest.fn()
    FormData.mockImplementation(() => ({ append }))
    confirm.mockReset()
    confirm.mockResolvedValue(true)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('imports the selected database file after confirmation', () => {
    confirm.mockResolvedValue(true)
    const dbImport = jest.fn()
    const component = new RawAdmin({ dbImport })
    patchSetState(component)
    const file = new window.File(['reef-pi'], 'reef-pi.db')

    component.handleDBFileChange({ target: { files: [file] } })
    component.handleDBFileImport()

    expect(dbImport).not.toHaveBeenCalled()
    return Promise.resolve().then(() => {
      expect(confirm).toHaveBeenCalled()
      expect(append).toHaveBeenCalledWith('dbImport', file, 'reef-pi.db')
      expect(dbImport).toHaveBeenCalledWith(expect.objectContaining({ append }))
    })
  })

  it('does not import the selected database file when confirmation is canceled', () => {
    confirm.mockResolvedValue(false)
    const dbImport = jest.fn()
    const component = new RawAdmin({ dbImport })
    patchSetState(component)
    const file = new window.File(['reef-pi'], 'reef-pi.db')

    component.handleDBFileChange({ target: { files: [file] } })
    component.handleDBFileImport()

    return Promise.resolve().then(() => {
      expect(confirm).toHaveBeenCalled()
      expect(dbImport).not.toHaveBeenCalled()
    })
  })

  it('tracks selected database file in state', () => {
    const component = new RawAdmin({})
    patchSetState(component)

    expect(component.state.dbFile).toBeNull()

    const file = new window.File(['reef-pi'], 'backup.db')
    component.handleDBFileChange({ target: { files: [file] } })

    expect(component.state.dbFile).toBe(file)
  })

  it('shows an error when importing without selecting a database file', () => {
    const dbImport = jest.fn()
    const component = new RawAdmin({ dbImport })

    component.handleDBFileImport()

    expect(Alert.showError).toHaveBeenCalledWith('select_file')
    expect(confirm).not.toHaveBeenCalled()
    expect(dbImport).not.toHaveBeenCalled()
  })

  it('shows an error when installing without a version', () => {
    const upgrade = jest.fn()
    const component = new RawAdmin({ upgrade })

    component.handleInstall()

    expect(Alert.showError).toHaveBeenCalledWith('entry_required')
    expect(confirm).not.toHaveBeenCalled()
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('installs a selected version after confirmation', () => {
    confirm.mockResolvedValue(true)
    const upgrade = jest.fn(() => Promise.resolve({ type: 'UPGRADED' }))
    const component = new RawAdmin({ upgrade })
    patchSetState(component)

    component.handleVersionChange({ target: { value: '5.0.0' } })
    component.handleInstall()

    return Promise.resolve().then(() => {
      expect(upgrade).toHaveBeenCalledWith('5.0.0')
    })
  })

  it('delegates signout to SignIn logout', () => {
    jest.spyOn(SignIn, 'logout').mockImplementation(() => {})
    const component = new RawAdmin({})

    component.handleSignout()

    expect(SignIn.logout).toHaveBeenCalled()
  })

  it('runs reload, reboot, and power off actions after confirmation', async () => {
    confirm.mockResolvedValue(true)
    const reload = jest.fn(() => Promise.resolve({ type: 'RELOADED' }))
    const reboot = jest.fn(() => Promise.resolve({ type: 'REBOOTED' }))
    const powerOff = jest.fn(() => Promise.resolve({ type: 'POWER_OFFED' }))
    const component = new RawAdmin({ reload, reboot, powerOff })
    patchSetState(component)

    await component.handleReload()
    await component.handleReboot()
    await component.handlePowerOff()

    expect(reload).toHaveBeenCalled()
    expect(reboot).toHaveBeenCalled()
    expect(powerOff).toHaveBeenCalled()
  })

  it('groups Admin actions and explains their consequences', () => {
    render(<RawAdmin {...successfulProps()} />)

    for (const heading of ['Account', 'Controller service', 'System power', 'Database', 'Software update']) {
      expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
    }
    expect(screen.getByText('Restart the reef-pi service without rebooting the host.')).toBeTruthy()
    expect(screen.getByText('Restart the host operating system. Control will be unavailable while it restarts.')).toBeTruthy()
    expect(screen.getByText('Shut down the host. Physical access may be required to start it again.')).toBeTruthy()
    expect(screen.getByText('Replace the current database with the selected backup.')).toBeTruthy()
    expect(screen.getByText('Credentials and API tokens are restored as they were in the backup, including tokens revoked since.')).toBeTruthy()
    expect(screen.getByText('Install a reef-pi release by version. The controller service will restart.')).toBeTruthy()

    const download = screen.getByRole('link', { name: 'Download current database' })
    expect(download.getAttribute('href')).toBe('/api/admin/reef-pi.db')
    expect(download.classList.contains('reefpi-admin-download')).toBe(true)
    expect(screen.getByLabelText('Select database backup')).toBeTruthy()
    expect(screen.getByLabelText('Version')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Power off' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('shows the selected database filename', () => {
    render(<RawAdmin {...successfulProps()} />)
    const file = new window.File(['reef-pi'], 'backup.db')

    fireEvent.change(screen.getByLabelText('Select database backup'), { target: { files: [file] } })

    expect(screen.getByText('Selected: backup.db')).toBeTruthy()
  })

  it('keeps Install disabled until a version is entered', () => {
    render(<RawAdmin {...successfulProps()} />)
    const install = screen.getByRole('button', { name: 'Install' })
    expect(install.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '   ' } })
    expect(install.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '7.0' } })
    expect(install.disabled).toBe(false)
  })

  it('keeps Import database disabled until a backup is chosen', () => {
    render(<RawAdmin {...successfulProps()} />)
    const importButton = screen.getByRole('button', { name: 'Import database' })
    expect(importButton.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Select database backup'), { target: { files: [new window.File(['reef-pi'], 'backup.db')] } })
    expect(importButton.disabled).toBe(false)
  })

  it('draws the file picker with a Choose file label instead of the browser control', () => {
    render(<RawAdmin {...successfulProps()} />)
    // Both labels name the same hidden but focusable input.
    const input = screen.getByLabelText('Choose file')
    expect(input).toBe(screen.getByLabelText('Select database backup'))
    expect(input.type).toBe('file')
    expect(input.className).toContain('reefpi-admin-file__input')
    expect(screen.getByText('No file selected')).toBeTruthy()
  })

  it('installs the version without surrounding spaces', () => {
    const props = successfulProps()
    confirm.mockReturnValue(Promise.resolve(true))
    render(<RawAdmin {...props} />)
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: ' 7.0 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    return waitFor(() => expect(props.upgrade).toHaveBeenCalledWith('7.0'))
  })

  it('uses action-specific confirmations for consequential requests', async () => {
    const props = successfulProps()
    const component = new RawAdmin(props)
    patchSetState(component)
    component.state.dbFile = new window.File(['reef-pi'], 'reef-pi.db')
    component.state.version = '5.0.0'

    await component.handleReload()
    expect(confirm).toHaveBeenLastCalledWith('Reload reef-pi?', {
      description: 'Restart the reef-pi service without rebooting the host.',
      confirmLabel: 'Reload'
    })
    await component.handleReboot()
    expect(confirm).toHaveBeenLastCalledWith('Reboot controller?', {
      description: 'Restart the host operating system. Control will be unavailable while it restarts.',
      confirmLabel: 'Reboot',
      destructive: true
    })
    await component.handlePowerOff()
    expect(confirm).toHaveBeenLastCalledWith('Power off controller?', {
      description: 'Shut down the host. Physical access may be required to start it again.',
      confirmLabel: 'Power off',
      destructive: true
    })
    await component.handleDBFileImport()
    expect(confirm).toHaveBeenLastCalledWith('Replace current database?', {
      description: 'Replace the current database with the selected backup. Credentials and API tokens are restored as they were in the backup, including tokens revoked since.',
      confirmLabel: 'Import database',
      destructive: true
    })
    await component.handleInstall()
    expect(confirm).toHaveBeenLastCalledWith('Install reef-pi 5.0.0?', {
      description: 'Install a reef-pi release by version. The controller service will restart.',
      confirmLabel: 'Install'
    })
  })

  it('locks mutations while pending and announces success', async () => {
    const pending = deferred()
    const props = successfulProps({ reload: jest.fn(() => pending.promise) })
    render(<RawAdmin {...props} />)
    const file = new window.File(['reef-pi'], 'backup.db')
    fireEvent.change(screen.getByLabelText('Select database backup'), { target: { files: [file] } })
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '5.0.0' } })

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Reloading reef-pi…'))
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByRole('status').getAttribute('aria-atomic')).toBe('true')
    for (const name of ['Reloading…', 'Reboot', 'Power off', 'Import database', 'Install']) {
      expect(screen.getByRole('button', { name }).disabled).toBe(true)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Reloading…' }))
    expect(props.reload).toHaveBeenCalledTimes(1)

    await act(async () => pending.resolve({ type: 'RELOADED' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('reef-pi reloaded'))
  })

  it('announces a handled Admin request failure', async () => {
    const props = successfulProps({ reboot: jest.fn(() => Promise.resolve(undefined)) })
    render(<RawAdmin {...props} />)

    fireEvent.click(screen.getByRole('button', { name: 'Reboot' }))

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Could not reboot controller'))
  })

  it('treats rejected confirmation as neutral cancellation', async () => {
    confirm.mockRejectedValueOnce(new Error('cancelled'))
    const props = successfulProps()
    const component = new RawAdmin(props)
    patchSetState(component)

    await expect(component.runConfirmedAction({
      key: 'reboot',
      title: 'Reboot controller?',
      description: 'Restart the host operating system. Control will be unavailable while it restarts.',
      confirmLabel: 'Reboot',
      request: props.reboot
    })).resolves.toBeUndefined()

    expect(props.reboot).not.toHaveBeenCalled()
    expect(component.state.actionPhase).toBe('idle')
    expect(component.state.actionMessage).toBe('')
  })

  it('does not update state when an Admin request settles after unmount', async () => {
    const pending = deferred()
    const component = new RawAdmin(successfulProps())
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })
    const request = component.runAction('reload', () => pending.promise)
    expect(component.setState).toHaveBeenCalledTimes(1)
    component.componentWillUnmount()
    component.setState.mockClear()

    pending.resolve({ type: 'RELOADED' })
    await request

    expect(component.setState).not.toHaveBeenCalled()
  })
})
