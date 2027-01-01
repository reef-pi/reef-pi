import React from 'react'
import FormData from 'form-data'
import SignIn from 'sign_in'
import { confirm } from 'utils/confirm'
import { showError } from 'utils/alert'
import { upgrade, reload, reboot, powerOff, dbImport } from 'redux/actions/admin'
import { connect } from 'react-redux'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Field as FormField, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

const adminText = (key, defaultValue, options = {}) => i18n.t('configuration:admin:' + key, {
  defaultValue,
  ...options
})

// A backup holds the credentials and API tokens it was taken with, so a
// token revoked since then works again after the restore.
const tokensRestoredWarning = () => adminText(
  'db_import_tokens_warn',
  'Credentials and API tokens are restored as they were in the backup, including tokens revoked since.'
)

const actionCopy = key => ({
  reload: {
    pending: adminText('reload_pending', 'Reloading reef-pi…'),
    pendingButton: adminText('reload_pending_button', 'Reloading…'),
    success: adminText('reload_success', 'reef-pi reloaded'),
    failure: adminText('reload_failed', 'Could not reload reef-pi')
  },
  reboot: {
    pending: adminText('reboot_pending', 'Rebooting controller…'),
    pendingButton: adminText('reboot_pending_button', 'Rebooting…'),
    success: adminText('reboot_success', 'Controller reboot requested'),
    failure: adminText('reboot_failed', 'Could not reboot controller')
  },
  powerOff: {
    pending: adminText('poweroff_pending', 'Powering off controller…'),
    pendingButton: adminText('poweroff_pending_button', 'Powering off…'),
    success: adminText('poweroff_success', 'Controller power-off requested'),
    failure: adminText('poweroff_failed', 'Could not power off controller')
  },
  dbImport: {
    pending: adminText('db_import_pending', 'Importing database…'),
    pendingButton: adminText('db_import_pending_button', 'Importing…'),
    success: adminText('db_import_success', 'Database import requested'),
    failure: adminText('db_import_failed', 'Could not import database')
  },
  upgrade: {
    pending: adminText('upgrade_pending', 'Installing reef-pi…'),
    pendingButton: adminText('upgrade_pending_button', 'Installing…'),
    success: adminText('upgrade_success', 'reef-pi installation requested'),
    failure: adminText('upgrade_failed', 'Could not install reef-pi')
  }
})[key]

// The label that opens the hidden file input looks like a secondary Button.
const chooseFileStyle = {
  '--button-bg': 'var(--reefpi-color-surface-elevated)',
  '--button-bg-hover': 'color-mix(in srgb, var(--reefpi-color-brand) 8%, var(--reefpi-color-surface-elevated))',
  '--button-bg-active': 'color-mix(in srgb, var(--reefpi-color-brand) 16%, var(--reefpi-color-surface-elevated))',
  '--button-border': 'var(--reefpi-color-border)',
  '--button-border-hover': 'var(--reefpi-color-brand)',
  '--button-fg': 'var(--reefpi-color-text)'
}

