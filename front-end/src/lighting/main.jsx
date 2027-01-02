import React from 'react'
import Light from './light_form'
import { showError } from 'utils/alert'
import { revealAndFocus } from '../ui_components/focus_first_error'
import { confirm } from 'utils/confirm'
import { updateLight, fetchLights, fetchLightUsage, createLight, deleteLight } from 'redux/actions/lights'
import EmptyState, { LightingIcon } from '../../design-system/ui_kits/reef-pi-app/shell/EmptyState'
import { fetchJacks } from 'redux/actions/jacks'
import { connect } from 'react-redux'
import CollapsibleList from '../ui_components/collapsible_list'
import Collapsible from '../ui_components/collapsible'
import { List } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import { IoMdSwitch } from 'react-icons/io'
import ManualLight from './manual_light'
import LightSummary, { lightLevels } from './light_summary'
import { SortByName } from 'utils/sort_by_name'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import { Field, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'
import AddBar from '../ui_components/add_bar'
import FormActions from '../ui_components/form_actions'

export const DEFAULT_CHANNEL_COLOR = '#000000'

const isEnabled = value => value === true || value === 'true'
const enabledLabel = value => isEnabled(value)
  ? i18n.t('enabled', { defaultValue: 'Enabled' })
  : i18n.t('disabled', { defaultValue: 'Disabled' })

class main extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      updated: false,
      enabled: false,
      addLight: false,
      selectedJack: undefined,
      lightName: '',
      nameError: undefined,
      jackError: undefined
    }
    this.lightsList = this.lightsList.bind(this)
    this.jacksList = this.jacksList.bind(this)
    this.handleAddLight = this.handleAddLight.bind(this)
    this.handleToggleAddLightDiv = this.handleToggleAddLightDiv.bind(this)
    this.setJack = this.setJack.bind(this)
    this.newLightUI = this.newLightUI.bind(this)
    this.handleDeleteLight = this.handleDeleteLight.bind(this)
    this.handleUpdateLight = this.handleUpdateLight.bind(this)
    this.handleChangeMode = this.handleChangeMode.bind(this)
  }

  componentDidMount () {
    this.fetchRowLevels()
  }

  componentDidUpdate (previous) {
    if (previous.lights !== this.props.lights) this.fetchRowLevels()
  }

  // A collapsed row shows each channel's level (#3612), which for a
  // scheduled light comes from its usage: read it once per light. An
  // expanded row keeps polling it.
  fetchRowLevels () {
    if (!this.props.fetchLightUsage) return
    this.levelsFetched = this.levelsFetched || new Set()
    ;(this.props.lights || []).forEach(light => {
      if (!isEnabled(light.enable) || this.levelsFetched.has(light.id)) return
      if (!Object.values(light.channels || {}).some(channel => channel?.manual === false)) return
      this.levelsFetched.add(light.id)
      this.props.fetchLightUsage(light.id)
    })
  }

  setJack (i) {
    return () => {
      this.setState({
        selectedJack: i,
        jackError: undefined
      })
    }
  }

  jacksList () {
    const jacks = []
    this.props.jacks.forEach((jack, i) => {
      jacks.push(
        <button role='menuitem' key={i} onClick={this.setJack(i)} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'block', padding: 'var(--reefpi-space-xs) var(--reefpi-space-sm)', width: '100%', textAlign: 'left' }}>
          <span id={'select-jack-' + jack.name}>{jack.name}</span>
        </button>
      )
    })
    return jacks
  }

  handleUpdateLight (values) {
    const payload = {
      id: values.config.id,
      name: values.config.name,
      channels: values.config.channels,
      jack: values.config.jack,
      enable: values.config.enable
    }

    for (const x in payload.channels) {
      if ((payload.channels[x].profile.type === 'auto') || (payload.channels[x].profile.type === 'interval')) {
        payload.channels[x].profile.type = 'interval'
        const startTime = payload.channels[x].profile.config.start.split(':')
        const endTime = payload.channels[x].profile.config.end.split(':')
        const startHour = parseInt(startTime[0])
        const startMinute = parseInt(startTime[1])
        let endHour = parseInt(endTime[0])
        const endMinute = parseInt(endTime[1])

        if ((endHour < startHour) || (endHour === startHour && endMinute < startMinute)) {
          endHour += 24
        }

        const totalSeconds =
          ((endHour * 60 * 60) + (endMinute * 60)) -
          ((startHour * 60 * 60) + (startMinute * 60))

        const interval = totalSeconds / (payload.channels[x].profile.config.values.length - 1)
        payload.channels[x].profile.config.interval = Math.floor(interval)
      } else if (payload.channels[x].profile.type === 'lunar') {
        const date = payload.channels[x].profile.config.full_moon
        const dateTimeFormat = new Intl.DateTimeFormat('en', { year: 'numeric', month: '2-digit', day: '2-digit' })
        const [{ value: month },, { value: day },, { value: year }] = dateTimeFormat.formatToParts(date)
        payload.channels[x].profile.config.full_moon = `${year}-${month}-${day}`
      }
    }

    this.props.updateLight(values.config.id, payload)
  }

  handleAddLight () {
    // Mark every missing field under itself, as the other Add forms do (#3540),
    // and take focus to the first one in screen order (#3544).
    const nameError = this.state.lightName === '' ? i18n.t('validation:name_required') : undefined
    const jackError = this.state.selectedJack === undefined ? i18n.t('validation:selection_required') : undefined
    if (nameError || jackError) {
      this.setState({ nameError, jackError })
      showError(i18n.t('validation:error'))
      if (nameError) {
        revealAndFocus(document.getElementById('lightName'))
      } else {
        revealAndFocus(document.querySelector('[data-testid="smoke-light-jack"] button'))
      }
      return
    }
    const jack = this.props.jacks[this.state.selectedJack]
    const channels = {}
    jack.pins.map((pin, idx) => (
      channels[pin] = {
        color: DEFAULT_CHANNEL_COLOR,
        manual: false,
        min: 0,
        max: 100,
        name: 'Channel-' + (idx + 1),
        on: true,
        pin,
        value: 0,
        profile: {
          type: 'fixed',
          config: {
            start: '00:00:00',
            end: '23:59:59',
            value: 0
          }
        }
      }
    ))
    const payload = {
      name: this.state.lightName,
      jack: String(jack.id),
      enable: true,
      channels
    }

    this.props.createLight(payload)
    this.setState({
      addLight: !this.state.addLight,
      lightName: ''
    })
  }

  lightsList () {
    return (
      this.props.lights.slice().sort((a, b) => SortByName(a, b))
        .map(light => {
          const mode = this.getLightMode(light)

          const modeButton = (
            <Button
              type='button'
              onClick={this.handleChangeMode(light)}
              variant='secondary'
              style={{ marginLeft: 'auto' }}
            >
              <><IoMdSwitch /> {this.getModeLabel(mode)}</>
            </Button>
          )

          return (
            <Collapsible
              key={'light-' + light.id}
              name={'light-' + light.id}
              item={light}
              buttons={modeButton}
              title={(
                <span className='reefpi-controller-title'>
                  <span>{light.name}</span>
                  <span className='reefpi-controller-title__state'>{enabledLabel(light.enable)}</span>
                  {lightLevels(light, this.props.usage?.[light.id]) && (
                    <span className='reefpi-controller-title__summary'>{lightLevels(light, this.props.usage?.[light.id])}</span>
                  )}
                </span>
              )}
              onDelete={this.handleDeleteLight}
              separateEdit
              overflowActions
              switchLabel={light.name}
              actionsLabel={i18n.t('lighting:controller_actions', { name: light.name, defaultValue: `Actions for ${light.name}` })}
            >
              <LightSummary light={light} jacks={this.props.jacks} mode={mode} usage={this.props.usage?.[light.id]} fetchUsage={this.props.fetchLightUsage}>
                {mode === 'manual' && <ManualLight light={light} handleChange={this.props.updateLight} />}
              </LightSummary>
              <Light
                config={light}
                jacks={this.props.jacks}
                onSubmit={this.handleUpdateLight}
                remove={this.props.deleteLight}
              />
            </Collapsible>
          )
        })
    )
  }

  getLightMode (light) {
    const channels = Object.values(light.channels || {})
    if (channels.every(x => { return x.manual === false })) {
      return 'auto'
    } else if (channels.every(x => { return x.manual === true })) {
      return 'manual'
    } else {
      return 'mixed'
    }
  }

  getModeLabel (mode) {
    switch (mode) {
      case 'auto':
        return i18n.t('lighting:mode_auto', { defaultValue: 'Auto' })
      case 'manual':
        return i18n.t('lighting:mode_manual', { defaultValue: 'Manual' })
      default:
        return i18n.t('lighting:mode_mixed', { defaultValue: 'Mixed' })
    }
  }

  handleToggleAddLightDiv () {
    this.setState({
      addLight: !this.state.addLight,
      lightName: ''
    })
  }

  handleChangeMode (light) {
    const currentMode = this.getLightMode(light)
    const fn = function () {
      let newMode = 'auto'
      if (currentMode === 'auto') {
        newMode = 'manual'
      }
      const oldLabel = this.getModeLabel(currentMode)
      const newLabel = this.getModeLabel(newMode)
      const message = (
        <div>
          <p>
            {i18n.t('lighting:warn_change', { name: light.name, oldmode: oldLabel, newmode: newLabel })}
          </p>
        </div>
      )
      return confirm(i18n.t('lighting:change_mode'), { description: message }).then(
        function () {
          for (const x in light.channels) {
            light.channels[x].manual = (newMode !== 'auto')
          }

          this.props.updateLight(light.id, light)
        }.bind(this)
      )
    }.bind(this)

    return fn
  }

  handleDeleteLight (light) {
    const message = (
      <div>
        <p>
          {i18n.t('lighting:warn_delete', { name: light.name })}
        </p>
      </div>
    )
    confirm(i18n.t('lighting:title_delete', { name: light.name }), { description: message, destructive: true }).then(
      function () {
        this.props.deleteLight(light.id)
      }.bind(this)
    )
  }

  newLightUI () {
    let jack = ''
    if (this.state.selectedJack !== undefined) {
      const j = this.props.jacks[this.state.selectedJack]
      jack = j.name
    }
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))', gap: 'var(--reefpi-space-md)', alignItems: 'end' }}>
        <Field label={i18n.t('name')} error={this.state.nameError} required>
          <Input
            id='lightName'
            data-testid='smoke-light-name'
            value={this.state.lightName}
            onChange={e => this.setState({ lightName: e.target.value, nameError: undefined })}
          />
        </Field>
        <Field id='jack' label={i18n.t('jack')} error={this.state.jackError} required>
          {[
            // justifySelf keeps the trigger its own width inside Field's grid, so a click on it lands on the button.
            <span key='jack' data-testid='smoke-light-jack' style={{ display: 'inline-flex', justifySelf: 'start' }}>
              <Menu buttonLabel={jack || i18n.t('select')}>
                {this.jacksList()}
              </Menu>
            </span>
          ]}
        </Field>
        <div style={{ gridColumn: '1 / -1' }}>
          <FormActions submitId='createLight' submitTestId='smoke-light-submit' onSubmit={this.handleAddLight} onCancel={this.handleToggleAddLightDiv} cancelTestId='light-cancel' />
        </div>
      </div>
    )
  }

  render () {
    let nLight = null
    if (this.state.addLight) {
      nLight = this.newLightUI()
    }

    if (this.props.lights.length === 0 && !this.state.addLight) {
      return (
        <EmptyState
          icon={<LightingIcon />}
          title={i18n.t('lighting:empty_title', { defaultValue: 'No lights configured' })}
          body={i18n.t('lighting:empty_body', { defaultValue: 'Add an LED fixture or light channel to automate your reef lighting schedule.' })}
          action={{ label: i18n.t('lighting:add_light', { defaultValue: 'Add light' }), onClick: this.handleToggleAddLightDiv, testId: 'smoke-light-add-toggle' }}
        />
      )
    }

    return (
      <div className='reefpi-core-page'>
        <AddBar id='add_light' testId='smoke-light-add-toggle' open={this.state.addLight} onClick={this.handleToggleAddLightDiv} form={nLight} />
        <List>
          <CollapsibleList>
            {this.lightsList()}
          </CollapsibleList>
        </List>
      </div>
    )
  }
}
const mapStateToProps = state => {
  return {
    lights: state.lights,
    usage: state.light_usage,
    jacks: state.jacks
  }
}

/* istanbul ignore next */
const mapDispatchToProps = dispatch => {
  return {
    fetchLights: () => dispatch(fetchLights()),
    fetchLightUsage: id => dispatch(fetchLightUsage(id)),
    fetchJacks: () => dispatch(fetchJacks()),
    createLight: l => dispatch(createLight(l)), // TEST
    deleteLight: id => dispatch(deleteLight(id)),
    updateLight: (id, l) => dispatch(updateLight(id, l))
  }
}

const Main = connect(
  mapStateToProps,
  mapDispatchToProps
)(main)
export default Main
export const TestMain = main
