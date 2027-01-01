import React from 'react'
import { Link } from 'react-router-dom'
import NotificationSettings from './notification'
import AdafruitIO from './adafruit_io'
import Mqtt from './mqtt'
import { showError, showSuccess, showUpdateSuccessful } from 'utils/alert'
import { updateTelemetry, fetchTelemetry, sendTestMessage } from 'redux/actions/telemetry'
import { connect } from 'react-redux'
import i18n from '../utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Field as FormField, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

const cloneTelemetryConfig = config => ({
  ...config,
  adafruitio: config.adafruitio ? { ...config.adafruitio } : config.adafruitio,
  mailer: config.mailer
    ? {
        ...config.mailer,
        to: Array.isArray(config.mailer.to) ? [...config.mailer.to] : config.mailer.to
      }
    : config.mailer,
  mqtt: config.mqtt ? { ...config.mqtt } : config.mqtt
})

// parseLimit returns a history limit typed in the form as a number, or
// undefined when it is not a whole number of at least 1.
const parseLimit = (value) => {
  const n = Number(String(value).trim())
  if (String(value).trim() === '' || !Number.isInteger(n) || n < 1) {
    return undefined
  }
  return n
}

class telemetry extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      config: {
        historical_limit: 720,
        current_limit: 100,
        mailer: {
          to: []
        }
      },
      updated: false,
      saveStatus: 'idle',
      testStatus: 'idle'
    }
    this.showAdafruitIO = this.showAdafruitIO.bind(this)
    this.showMqtt = this.showMqtt.bind(this)
    this.notification = this.notification.bind(this)
    this.updateAio = this.updateAio.bind(this)
    this.updateMqtt = this.updateMqtt.bind(this)
    this.updateMailer = this.updateMailer.bind(this)
    this.handleEnableMailer = this.handleEnableMailer.bind(this)
    this.handleSave = this.handleSave.bind(this)
    this.handleUpdateThrottle = this.handleUpdateThrottle.bind(this)
    this.handleTestMessage = this.handleTestMessage.bind(this)
    this.updateLimit = this.updateLimit.bind(this)
  }

  updateLimit (k) {
    return (e) => {
      const conf = {
        ...this.state.config,
        [k]: e.target.value
      }
      // updated keeps getDerivedStateFromProps from putting the stored
      // value back on the next render.
      this.setState({ config: conf, updated: true })
    }
  }

  handleTestMessage () {
    this.setState({ testStatus: 'pending' })
    Promise.resolve(this.props.sendTestMessage())
      .then(() => {
        this.setState({ testStatus: 'success' })
        showSuccess(i18n.t('telemetry:main:test-message-sent'))
      })
      .catch(() => {
        this.setState({ testStatus: 'error' })
        showError(i18n.t('telemetry:main:test-message-failed', { defaultValue: 'Test message could not be sent. Check the mailer settings and try again.' }))
      })
  }

  static getDerivedStateFromProps (props, state) {
    if (props.config === undefined) {
      return null
    }
    if (state.updated) {
      return null
    }
    return { ...state, config: JSON.parse(JSON.stringify(props.config)) }
  }

  handleEnableMailer (ev) {
    const c = {
      ...this.state.config,
      notify: ev.target.checked
    }
    this.setState({
      config: c,
      updated: true
    })
  }

  handleSave () {
    const c = cloneTelemetryConfig(this.state.config)
    if (c.adafruitio.enable) {
      if (c.adafruitio.user === '') {
        showError('Please set a valid adafruit.io user')
        return
      }
      if (c.adafruitio.token === '') {
        showError('Please set a valid adafruit.io key')
        return
      }
    }
    if (c.notify) {
      let error = false
      if (c.mailer.server === '') {
        showError('Please set a valid mail server')
        error = true
      }
      if (!c.mailer.from || c.mailer.from === '') {
        showError('Please set a valid mail sender (From)')
        error = true
      }
      if (!c.mailer.to || c.mailer.to.length === 0) {
        showError('Please set a valid mail recipient (To)')
        error = true
      }
      if (error) {
        return
      }
      c.mailer.port = parseInt(c.mailer.port)
      c.throttle = parseInt(c.throttle)
    }
    // A history limit below 1 cannot hold readings and the API rejects it.
    // An empty field would parse to 0, so check before saving.
    const currentLimit = parseLimit(c.current_limit)
    const historicalLimit = parseLimit(c.historical_limit)
    if (currentLimit === undefined) {
      showError(i18n.t('telemetry:main:current-limit-invalid', { defaultValue: 'Current limit must be a whole number of at least 1' }))
    }
    if (historicalLimit === undefined) {
      showError(i18n.t('telemetry:main:historical-limit-invalid', { defaultValue: 'Historical limit must be a whole number of at least 1' }))
    }
    if (currentLimit === undefined || historicalLimit === undefined) {
      return
    }
    c.current_limit = currentLimit
    c.historical_limit = historicalLimit
    this.setState({ saveStatus: 'pending' })
    Promise.resolve(this.props.update(c))
      .then(() => this.setState({ saveStatus: 'success' }))
      .catch(() => this.setState({ saveStatus: 'error' }))
    showUpdateSuccessful()
    this.setState({ updated: false, config: c })
  }

  updateMailer (mailer) {
    const c = {
      ...this.state.config,
      mailer
    }
    this.setState({
      config: c,
      updated: true
    })
  }

  componentDidMount () {
    this.props.fetch()
  }

  updateAio (adafruitio) {
    const c = {
      ...this.state.config,
      adafruitio
    }
    this.setState({
      config: c,
      updated: true
    })
  }

  updateMqtt (m) {
    const c = {
      ...this.state.config,
      mqtt: m
    }
    this.setState({
      config: c,
      updated: true
    })
  }

  notification () {
    if (this.state.config === undefined) {
      return
    }
    if (this.state.config.mailer === undefined) {
      return
    }
    if (!this.state.config.notify) {
      return
    }
    return (
      <div className='telemetry-notification-row'>
        <NotificationSettings mailer={this.state.config.mailer} update={this.updateMailer} />
        <div>
          <FormField label={i18n.t('telemetry:main:limit-per-hour')}>
            <Input
              id='limit-per-hour'
              type='text'
              value={this.state.config.throttle}
              onChange={this.handleUpdateThrottle}
            />
          </FormField>
          <div className='reefpi-form-actions'>
            <Button
              variant='secondary'
              onClick={this.handleTestMessage}
              id='send-test-email'
            >{i18n.t('telemetry:main:send-test-message')}
            </Button>
          </div>
          {this.renderStatus('test')}
        </div>
      </div>
    )
  }

  showAdafruitIO () {
    if (this.state.config === undefined) {
      return
    }
    if (this.state.config.adafruitio === undefined) {
      return
    }
    return <AdafruitIO adafruitio={this.state.config.adafruitio} update={this.updateAio} />
  }

  showMqtt () {
    if (this.state.config === undefined) {
      return
    }
    if (this.state.config.mqtt === undefined) {
      return
    }
    return <Mqtt config={this.state.config.mqtt} update={this.updateMqtt} />
  }

  handleUpdateThrottle (ev) {
    const c = {
      ...this.state.config,
      throttle: ev.target.value
    }
    this.setState({
      config: c,
      updated: true
    })
  }

  renderStatus (kind) {
    const status = kind === 'test' ? this.state.testStatus : this.state.saveStatus
    if (!status || status === 'idle') return null
    const labels = kind === 'test'
      ? {
          pending: i18n.t('telemetry:main:test-pending', { defaultValue: 'Sending test message…' }),
          success: i18n.t('telemetry:main:test-success', { defaultValue: 'Test message sent.' }),
          error: i18n.t('telemetry:main:test-error', { defaultValue: 'Test message failed. Check the mailer settings and try again.' })
        }
      : {
          pending: i18n.t('telemetry:main:save-pending', { defaultValue: 'Saving telemetry settings…' }),
          success: i18n.t('telemetry:main:save-success', { defaultValue: 'Telemetry settings saved.' }),
          error: i18n.t('telemetry:main:save-error', { defaultValue: 'Telemetry settings could not be saved. Try again.' })
        }
    return <p className={'reefpi-request-status reefpi-request-status--' + status} role='status' aria-live='polite'>{labels[status]}</p>
  }

  render () {
    return (
      <div className='reefpi-view reefpi-core-page reefpi-integrations-page'>
        <section className='reefpi-section-card reefpi-telemetry-section'>
          <div className='reefpi-integration-section__header'>
            <h2>{i18n.t('telemetry:main:adafruit-title', { defaultValue: 'Adafruit.IO' })}</h2>
            <p>{i18n.t('telemetry:main:adafruit-description', { defaultValue: 'Publish reef-pi measurements to an Adafruit IO feed.' })}</p>
          </div>
          {this.showAdafruitIO()}
        </section>
        <section className='reefpi-section-card reefpi-telemetry-section'>
          <div className='reefpi-integration-section__header'>
            <h2>{i18n.t('telemetry:main:mqtt-title', { defaultValue: 'MQTT' })}</h2>
            <p>{i18n.t('telemetry:main:mqtt-description', { defaultValue: 'Publish controller data to an MQTT broker.' })}</p>
          </div>
          {this.showMqtt()}
        </section>
        <section className='reefpi-section-card reefpi-telemetry-section'>
          <div className='reefpi-integration-section__header'>
            <h2>{i18n.t('telemetry:main:prometheus-title', { defaultValue: 'Prometheus and retention' })}</h2>
            <p>{i18n.t('telemetry:main:prometheus-description', { defaultValue: 'Set the number of recent and historical measurements retained for metrics.' })}</p>
          </div>
          <div className='reefpi-telemetry-limits'>
            <FormField label={i18n.t('telemetry:main:current-limit')}>
              <Input
                type='text'
                onChange={this.updateLimit('current_limit')}
                id='updateCurrentLimit'
                value={this.state.config.current_limit}
              />
            </FormField>
            <FormField label={i18n.t('telemetry:main:historical-limit')}>
              <Input
                type='text'
                onChange={this.updateLimit('historical_limit')}
                id='updatetLimit'
                value={this.state.config.historical_limit}
              />
            </FormField>
          </div>
          <div className='reefpi-telemetry-note'>
            <p>{i18n.t('telemetry:main:prometheus-reload', { defaultValue: 'Prometheus export is turned on in Settings. Save it there, then reload reef-pi from Admin to apply it.' })}</p>
            <Link className='reefpi-telemetry-settings-link' to='/configuration#prometheus'>
              {i18n.t('telemetry:main:prometheus-settings', { defaultValue: 'Prometheus settings' })}
            </Link>
          </div>
        </section>
        <section className='reefpi-section-card reefpi-telemetry-section'>
          <div className='reefpi-integration-section__header'>
            <h2>{i18n.t('telemetry:main:mailer-title', { defaultValue: 'Email notifications' })}</h2>
            <p>{i18n.t('telemetry:main:mailer-description', { defaultValue: 'Send alert email through the configured mail server.' })}</p>
          </div>
          <label className='reefpi-check-row'>
            <input
              type='checkbox'
              id='enable-mailer'
              onClick={this.handleEnableMailer}
              defaultChecked={this.state.config.notify}
            />
            <b>{i18n.t('telemetry:main:email-alerts')}</b>
          </label>
          {this.notification()}
        </section>
        <div className='reefpi-telemetry-save'>
          <p>{i18n.t('telemetry:main:save-scope', { defaultValue: 'Update saves Adafruit IO, MQTT, retention and email settings.' })}</p>
          {this.renderStatus('save')}
          <Button
            variant={this.state.updated ? 'primary' : 'secondary'}
            onClick={this.handleSave}
            id='updateTelemetry'
          >{i18n.t('update')}
          </Button>
        </div>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    config: state.telemetry
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetch: () => dispatch(fetchTelemetry()),
    update: s => dispatch(updateTelemetry(s)),
    sendTestMessage: () => dispatch(sendTestMessage())
  }
}

const Telemetry = connect(
  mapStateToProps,
  mapDispatchToProps
)(telemetry)
export { telemetry as RawTelemetry }
export default Telemetry