export class RawAdmin extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      dbFile: null,
      version: null,
      activeAction: null,
      actionPhase: 'idle',
      actionMessage: ''
    }
    this.actionInFlight = false
    this.unmounted = false
    this.handlePowerOff = this.handlePowerOff.bind(this)
    this.handleReboot = this.handleReboot.bind(this)
    this.handleReload = this.handleReload.bind(this)
    this.handleSignout = this.handleSignout.bind(this)
    this.handleDBFileImport = this.handleDBFileImport.bind(this)
    this.handleDBFileChange = this.handleDBFileChange.bind(this)
    this.handleInstall = this.handleInstall.bind(this)
    this.handleVersionChange = this.handleVersionChange.bind(this)
    this.runAction = this.runAction.bind(this)
    this.runConfirmedAction = this.runConfirmedAction.bind(this)
  }

  componentWillUnmount () {
    this.unmounted = true
  }

  runAction (key, request) {
    if (this.actionInFlight || this.state.activeAction !== null) {
      return Promise.resolve(undefined)
    }

    const copy = actionCopy(key)
    this.actionInFlight = true
    this.setState({ activeAction: key, actionPhase: 'pending', actionMessage: copy.pending })

    let result
    try {
      result = request()
    } catch (error) {
      result = Promise.reject(error)
    }

    return Promise.resolve(result).then(
      response => {
        this.actionInFlight = false
        if (!this.unmounted) {
          this.setState({
            activeAction: null,
            actionPhase: response ? 'success' : 'error',
            actionMessage: response ? copy.success : copy.failure
          })
        }
        return response
      },
      () => {
        this.actionInFlight = false
        if (!this.unmounted) {
          this.setState({ activeAction: null, actionPhase: 'error', actionMessage: copy.failure })
        }
        return undefined
      }
    )
  }

  runConfirmedAction ({ key, title, description, confirmLabel, destructive, request }) {
    return confirm(title, destructive ? { description, confirmLabel, destructive } : { description, confirmLabel }).then(
      confirmed => confirmed === false ? undefined : this.runAction(key, request),
      () => undefined
    )
  }

  handleInstall () {
    if (!(this.state.version || '').trim()) {
      showError(i18n.t('validation:entry_required'))
      return undefined
    }
    return this.runConfirmedAction({
      key: 'upgrade',
      title: adminText('upgrade_title', 'Install reef-pi {{version}}?', { version: this.state.version.trim() }),
      description: adminText('upgrade_description', 'Install a reef-pi release by version. The controller service will restart.'),
      confirmLabel: adminText('install', 'Install'),
      request: () => this.props.upgrade(this.state.version.trim())
    })
  }

  handleVersionChange (ev) {
    this.setState({ version: ev.target.value })
  }

  handleDBFileChange (event) {
    this.setState({ dbFile: event.target.files[0] })
  }

  handleDBFileImport () {
    if (this.state.dbFile === null) {
      showError(i18n.t('select_file'))
      return undefined
    }
    const formData = new FormData()
    formData.append('dbImport', this.state.dbFile, this.state.dbFile.name)
    return this.runConfirmedAction({
      key: 'dbImport',
      title: adminText('db_import_title', 'Replace current database?'),
      description: adminText('db_import_description', 'Replace the current database with the selected backup.') + ' ' + tokensRestoredWarning(),
      confirmLabel: adminText('db_import', 'Import database'),
      destructive: true,
      request: () => this.props.dbImport(formData)
    })
  }

  handleSignout () {
    SignIn.logout()
  }

  handleReload () {
    return this.runConfirmedAction({
      key: 'reload',
      title: adminText('reload_title', 'Reload reef-pi?'),
      description: adminText('reload_description', 'Restart the reef-pi service without rebooting the host.'),
      confirmLabel: adminText('reload', 'Reload'),
      request: this.props.reload
    })
  }

  handlePowerOff () {
    return this.runConfirmedAction({
      key: 'powerOff',
      title: adminText('poweroff_title', 'Power off controller?'),
      description: adminText('poweroff_description', 'Shut down the host. Physical access may be required to start it again.'),
      confirmLabel: adminText('poweroff', 'Power off'),
      destructive: true,
      request: this.props.powerOff
    })
  }

  handleReboot () {
    return this.runConfirmedAction({
      key: 'reboot',
      title: adminText('reboot_title', 'Reboot controller?'),
      description: adminText('reboot_description', 'Restart the host operating system. Control will be unavailable while it restarts.'),
      confirmLabel: adminText('reboot', 'Reboot'),
      destructive: true,
      request: this.props.reboot
    })
  }

  buttonLabel (key, label) {
    return this.state.activeAction === key ? actionCopy(key).pendingButton : label
  }

  render () {
    const busy = this.state.activeAction !== null
    return (
      <div className='reefpi-core-page reefpi-admin-page'>
        <section className='reefpi-section-card reefpi-admin-section' aria-labelledby='admin-account-title'>
          <div className='reefpi-admin-section__header'>
            <h2 id='admin-account-title'>{adminText('section_account', 'Account')}</h2>
            <p>{adminText('account_description', 'End the current reef-pi session on this device.')}</p>
          </div>
          <div className='reefpi-admin-actions'>
            <Button variant='secondary' onClick={this.handleSignout} type='button'>
              {adminText('sign_out', 'Sign out')}
            </Button>
          </div>
        </section>

        <section className='reefpi-section-card reefpi-admin-section' aria-labelledby='admin-controller-title'>
          <div className='reefpi-admin-section__header'>
            <h2 id='admin-controller-title'>{adminText('section_controller', 'Controller service')}</h2>
            <p>{adminText('reload_description', 'Restart the reef-pi service without rebooting the host.')}</p>
          </div>
          <div className='reefpi-admin-actions'>
            <Button variant='secondary' disabled={busy} onClick={this.handleReload} type='button'>
              {this.buttonLabel('reload', adminText('reload', 'Reload'))}
            </Button>
          </div>
        </section>

        <section className='reefpi-section-card reefpi-admin-section' aria-labelledby='admin-power-title'>
          <div className='reefpi-admin-section__header'>
            <h2 id='admin-power-title'>{adminText('section_power', 'System power')}</h2>
          </div>
          <div className='reefpi-admin-action-group'>
            <div className='reefpi-admin-action'>
              <p>{adminText('reboot_description', 'Restart the host operating system. Control will be unavailable while it restarts.')}</p>
              <Button variant='danger' disabled={busy} onClick={this.handleReboot} type='button'>
                {this.buttonLabel('reboot', adminText('reboot', 'Reboot'))}
              </Button>
            </div>
            <div className='reefpi-admin-action'>
              <p>{adminText('poweroff_description', 'Shut down the host. Physical access may be required to start it again.')}</p>
              <Button variant='danger' disabled={busy} onClick={this.handlePowerOff} type='button'>
                {this.buttonLabel('powerOff', adminText('poweroff', 'Power off'))}
              </Button>
            </div>
          </div>
        </section>

        <section className='reefpi-section-card reefpi-admin-section' aria-labelledby='admin-database-title'>
          <div className='reefpi-admin-section__header'>
            <h2 id='admin-database-title'>{adminText('section_database', 'Database')}</h2>
            <p>{adminText('db_import_description', 'Replace the current database with the selected backup.')}</p>
            <p>{tokensRestoredWarning()}</p>
          </div>
          <div className='reefpi-admin-database'>
            <a className='reefpi-admin-download' href='/api/admin/reef-pi.db' download>
              {adminText('db_export', 'Download current database')}
            </a>
            <div className='reefpi-admin-file'>
              <FormField label={adminText('select_database', 'Select database backup')}>
                <input type='file' id='dbImportFile' className='reefpi-admin-file__input' onChange={this.handleDBFileChange} />
              </FormField>
              {/* The native picker is hidden but stays focusable; this label opens it. */}
              <div className='reefpi-admin-file__picker'>
                <label htmlFor='dbImportFile' className='reefpi-button reefpi-admin-file__choose' style={chooseFileStyle}>
                  {adminText('choose_file', 'Choose file')}
                </label>
                <p className='reefpi-admin-file__selected' title={this.state.dbFile ? this.state.dbFile.name : undefined}>
                  {this.state.dbFile
                    ? adminText('selected_file', 'Selected: {{name}}', { name: this.state.dbFile.name })
                    : adminText('no_file', 'No file selected')}
                </p>
              </div>
            </div>
            <Button variant='danger' disabled={busy || this.state.dbFile === null} onClick={this.handleDBFileImport} type='button'>
              {this.buttonLabel('dbImport', adminText('db_import', 'Import database'))}
            </Button>
          </div>
        </section>

        <section className='reefpi-section-card reefpi-admin-section' aria-labelledby='admin-update-title'>
          <div className='reefpi-admin-section__header'>
            <h2 id='admin-update-title'>{adminText('section_software', 'Software update')}</h2>
            <p>{adminText('upgrade_description', 'Install a reef-pi release by version. The controller service will restart.')}</p>
          </div>
          <div className='reefpi-admin-upgrade'>
            <FormField label={adminText('version', 'Version')}>
              <Input onChange={this.handleVersionChange} type='text' id='reef-pi-version' />
            </FormField>
            <Button variant='danger' disabled={busy || !(this.state.version || '').trim()} onClick={this.handleInstall} type='button'>
              {this.buttonLabel('upgrade', adminText('install', 'Install'))}
            </Button>
          </div>
        </section>

        {this.state.actionMessage && (
          <p className={'reefpi-admin-status reefpi-admin-status--' + this.state.actionPhase} role='status' aria-live='polite' aria-atomic='true'>
            {this.state.actionMessage}
          </p>
        )}
      </div>
    )
  }
}

const mapDispatchToProps = dispatch => ({
  reload: () => dispatch(reload()),
  reboot: () => dispatch(reboot()),
  powerOff: () => dispatch(powerOff()),
  dbImport: fd => dispatch(dbImport(fd)),
  upgrade: version => dispatch(upgrade(version))
})

const Admin = connect(null, mapDispatchToProps)(RawAdmin)
export default Admin
