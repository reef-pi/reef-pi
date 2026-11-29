import React from 'react'
import { fetchDisplay, switchDisplay, setBrightness } from '../redux/actions/display'
import { connect } from 'react-redux'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'

const displayText = (key, defaultValue, options = {}) => i18n.t('configuration:display:' + key, {
  defaultValue,
  ...options
})

const initialBrightness = config => {
  if (!config || config.brightness === undefined || config.brightness === null) return 100
  return config.brightness
}

export class RawDisplay extends React.Component {
  constructor (props) {
    super(props)
    const config = props.config || {}
    this.state = {
      brightness: initialBrightness(config),
      on: typeof config.on === 'boolean' ? config.on : false,
      configBrightness: config.brightness,
      configOn: config.on,
      togglePhase: 'idle',
      toggleMessage: '',
      brightnessPhase: 'idle',
      brightnessMessage: ''
    }
    this.brightnessRequestId = 0
    this.toggleInFlight = false
    this.unmounted = false
    this.handleToggle = this.handleToggle.bind(this)
    this.handleSetBrightness = this.handleSetBrightness.bind(this)
  }

  static getDerivedStateFromProps (props, state) {
    if (props.config === undefined || props.config === null || Object.keys(props.config).length === 0) {
      return null
    }

    const update = {}
    if (props.config.on !== state.configOn) {
      update.configOn = props.config.on
      update.on = props.config.on
    }
    if (props.config.brightness !== state.configBrightness) {
      update.configBrightness = props.config.brightness
      update.brightness = props.config.brightness
    }
    return Object.keys(update).length === 0 ? null : update
  }

  componentDidMount () {
    this.props.fetchDisplay()
  }

  componentWillUnmount () {
    this.unmounted = true
  }

  handleToggle () {
    if (this.toggleInFlight || this.state.togglePhase === 'pending') return Promise.resolve(undefined)

    const currentlyOn = Boolean(this.state.on)
    const direction = currentlyOn ? 'off' : 'on'
    this.toggleInFlight = true
    this.setState({
      togglePhase: 'pending',
      toggleMessage: displayText('toggle_pending_' + direction, currentlyOn ? 'Turning display off…' : 'Turning display on…')
    })

    let result
    try {
      result = this.props.switchDisplay(currentlyOn)
    } catch (error) {
      result = Promise.reject(error)
    }

    return Promise.resolve(result).then(
      response => {
        this.toggleInFlight = false
        if (this.unmounted) return response
        if (response) {
          this.setState({
            togglePhase: 'success',
            toggleMessage: displayText('toggle_success_' + direction, currentlyOn ? 'Display turned off' : 'Display turned on')
          })
          this.props.fetchDisplay()
        } else {
          this.setState({
            togglePhase: 'error',
            toggleMessage: displayText('toggle_failed_' + direction, currentlyOn ? 'Could not turn display off' : 'Could not turn display on')
          })
        }
        return response
      },
      () => {
        this.toggleInFlight = false
        if (!this.unmounted) {
          this.setState({
            togglePhase: 'error',
            toggleMessage: displayText('toggle_failed_' + direction, currentlyOn ? 'Could not turn display off' : 'Could not turn display on')
          })
        }
        return undefined
      }
    )
  }

  handleSetBrightness (event) {
    const brightness = parseInt(event.target.value, 10)
    const requestId = ++this.brightnessRequestId
    this.setState({
      brightness,
      brightnessPhase: 'pending',
      brightnessMessage: displayText('brightness_pending', 'Setting brightness…')
    })

    let result
    try {
      result = this.props.setBrightness(brightness)
    } catch (error) {
      result = Promise.reject(error)
    }

    return Promise.resolve(result).then(
      response => {
        if (this.unmounted || requestId !== this.brightnessRequestId) return response
        this.setState({
          brightnessPhase: response ? 'success' : 'error',
          brightnessMessage: response
            ? displayText('brightness_success', 'Brightness set to {{brightness}}', { brightness })
            : displayText('brightness_failed', 'Could not set brightness')
        })
        return response
      },
      () => {
        if (!this.unmounted && requestId === this.brightnessRequestId) {
          this.setState({
            brightnessPhase: 'error',
            brightnessMessage: displayText('brightness_failed', 'Could not set brightness')
          })
        }
        return undefined
      }
    )
  }

  render () {
    const on = Boolean(this.state.on)
    const togglePending = this.state.togglePhase === 'pending'
    const variant = on ? 'danger' : 'primary'
    const action = togglePending
      ? displayText(on ? 'turning_off' : 'turning_on', on ? 'Turning off…' : 'Turning on…')
      : displayText(on ? 'turn_off' : 'turn_on', on ? 'Turn off' : 'Turn on')
    return (
      <div className='reefpi-view reefpi-display-panel'>
        <div className='reefpi-display-state'>
          <div className='reefpi-display-state__value'>
            <span>{displayText('display', 'Display')}</span>
            <strong>{displayText(on ? 'state_on' : 'state_off', on ? 'On' : 'Off')}</strong>
          </div>
          <Button variant={variant} disabled={togglePending} onClick={this.handleToggle} type='button'>
            {action}
          </Button>
        </div>
        {this.state.toggleMessage && (
          <p className={'reefpi-request-status reefpi-display-status reefpi-request-status--' + this.state.togglePhase} role='status' aria-live='polite' aria-atomic='true'>
            {this.state.toggleMessage}
          </p>
        )}
        <div className='reefpi-display-slider-row'>
          <label htmlFor='display-brightness'>{displayText('brightness', 'Brightness')}</label>
          <input
            className='reefpi-display-range'
            id='display-brightness'
            type='range'
            onChange={this.handleSetBrightness}
            min={0}
            max={255}
            value={this.state.brightness}
          />
          <output htmlFor='display-brightness'>{this.state.brightness}</output>
        </div>
        {this.state.brightnessMessage && (
          <p className={'reefpi-request-status reefpi-display-status reefpi-request-status--' + this.state.brightnessPhase} role='status' aria-live='polite' aria-atomic='true'>
            {this.state.brightnessMessage}
          </p>
        )}
      </div>
    )
  }
}

const mapStateToProps = state => ({
  config: state.display
})

export const mapDispatchToProps = dispatch => ({
  fetchDisplay: () => dispatch(fetchDisplay()),
  switchDisplay: on => dispatch(switchDisplay(on)),
  setBrightness: brightness => dispatch(setBrightness(brightness))
})

const Display = connect(mapStateToProps, mapDispatchToProps)(RawDisplay)
export default Display
